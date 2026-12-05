"""E-mail verification of the account's sign-in e-mail.

Request (``POST /v1/auth/email-verification``, signed in) invalidates earlier unused tokens, stores the
SHA-256 hash of a new single-use token and asks notification-service to e-mail the link to the
account's own sign-in address. Nothing is sent for an account that is already verified or that signs in
with something other than an e-mail address.

Confirm (``POST /v1/auth/email-verification/confirm``) burns the token and records
``users.email_verified_at`` while the address is still the account's sign-in e-mail. A completed password
reset proves the same thing (the link reached that inbox) and also records it.

Other services read the result as ``email_verified`` from ``/v1/internal/users/profiles``: invitations to
take over a doctor profile or to join a facility are accepted only by a verified account.
"""

from __future__ import annotations

import hashlib
import logging
import secrets
from datetime import timedelta

import httpx
from healuxa_py_common.errors import ApiError
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession
from ulid import ULID

from identity_service.config import settings
from identity_service.domain.password_reset import is_email
from identity_service.domain.security import utcnow
from identity_service.infra.models import EmailVerificationToken, User
from identity_service.infra.session_cache import hit_rate_limit

logger = logging.getLogger(__name__)

TEMPLATE = "account.email_verification"


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class NotificationClient:
    """Asks notification-service to e-mail the verification link (service token minted locally)."""

    #: tests swap in an ``httpx.MockTransport``
    transport: httpx.AsyncBaseTransport | None = None

    async def send(self, db: AsyncSession, *, user_id: str, token_id: str, token: str, locale: str) -> None:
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
                headers={"Authorization": f"Bearer {service_token.access_token}", "Idempotency-Key": f"emailverify-{token_id}"},
            )
        if response.status_code != 202:
            raise RuntimeError(f"notification-service answered {response.status_code}")


notification_client = NotificationClient()


async def request_verification(db: AsyncSession, redis, *, user_id: str, locale: str | None) -> str:
    """Returns ``sent``, ``already_verified`` or ``not_email``. 429 when asked too often."""
    user = await db.get(User, user_id)
    if user is None or user.status != "active":
        raise ApiError(status=404, code="not_found", title="Not found", detail="Account not found")
    if not is_email(user.identifier):
        return "not_email"
    if user.email_verified_at is not None:
        return "already_verified"
    bucket = "emailverify:" + hashlib.sha256(user.id.encode()).hexdigest()[:32]
    if await hit_rate_limit(
        redis, bucket, limit=settings.email_verification_max_per_user, window_seconds=settings.email_verification_window_seconds
    ):
        raise ApiError(status=429, code="rate_limited", title="Too many requests", detail="Too many verification requests")
    now = utcnow()
    await db.execute(
        update(EmailVerificationToken)
        .where(
            EmailVerificationToken.user_id == user.id,
            EmailVerificationToken.used_at.is_(None),
            EmailVerificationToken.invalidated_at.is_(None),
        )
        .values(invalidated_at=now)
    )
    token = secrets.token_urlsafe(32)
    record = EmailVerificationToken(
        id=str(ULID()),
        user_id=user.id,
        email=user.identifier,
        token_hash=hash_token(token),
        expires_at=now + timedelta(seconds=settings.email_verification_ttl_seconds),
    )
    db.add(record)
    await db.commit()
    use_locale = locale or (user.locale if user.locale in ("en", "ar", "fa") else "en")
    try:
        await notification_client.send(db, user_id=user.id, token_id=record.id, token=token, locale=use_locale)
    except Exception as exc:  # noqa: BLE001 — the person can simply ask again
        logger.warning("verification e-mail not queued (token=%s): %s", record.id, type(exc).__name__)
        raise ApiError(
            status=503, code="service_unavailable", title="Service unavailable", detail="The e-mail could not be sent; try again shortly"
        ) from None
    return "sent"


async def confirm_verification(db: AsyncSession, *, token: str) -> None:
    now = utcnow()
    invalid = ApiError(status=422, code="unprocessable", title="Unprocessable", detail="This verification link is invalid or has expired")
    record = await db.scalar(
        select(EmailVerificationToken).where(EmailVerificationToken.token_hash == hash_token(token)).with_for_update()
    )
    if record is None or record.used_at is not None or record.invalidated_at is not None or record.expires_at <= now:
        raise invalid
    user = await db.scalar(select(User).where(User.id == record.user_id).with_for_update())
    if user is None or user.status != "active" or user.identifier != record.email:
        raise invalid
    record.used_at = now
    mark_verified(user, now)
    await db.commit()


def mark_verified(user: User, when) -> None:
    """Records proof that the sign-in e-mail reaches this person (first proof wins)."""
    if user.email_verified_at is None and is_email(user.identifier):
        user.email_verified_at = when
