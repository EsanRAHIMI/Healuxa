"""Outgoing mail server settings managed by a super admin (identity-service owns and encrypts them).

identity-service stores the SMTP settings the super admin enters in the admin console, with the
password encrypted at rest. This module reads them at send time through
``GET /v1/internal/email-settings`` (service token; the gateway refuses ``/v1/internal/*``), keeps
them in memory for ``MAIL_SETTINGS_CACHE_SECONDS`` and never logs or stores them.

``ManagedSmtpSender`` sends one ``EmailMessage`` with those settings; ``ManagedEmailDriver`` is the
email channel driver: it uses the managed settings when the super admin has enabled them, and
otherwise falls back to the driver chosen by environment (``EMAIL_DRIVER``: ``log`` by default, or
the env-configured ``smtp`` relay).
"""

from __future__ import annotations

import asyncio
import logging
import smtplib
import ssl
import time
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import formataddr, make_msgid

import httpx

from notification_service.channels.base import (
    ChannelDriver,
    ContactResolver,
    DeliveryResult,
    OutboundMessage,
    PermanentDeliveryError,
    TransientDeliveryError,
)
from notification_service.channels.contacts import ServiceTokenSource

logger = logging.getLogger(__name__)

SECURITY_MODES = ("starttls", "ssl")


@dataclass(frozen=True)
class MailSettings:
    host: str
    port: int
    security: str  # starttls | ssl
    username: str
    password: str
    from_address: str
    from_name: str
    reply_to: str | None = None

    def __repr__(self) -> str:  # never print the password
        return f"MailSettings(host={self.host!r}, port={self.port}, security={self.security!r}, from={self.from_address!r})"

    @property
    def sender(self) -> str:
        return formataddr((self.from_name, self.from_address)) if self.from_name else self.from_address


class MailSettingsSource:
    """Reads the active managed settings from identity-service; ``None`` when none are enabled."""

    def __init__(self, *, client: httpx.AsyncClient, base_url: str, tokens: ServiceTokenSource, cache_seconds: float = 60.0) -> None:
        self._client = client
        self._url = f"{base_url.rstrip('/')}/v1/internal/email-settings"
        self._tokens = tokens
        self._cache_seconds = cache_seconds
        self._cached: tuple[float, MailSettings | None] | None = None
        self._lock = asyncio.Lock()

    @classmethod
    def from_settings(cls, settings, client: httpx.AsyncClient) -> MailSettingsSource:
        base = settings.identity_service_url.rstrip("/")
        tokens = ServiceTokenSource(
            client=client,
            token_url=f"{base}/v1/auth/service-token",
            client_id=settings.service_auth_client_id,
            client_secret=settings.service_auth_client_secret,
        )
        return cls(client=client, base_url=base, tokens=tokens, cache_seconds=settings.mail_settings_cache_seconds)

    def invalidate(self) -> None:
        self._cached = None

    async def get(self, *, fresh: bool = False) -> MailSettings | None:
        async with self._lock:
            now = time.monotonic()
            if not fresh and self._cached is not None and now - self._cached[0] < self._cache_seconds:
                return self._cached[1]
            try:
                value = await self._fetch()
            except TransientDeliveryError:
                # identity-service briefly unreachable: keep sending with the last known settings.
                if self._cached is not None and not fresh:
                    return self._cached[1]
                raise
            self._cached = (now, value)
            return value

    async def _fetch(self) -> MailSettings | None:
        for attempt in range(2):
            token = await self._tokens.token()
            try:
                response = await self._client.get(self._url, headers={"Authorization": f"Bearer {token}"})
            except httpx.HTTPError as exc:
                raise TransientDeliveryError(f"mail settings lookup failed: {type(exc).__name__}") from exc
            if response.status_code == 401 and attempt == 0:
                self._tokens.invalidate()
                continue
            if response.status_code == 404:
                return None
            if response.status_code != 200:
                raise TransientDeliveryError(f"mail settings lookup returned {response.status_code}")
            try:
                body = response.json()
                if not body.get("enabled"):
                    return None
                security = body["security"]
                if security not in SECURITY_MODES:
                    raise ValueError("security")
                return MailSettings(
                    host=body["host"],
                    port=int(body["port"]),
                    security=security,
                    username=body.get("username") or "",
                    password=body.get("password") or "",
                    from_address=body["from_address"],
                    from_name=body.get("from_name") or "",
                    reply_to=body.get("reply_to") or None,
                )
            except (ValueError, KeyError, TypeError) as exc:
                raise TransientDeliveryError("malformed mail settings response") from exc
        raise TransientDeliveryError("mail settings lookup unauthorized")


class SmtpSendError(Exception):
    """A classified SMTP failure: ``code`` is safe to show to an admin (no server text, no secrets)."""

    def __init__(self, code: str, *, permanent: bool, smtp_code: int | None = None) -> None:
        super().__init__(code)
        self.code = code
        self.permanent = permanent
        self.smtp_code = smtp_code


def _deliver(config: MailSettings, email: EmailMessage, timeout: float) -> None:
    context = ssl.create_default_context()  # verifies the server certificate and host name
    try:
        if config.security == "ssl":
            client: smtplib.SMTP = smtplib.SMTP_SSL(config.host, config.port, timeout=timeout, context=context)
        else:
            client = smtplib.SMTP(config.host, config.port, timeout=timeout)
        with client:
            if config.security == "starttls":
                client.starttls(context=context)
            if config.username:
                client.login(config.username, config.password)
            client.send_message(email)
    except smtplib.SMTPAuthenticationError as exc:
        raise SmtpSendError("auth_failed", permanent=False, smtp_code=exc.smtp_code) from None
    except smtplib.SMTPSenderRefused as exc:
        raise SmtpSendError("sender_refused", permanent=True, smtp_code=exc.smtp_code) from None
    except smtplib.SMTPRecipientsRefused:
        raise SmtpSendError("recipient_refused", permanent=True) from None
    except smtplib.SMTPNotSupportedError:
        raise SmtpSendError("tls_failed", permanent=False) from None
    except ssl.SSLError:
        raise SmtpSendError("tls_failed", permanent=False) from None
    except (smtplib.SMTPConnectError, smtplib.SMTPServerDisconnected, TimeoutError, OSError):
        raise SmtpSendError("connection_failed", permanent=False) from None
    except smtplib.SMTPResponseException as exc:
        raise SmtpSendError("smtp_error", permanent=500 <= exc.smtp_code < 600, smtp_code=exc.smtp_code) from None
    except smtplib.SMTPException:
        raise SmtpSendError("smtp_error", permanent=False) from None


def build_email(config: MailSettings, *, to: str, subject: str, body: str, message_id: str | None = None) -> EmailMessage:
    email = EmailMessage()
    email["From"] = config.sender
    email["To"] = to
    email["Subject"] = subject
    if config.reply_to:
        email["Reply-To"] = config.reply_to
    domain = config.from_address.rpartition("@")[2] or "healuxa"
    email["Message-ID"] = message_id or make_msgid(domain=domain)
    email.set_content(body)
    return email


class ManagedSmtpSender:
    """Sends with managed settings; ``deliver`` is replaceable in tests (no real network)."""

    def __init__(self, *, timeout: float = 15.0) -> None:
        self._timeout = timeout

    def deliver(self, config: MailSettings, email: EmailMessage) -> None:
        _deliver(config, email, self._timeout)

    async def send(self, config: MailSettings, email: EmailMessage) -> None:
        await asyncio.to_thread(self.deliver, config, email)


class ManagedEmailDriver:
    """Email channel: the super admin's settings when enabled, else the environment's driver."""

    channel = "email"
    enabled = True

    def __init__(self, *, source: MailSettingsSource, fallback: ChannelDriver, contacts: ContactResolver, sender: ManagedSmtpSender | None = None) -> None:
        self.source = source
        self.fallback = fallback
        self.sender = sender or ManagedSmtpSender()
        self._contacts = contacts
        self.name = f"managed+{fallback.name}"

    async def send(self, message: OutboundMessage) -> DeliveryResult:
        config = await self.source.get()
        if config is None:
            return await self.fallback.send(message)
        address = message.address or await self._contacts.address(message.tenant_id, message.user_id, "email")
        if not address:
            raise PermanentDeliveryError("no email address for recipient")
        domain = config.from_address.rpartition("@")[2] or "healuxa"
        email = build_email(
            config,
            to=address,
            subject=message.title,
            body=message.body,
            message_id=f"<{message.idempotency_key.replace(':', '.')}@{domain}>",
        )
        try:
            await self.sender.send(config, email)
        except SmtpSendError as exc:
            if exc.permanent:
                raise PermanentDeliveryError(exc.code) from None
            raise TransientDeliveryError(exc.code) from None
        logger.info("email delivered (managed smtp) delivery=%s user=%s", message.delivery_id, message.user_id)
        return DeliveryResult(provider_ref=email["Message-ID"])
