"""Super-admin managed mail settings: lookup, the email driver that uses them, and the test-send endpoint.

All synthetic: a fake identity-service (httpx.MockTransport) and a fake SMTP sender; nothing leaves
the process.
"""

from __future__ import annotations

import smtplib
import ssl

import httpx
import pytest

from notification_service.channels import mail_settings as ms
from notification_service.channels.base import OutboundMessage, PermanentDeliveryError, TransientDeliveryError
from notification_service.channels.contacts import ServiceTokenSource
from notification_service.channels.drivers import LogDriver, managed_email_active
from notification_service.config import Settings
from notification_service.main import app
from helpers import service

CONFIG = {
    "enabled": True,
    "host": "smtp.example.test",
    "port": 587,
    "security": "starttls",
    "username": "sender@example.test",
    "password": "synthetic-secret",
    "from_address": "no-reply@example.test",
    "from_name": "Healuxa",
    "reply_to": "help@example.test",
}


class FakeIdentity:
    def __init__(self) -> None:
        self.body: dict | None = dict(CONFIG)
        self.status = 200
        self.lookups = 0

    def handler(self, request: httpx.Request) -> httpx.Response:
        if request.url.path == "/v1/auth/service-token":
            return httpx.Response(200, json={"access_token": "svc-1", "expires_in": 900})
        assert request.url.path == "/v1/internal/email-settings"
        assert request.headers["authorization"] == "Bearer svc-1"
        self.lookups += 1
        if self.status != 200:
            return httpx.Response(self.status)
        if self.body is None:
            return httpx.Response(404, json={"code": "not_found"})
        return httpx.Response(200, json=self.body)


def _source(identity: FakeIdentity, client: httpx.AsyncClient, cache: float = 60.0) -> ms.MailSettingsSource:
    tokens = ServiceTokenSource(client=client, token_url="http://identity.test/v1/auth/service-token", client_id="c", client_secret="s")
    return ms.MailSettingsSource(client=client, base_url="http://identity.test", tokens=tokens, cache_seconds=cache)


class FakeSender(ms.ManagedSmtpSender):
    def __init__(self, error: ms.SmtpSendError | None = None) -> None:
        super().__init__()
        self.sent: list[tuple[ms.MailSettings, object]] = []
        self.error = error

    def deliver(self, config, email) -> None:
        if self.error:
            raise self.error
        self.sent.append((config, email))


class Contacts:
    async def address(self, tenant_id: str, user_id: str, channel: str) -> str | None:
        return "customer@example.test" if user_id == "u1" else None


def _message(user_id: str = "u1") -> OutboundMessage:
    return OutboundMessage(
        delivery_id="d1", tenant_id="t", user_id=user_id, channel="email", locale="en",
        title="Subject", body="Body", idempotency_key="send:k:u1:email",
    )


async def test_source_reads_caches_and_hides_password_in_repr():
    identity = FakeIdentity()
    async with httpx.AsyncClient(transport=httpx.MockTransport(identity.handler)) as client:
        source = _source(identity, client)
        config = await source.get()
        assert config is not None and config.host == "smtp.example.test" and config.password == "synthetic-secret"
        assert "synthetic-secret" not in repr(config)
        assert config.sender == "Healuxa <no-reply@example.test>"
        await source.get()
        assert identity.lookups == 1  # cached
        await source.get(fresh=True)
        assert identity.lookups == 2


async def test_source_disabled_missing_and_outage():
    identity = FakeIdentity()
    async with httpx.AsyncClient(transport=httpx.MockTransport(identity.handler)) as client:
        source = _source(identity, client, cache=0)
        identity.body = {**CONFIG, "enabled": False}
        assert await source.get() is None
        identity.body = None
        assert await source.get() is None
        identity.body = dict(CONFIG)
        assert await source.get() is not None
        identity.status = 503
        # identity briefly down: the last known settings keep working; a fresh read reports the outage
        assert (await source.get()) is not None
        with pytest.raises(TransientDeliveryError):
            await source.get(fresh=True)


async def test_source_rejects_unknown_security_mode():
    identity = FakeIdentity()
    identity.body = {**CONFIG, "security": "none"}
    async with httpx.AsyncClient(transport=httpx.MockTransport(identity.handler)) as client:
        with pytest.raises(TransientDeliveryError):
            await _source(identity, client).get()


async def test_driver_uses_managed_settings_or_falls_back():
    identity = FakeIdentity()
    async with httpx.AsyncClient(transport=httpx.MockTransport(identity.handler)) as client:
        fallback = LogDriver("email")
        sender = FakeSender()
        driver = ms.ManagedEmailDriver(source=_source(identity, client, cache=0), fallback=fallback, contacts=Contacts(), sender=sender)
        result = await driver.send(_message())
        config, email = sender.sent[0]
        assert email["To"] == "customer@example.test"
        assert email["From"] == "Healuxa <no-reply@example.test>"
        assert email["Reply-To"] == "help@example.test"
        assert result.provider_ref == "<send.k.u1.email@example.test>"
        assert fallback.sent == []

        identity.body = {**CONFIG, "enabled": False}
        await driver.send(_message())
        assert len(fallback.sent) == 1 and len(sender.sent) == 1

        identity.body = dict(CONFIG)
        with pytest.raises(PermanentDeliveryError):
            await driver.send(_message("nobody"))


async def test_driver_maps_smtp_failures():
    identity = FakeIdentity()
    async with httpx.AsyncClient(transport=httpx.MockTransport(identity.handler)) as client:
        for error, expected in (
            (ms.SmtpSendError("auth_failed", permanent=False), TransientDeliveryError),
            (ms.SmtpSendError("recipient_refused", permanent=True), PermanentDeliveryError),
        ):
            driver = ms.ManagedEmailDriver(source=_source(identity, client), fallback=LogDriver("email"), contacts=Contacts(), sender=FakeSender(error))
            with pytest.raises(expected, match=error.code):
                await driver.send(_message())


class _FakeSMTP:
    raise_on: str = ""
    calls: list[str] = []

    def __init__(self, host, port, timeout=None, context=None) -> None:
        _FakeSMTP.calls.append(f"connect:{type(self).__name__}:{host}:{port}")

    def __enter__(self):
        return self

    def __exit__(self, *exc) -> None:
        return None

    def starttls(self, context=None) -> None:
        _FakeSMTP.calls.append("starttls")
        if self.raise_on == "tls":
            raise ssl.SSLError("bad cert")

    def login(self, user, password) -> None:
        _FakeSMTP.calls.append("login")
        if self.raise_on == "auth":
            raise smtplib.SMTPAuthenticationError(535, b"denied")

    def send_message(self, email) -> None:
        _FakeSMTP.calls.append("send")
        if self.raise_on == "recipient":
            raise smtplib.SMTPRecipientsRefused({"x@example.test": (550, b"no")})


class _FakeSMTPSSL(_FakeSMTP):
    pass


@pytest.mark.parametrize(
    ("raise_on", "code", "permanent"),
    [("auth", "auth_failed", False), ("tls", "tls_failed", False), ("recipient", "recipient_refused", True)],
)
def test_deliver_classifies_errors(monkeypatch, raise_on, code, permanent):
    monkeypatch.setattr(smtplib, "SMTP", _FakeSMTP)
    monkeypatch.setattr(_FakeSMTP, "raise_on", raise_on)
    config = ms.MailSettings(**{k: v for k, v in CONFIG.items() if k != "enabled"})
    with pytest.raises(ms.SmtpSendError) as info:
        ms.ManagedSmtpSender().deliver(config, ms.build_email(config, to="x@example.test", subject="s", body="b"))
    assert info.value.code == code and info.value.permanent is permanent


def test_deliver_ssl_mode_and_starttls_order(monkeypatch):
    monkeypatch.setattr(smtplib, "SMTP", _FakeSMTP)
    monkeypatch.setattr(smtplib, "SMTP_SSL", _FakeSMTPSSL)
    monkeypatch.setattr(_FakeSMTP, "raise_on", "")
    _FakeSMTP.calls = []
    base = {k: v for k, v in CONFIG.items() if k != "enabled"}
    starttls = ms.MailSettings(**base)
    ms.ManagedSmtpSender().deliver(starttls, ms.build_email(starttls, to="x@example.test", subject="s", body="b"))
    assert _FakeSMTP.calls == ["connect:_FakeSMTP:smtp.example.test:587", "starttls", "login", "send"]
    _FakeSMTP.calls = []
    implicit = ms.MailSettings(**{**base, "security": "ssl", "port": 465})
    ms.ManagedSmtpSender().deliver(implicit, ms.build_email(implicit, to="x@example.test", subject="s", body="b"))
    assert _FakeSMTP.calls == ["connect:_FakeSMTPSSL:smtp.example.test:465", "login", "send"]


def test_managed_email_gate():
    assert not managed_email_active(Settings(app_env="development", allow_real_delivery=False))
    assert managed_email_active(Settings(app_env="development", allow_real_delivery=True))
    assert not managed_email_active(Settings(app_env="development", allow_real_delivery=True, email_driver="disabled"))
    assert not managed_email_active(Settings(app_env="development", allow_real_delivery=True, managed_email_enabled=False))


async def test_test_endpoint_requires_service_token(client):
    response = await client.post("/v1/internal/email/test", json={"to": "admin@example.test"})
    assert response.status_code == 401


async def test_test_endpoint_refuses_without_real_delivery(client):
    response = await client.post("/v1/internal/email/test", json={"to": "admin@example.test"}, headers=service())
    assert response.status_code == 200
    assert response.json() == {"sent": False, "error_code": "real_delivery_not_allowed", "smtp_code": None}


class _StaticSource:
    def __init__(self, value) -> None:
        self.value = value

    async def get(self, *, fresh: bool = False):
        if isinstance(self.value, Exception):
            raise self.value
        return self.value


@pytest.fixture
def swap_state():
    """Replace app.state attributes for one test and put the originals back."""
    saved = {name: getattr(app.state, name) for name in ("mail_settings", "mail_sender")}

    def swap(**values) -> None:
        for name, value in values.items():
            setattr(app.state, name, value)

    yield swap
    swap(**saved)


async def test_test_endpoint_sends_and_reports(client, swap_state, monkeypatch):
    from notification_service.api import internal_email

    monkeypatch.setattr(internal_email.settings, "allow_real_delivery", True)
    config = ms.MailSettings(**{k: v for k, v in CONFIG.items() if k != "enabled"})
    sender = FakeSender()
    swap_state(mail_sender=sender, mail_settings=_StaticSource(None))
    r = await client.post("/v1/internal/email/test", json={"to": "admin@example.test"}, headers=service())
    assert r.json()["error_code"] == "not_configured"

    swap_state(mail_settings=_StaticSource(TransientDeliveryError("down")))
    r = await client.post("/v1/internal/email/test", json={"to": "admin@example.test"}, headers=service())
    assert r.json()["error_code"] == "settings_unavailable"

    swap_state(mail_settings=_StaticSource(config))
    r = await client.post("/v1/internal/email/test", json={"to": "admin@example.test", "locale": "fa"}, headers=service())
    assert r.json() == {"sent": True, "error_code": None, "smtp_code": None}
    _, email = sender.sent[0]
    assert email["To"] == "admin@example.test" and email["Subject"] == "ایمیل آزمایشی HEALUXA"

    sender.error = ms.SmtpSendError("auth_failed", permanent=False, smtp_code=535)
    r = await client.post("/v1/internal/email/test", json={"to": "admin@example.test"}, headers=service())
    assert r.json() == {"sent": False, "error_code": "auth_failed", "smtp_code": 535}

    r = await client.post("/v1/internal/email/test", json={"to": "not-an-address"}, headers=service())
    assert r.status_code == 422


class _AccountContacts:
    def __init__(self, uid: str) -> None:
        self.uid = uid

    async def address(self, tenant_id: str, user_id: str, channel: str) -> str | None:
        return "member@example.test" if user_id == self.uid else None


async def test_verification_and_invitation_emails_go_through_managed_settings(client, worker) -> None:
    """End to end through the delivery worker: account.email_verification (account address looked up)
    and facility.invitation (explicit address) are sent with the super admin's mail server settings."""
    import secrets

    from helpers import new_id, send

    uid = new_id()
    config = ms.MailSettings(**{k: v for k, v in CONFIG.items() if k != "enabled"})
    sender = FakeSender()
    original = worker.registry.get("email")
    worker.registry.replace(
        "email", ms.ManagedEmailDriver(source=_StaticSource(config), fallback=original, contacts=_AccountContacts(uid), sender=sender)
    )
    try:
        verify_token, invite_token = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
        await send(client, uid, "account.email_verification", key=f"emailverify-{new_id()}", data={"link": verify_token}, locale="fa")
        invite = {"email": "new.doctor@example.test", "template": "facility.invitation", "data": {"facility": "Synthetic Lab", "role": "scheduler", "link": invite_token}}
        r = await client.post("/v1/notifications/send", json=invite, headers={**service(), "Idempotency-Key": f"invite-{new_id()}"})
        assert r.status_code == 202, r.text
        await worker.run_once()
    finally:
        worker.registry.replace("email", original)

    by_to = {email["To"]: email for _, email in sender.sent}
    assert set(by_to) == {"member@example.test", "new.doctor@example.test"}
    for email in by_to.values():
        assert email["From"] == "Healuxa <no-reply@example.test>" and email["Reply-To"] == "help@example.test"
    assert f"/fa/verify-email?token={verify_token}" in by_to["member@example.test"].get_content()
    assert f"/facility/invite/{invite_token}" in by_to["new.doctor@example.test"].get_content()
