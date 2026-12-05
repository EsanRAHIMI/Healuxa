"""Self-service password reset.

Request (``POST /v1/auth/password-reset``) always answers 202 and does the work after the response,
so neither the status nor the timing reveals whether an account exists. For an active e-mail
account it invalidates earlier tokens, stores the SHA-256 hash of a new single-use token (expiring
after ``PASSWORD_RESET_TTL_SECONDS``) and asks notification-service to e-mail the link. The raw token
is never stored, logged or put on an event.

Confirm (``POST /v1/auth/password-reset/confirm``) sets the new password, burns the token, clears the
lockout counters and revokes every session.
"""

from __future__ import annotations

import hashlib
import logging
import secrets
from datetime import timedelta

import httpx
from healuxa_py_common.errors import ApiError
from healuxa_py_common.events.envelope import EventActor
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from ulid import ULID

from identity_service.config import settings
from identity_service.domain.security import hash_password, utcnow
from identity_service.events.publisher import event_publisher
from identity_service.infra.models import PasswordResetToken, User
from identity_service.infra.session_cache import clear_lockout, hit_rate_limit

logger = logging.getLogger(__name__)

TEMPLATE = "account.password_reset"


def hash_reset_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _bucket(kind: str, value: str) -> str:
    # Rate-limit keys never hold the identifier or IP in clear text.
    return f"pwreset:{kind}:" + hashlib.sha256(value.encode()).hexdigest()[:32]


def normalise_identifier(identifier: str) -> str:
    return identifier.strip().lower()


def is_email(identifier: str) -> bool:
    local, _, domain = identifier.partition("@")
    return bool(local) and "." in domain and " " not in identifier


async def enforce_rate_limit(redis, *, identifier: str, ip: str | None) -> None:
    """429 once an identifier or a client IP asks too often. Counts every request, whether or not an
    account exists, so the limit itself reveals nothing."""
    window = settings.password_reset_window_seconds
    over = await hit_rate_limit(
        redis, _bucket("id", identifier), limit=settings.password_reset_max_per_identifier, window_seconds=window
    )
    if ip:
        over = (
            await hit_rate_limit(redis, _bucket("ip", ip), limit=settings.password_reset_max_per_ip, window_seconds=window)
            or over
        )
    if over:
        raise ApiError(status=429, code="rate_limited", title="Too many requests", detail="Too many reset requests")


class NotificationClient:
    """Asks notification-service to e-mail the reset link (service token minted locally)."""

    #: tests swap in an ``httpx.MockTransport``
    transport: httpx.AsyncBaseTransport | None = None

    async def send_reset(self, db: AsyncSession, *, user_id: str, token_id: str, token: str, locale: str) -> None:
        from identity_service.domain.auth_service import auth_service

        service_token = await auth_service.issue_service_token_for(db, settings.service_auth_client_id)
        async with httpx.AsyncClient(timeout=5.0, transport=self.transport) as client:
            response = await client.post(
                f"{settings.notification_service_url.rstrip('/')}/v1/notifications/send",
                json={
                    "user_id": user_id,
                    "template": TEMPLATE,
                    "channels": ["email"],
                    "locale": locale,
                    "data": {"link": token},  # notification-service builds the URL
                },
                headers={
                    "Authorization": f"Bearer {service_token.access_token}",
                    "Idempotency-Key": f"pwreset-{token_id}",
                },
            )
        if response.status_code != 202:
            raise RuntimeError(f"notification-service answered {response.status_code}")


notification_client = NotificationClient()


async def create_reset(db: AsyncSession, *, identifier: str, locale: str | None) -> None:
    """Background half of a reset request. Silent for unknown, deleted or non-e-mail accounts."""
    if not is_email(identifier):
        return
    user = await db.scalar(
        select(User)
        .options(selectinload(User.credential))
        .where(User.tenant_id == settings.tenant_default, User.identifier == identifier)
    )
    if user is None or user.status != "active" or user.credential is None:
        return
    now = utcnow()
    await db.execute(
        update(PasswordResetToken)
        .where(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.used_at.is_(None),
            PasswordResetToken.invalidated_at.is_(None),
        )
        .values(invalidated_at=now)
    )
    token = secrets.token_urlsafe(32)
    record = PasswordResetToken(
        id=str(ULID()),
        user_id=user.id,
        token_hash=hash_reset_token(token),
        expires_at=now + timedelta(seconds=settings.password_reset_ttl_seconds),
    )
    db.add(record)
    await db.commit()
    use_locale = locale or (user.locale if user.locale in ("en", "ar", "fa") else "en")
    try:
        await notification_client.send_reset(db, user_id=user.id, token_id=record.id, token=token, locale=use_locale)
    except Exception as exc:  # noqa: BLE001 — the customer can simply ask again
        logger.warning("password reset e-mail not queued (reset=%s): %s", record.id, type(exc).__name__)


async def run_reset_request(identifier: str, locale: str | None) -> None:
    from identity_service.infra.db import SessionLocal

    try:
        async with SessionLocal() as db:
            await create_reset(db, identifier=identifier, locale=locale)
    except Exception:  # noqa: BLE001 — never surfaces to the caller, who already got 202
        logger.exception("password reset request failed")


async def confirm_reset(db: AsyncSession, redis, *, token: str, password: str) -> None:
    now = utcnow()
    record = await db.scalar(
        select(PasswordResetToken).where(PasswordResetToken.token_hash == hash_reset_token(token)).with_for_update()
    )
    invalid = ApiError(
        status=422,
        code="unprocessable",
        title="Unprocessable",
        detail="This reset link is invalid or has expired",
    )
    if record is None or record.used_at is not None or record.invalidated_at is not None or record.expires_at <= now:
        raise invalid
    user = await db.scalar(
        select(User).options(selectinload(User.credential)).where(User.id == record.user_id).with_for_update()
    )
    if user is None or user.status != "active" or user.credential is None:
        raise invalid

    record.used_at = now
    await db.execute(
        update(PasswordResetToken)
        .where(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.id != record.id,
            PasswordResetToken.used_at.is_(None),
            PasswordResetToken.invalidated_at.is_(None),
        )
        .values(invalidated_at=now)
    )
    user.credential.password_hash = hash_password(password)
    from identity_service.domain.email_verification import mark_verified  # the link reached this inbox

    mark_verified(user, now)
    user.failed_login_attempts = 0
    user.locked_until = None
    await clear_lockout(redis, user.identifier)
    await event_publisher.publish(
        db=db,
        event_type="auth.security_event",
        tenant_id=user.tenant_id,
        payload={"user_id": user.id, "kind": "password_reset", "severity": "info", "detected_at": now.isoformat()},
        actor=EventActor(type="user", id=user.id),
    )
    from identity_service.domain.auth_service import auth_service

    # Commits the new password together with the revocation of every session.
    await auth_service._revoke_all_user_sessions(db, redis, user.id, reason="password_reset")
