"""Outgoing mail server settings, managed by a super admin (identity.openapi.yaml ``/iam/email-settings``).

* One row per tenant in ``mail_server_settings``. The password is encrypted at rest with the service
  key (``seal_secret``), is write-only in the admin API and is never logged or audit-logged.
* Every change and every test send is written to ``admin_audit_log`` with field names only.
* notification-service reads the full settings (with the password) through the internal, service-token
  route ``GET /v1/internal/email-settings`` and uses them for every outgoing email while ``enabled``.
  With no enabled settings it keeps its environment configuration (``EMAIL_DRIVER`` / ``SMTP_*``).
"""

from __future__ import annotations

import logging
import re
from datetime import datetime, timezone
from typing import Any, Literal

import httpx
from cryptography.fernet import InvalidToken
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.ext.asyncio import AsyncSession

from healuxa_py_common.errors import ApiError
from identity_service.config import settings
from identity_service.domain.admin_service import audit
from identity_service.domain.jwt_service import open_secret, seal_secret
from identity_service.infra.models import MailServerSettings

log = logging.getLogger(__name__)

EMAIL_PATTERN = r"^[^@\s]{1,64}@[^@\s]{1,255}\.[^@\s]{2,}$"
HOST_PATTERN = r"^[A-Za-z0-9]([A-Za-z0-9.-]{0,253}[A-Za-z0-9])?$"
Security = Literal["starttls", "ssl"]
FIELDS = ("enabled", "host", "port", "security", "username", "from_address", "from_name", "reply_to")


class EmailSettingsUpdate(BaseModel):
    """Replaces the settings. ``password`` is write-only: omit it to keep the stored one."""

    model_config = {"extra": "forbid"}

    enabled: bool
    host: str = Field(default="", max_length=255)
    port: int = Field(ge=1, le=65535)
    security: Security
    username: str = Field(default="", max_length=320)
    password: str | None = Field(default=None, min_length=1, max_length=512)
    clear_password: bool = False
    from_address: str = Field(default="", max_length=320)
    from_name: str = Field(default="", max_length=120)
    reply_to: str | None = Field(default=None, max_length=320)

    @field_validator("host", "username", "from_address", "from_name", "reply_to")
    @classmethod
    def _strip(cls, value: str | None) -> str | None:
        return value.strip() if isinstance(value, str) else value

    @field_validator("password", mode="before")
    @classmethod
    def _strip_password(cls, value: object) -> object:
        # A space or newline pasted around the password makes the mail server answer 535.
        return value.strip() if isinstance(value, str) else value


class EmailTestRequest(BaseModel):
    model_config = {"extra": "forbid"}

    to: str = Field(max_length=320, pattern=EMAIL_PATTERN)
    locale: Literal["en", "ar", "fa"] = "en"


def _invalid(field: str, message: str) -> ApiError:
    return ApiError(
        status=422,
        code="validation_error",
        title="Validation error",
        detail=message,
        errors=[{"field": field, "code": "invalid", "message": message}],
    )


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _view(row: MailServerSettings | None) -> dict[str, Any]:
    if row is None:
        return {
            "configured": False,
            "enabled": False,
            "host": "",
            "port": 587,
            "security": "starttls",
            "username": "",
            "password_set": False,
            "from_address": "",
            "from_name": "Healuxa",
            "reply_to": None,
            "updated_at": None,
            "updated_by": None,
        }
    return {
        "configured": True,
        "enabled": row.enabled,
        "host": row.host,
        "port": row.port,
        "security": row.security,
        "username": row.username,
        "password_set": bool(row.password_enc),
        "from_address": row.from_address,
        "from_name": row.from_name,
        "reply_to": row.reply_to,
        "updated_at": row.updated_at.isoformat() if row.updated_at else None,
        "updated_by": row.updated_by,
    }


async def get_settings(db: AsyncSession, tenant_id: str) -> dict[str, Any]:
    return _view(await db.get(MailServerSettings, tenant_id))


async def update_settings(db: AsyncSession, *, tenant_id: str, actor: str, body: EmailSettingsUpdate) -> dict[str, Any]:
    if body.host and not re.match(HOST_PATTERN, body.host):
        raise _invalid("host", "Enter a host name such as mail.example.com")
    for field in ("from_address", "reply_to"):
        value = getattr(body, field)
        if value and not re.match(EMAIL_PATTERN, value):
            raise _invalid(field, "Enter a valid e-mail address")
    if body.password is not None and body.clear_password:
        raise _invalid("password", "Send either a new password or clear_password, not both")

    row = await db.get(MailServerSettings, tenant_id, with_for_update=True)
    created = row is None
    if row is None:
        row = MailServerSettings(tenant_id=tenant_id)
        db.add(row)
    before = {f: getattr(row, f, None) for f in FIELDS} if not created else {}
    had_password = bool(row.password_enc)
    password_after = None if body.clear_password else (body.password if body.password is not None else "keep")
    has_password = bool(row.password_enc) if password_after == "keep" else bool(password_after)
    if body.enabled:
        missing = [f for f in ("host", "from_address") if not getattr(body, f)]
        if missing:
            raise _invalid(missing[0], "Required while sending is enabled")
        if body.username and not has_password:
            raise _invalid("password", "Enter the mailbox password while sending is enabled")

    row.enabled = body.enabled
    row.host = body.host
    row.port = body.port
    row.security = body.security
    row.username = body.username
    row.from_address = body.from_address
    row.from_name = body.from_name
    row.reply_to = body.reply_to or None
    if body.clear_password:
        row.password_enc = None
    elif body.password is not None:
        row.password_enc = seal_secret(body.password)
    row.updated_by = actor
    row.updated_at = _now()

    changed = [f for f in FIELDS if created or before.get(f) != getattr(row, f)]
    # Field names and the on/off state only: never the password, and no other values either.
    await audit(
        db,
        tenant_id=tenant_id,
        actor=actor,
        action="email_settings.updated",
        target=None,
        detail={
            "changed": changed,
            "password_changed": body.password is not None or (body.clear_password and had_password),
            "enabled": row.enabled,
        },
    )
    await db.commit()
    return _view(row)


async def internal_settings(db: AsyncSession, tenant_id: str) -> dict[str, Any]:
    """The full settings for notification-service, password included (service tokens only)."""
    row = await db.get(MailServerSettings, tenant_id)
    if row is None:
        raise ApiError(status=404, code="not_found", title="Not found", detail="No mail server settings")
    password = ""
    if row.password_enc:
        try:
            password = open_secret(row.password_enc)
        except InvalidToken:
            log.error("mail server password cannot be decrypted (was MFA_ENCRYPTION_KEY changed?)")
            raise ApiError(status=503, code="service_unavailable", title="Service unavailable", detail="Mail settings unreadable") from None
    return {
        "enabled": row.enabled,
        "host": row.host,
        "port": row.port,
        "security": row.security,
        "username": row.username,
        "password": password,
        "from_address": row.from_address,
        "from_name": row.from_name,
        "reply_to": row.reply_to,
    }


class NotificationTestClient:
    """Asks notification-service to send the test email (service token minted locally)."""

    #: tests swap in an ``httpx.MockTransport``
    transport: httpx.AsyncBaseTransport | None = None

    async def send_test(self, db: AsyncSession, *, to: str, locale: str) -> dict[str, Any]:
        from identity_service.domain.auth_service import auth_service

        service_token = await auth_service.issue_service_token_for(db, settings.service_auth_client_id)
        async with httpx.AsyncClient(timeout=30.0, transport=self.transport) as client:
            response = await client.post(
                f"{settings.notification_service_url.rstrip('/')}/v1/internal/email/test",
                json={"to": to, "locale": locale},
                headers={"Authorization": f"Bearer {service_token.access_token}"},
            )
        if response.status_code != 200:
            raise RuntimeError(f"notification-service answered {response.status_code}")
        body = response.json()
        return {"sent": bool(body.get("sent")), "error_code": body.get("error_code"), "smtp_code": body.get("smtp_code")}


notification_test_client = NotificationTestClient()


async def send_test(db: AsyncSession, *, tenant_id: str, actor: str, body: EmailTestRequest) -> dict[str, Any]:
    try:
        result = await notification_test_client.send_test(db, to=body.to.strip(), locale=body.locale)
    except Exception as exc:  # noqa: BLE001 — reported to the admin as unavailable
        log.warning("test email not attempted: %s", type(exc).__name__)
        result = {"sent": False, "error_code": "service_unavailable", "smtp_code": None}
    await audit(
        db,
        tenant_id=tenant_id,
        actor=actor,
        action="email_settings.test",
        target=None,
        detail={"sent": result["sent"], "error_code": result["error_code"]},
    )
    await db.commit()
    return result
