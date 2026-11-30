"""IdentityContactResolver against a fake identity-service, and the SMTP driver using it."""

from __future__ import annotations

import logging
import smtplib

import httpx
import pytest

from notification_service.channels.base import OutboundMessage, PermanentDeliveryError, TransientDeliveryError
from notification_service.channels.contacts import IdentityContactResolver, ServiceTokenSource
from notification_service.channels.drivers import DriverRegistry, SmtpEmailDriver
from notification_service.config import Settings

ADDRESS = "customer@example.com"


class FakeIdentity:
    def __init__(self) -> None:
        self.contacts: dict[tuple[str, str], str] = {}
        self.token_calls = 0
        self.lookups: list[httpx.Request] = []
        self.reject_next_lookup = False
        self.fail_with: int | None = None

    def handler(self, request: httpx.Request) -> httpx.Response:
        if request.url.path == "/v1/auth/service-token":
            self.token_calls += 1
            if request.headers.get("x-service-client-secret") != "resolver-test-secret":
                return httpx.Response(401)
            return httpx.Response(200, json={"access_token": f"svc-{self.token_calls}", "expires_in": 900})
        self.lookups.append(request)
        if self.fail_with:
            return httpx.Response(self.fail_with)
        if self.reject_next_lookup:
            self.reject_next_lookup = False
            return httpx.Response(401)
        if not request.headers.get("authorization", "").startswith("Bearer svc-"):
            return httpx.Response(401)
        user_id = request.url.path.split("/")[4]
        address = self.contacts.get((user_id, request.url.params["channel"]))
        if address is None:
            return httpx.Response(404, json={"code": "not_found"})
        return httpx.Response(200, json={"channel": request.url.params["channel"], "address": address})


@pytest.fixture
def identity():
    return FakeIdentity()


@pytest.fixture
def settings() -> Settings:
    return Settings(identity_service_url="http://identity.test", service_auth_client_secret="resolver-test-secret")


@pytest.fixture
async def resolver(identity, settings):
    async with httpx.AsyncClient(transport=httpx.MockTransport(identity.handler)) as client:
        yield IdentityContactResolver.from_settings(settings, client)


async def test_resolves_email_with_cached_service_token(resolver, identity) -> None:
    identity.contacts[("u1", "email")] = ADDRESS
    assert await resolver.address("healuxa-dubai", "u1", "email") == ADDRESS
    assert await resolver.address("healuxa-dubai", "u1", "email") == ADDRESS
    assert identity.token_calls == 1
    assert identity.lookups[0].url.path == "/v1/internal/users/u1/contact"


async def test_missing_contact_is_none(resolver, identity) -> None:
    assert await resolver.address("healuxa-dubai", "u2", "email") is None
    assert await resolver.address("healuxa-dubai", "u2", "push") is None  # no lookup for push
    assert len(identity.lookups) == 1


async def test_whatsapp_and_sms_use_the_phone(resolver, identity) -> None:
    identity.contacts[("u3", "sms")] = "+971501234567"
    assert await resolver.address("healuxa-dubai", "u3", "whatsapp") == "+971501234567"


async def test_expired_token_is_refreshed_once(resolver, identity) -> None:
    identity.contacts[("u4", "email")] = ADDRESS
    await resolver.address("healuxa-dubai", "u4", "email")
    identity.reject_next_lookup = True
    assert await resolver.address("healuxa-dubai", "u4", "email") == ADDRESS
    assert identity.token_calls == 2


async def test_identity_trouble_is_transient(resolver, identity) -> None:
    identity.fail_with = 503
    with pytest.raises(TransientDeliveryError):
        await resolver.address("healuxa-dubai", "u5", "email")


async def test_bad_credentials_are_transient(identity) -> None:
    async with httpx.AsyncClient(transport=httpx.MockTransport(identity.handler)) as client:
        tokens = ServiceTokenSource(client=client, token_url="http://identity.test/v1/auth/service-token", client_id="x", client_secret="wrong")
        with pytest.raises(TransientDeliveryError):
            await tokens.token()


async def test_unreachable_identity_is_transient(settings) -> None:
    def down(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused")

    async with httpx.AsyncClient(transport=httpx.MockTransport(down)) as client:
        with pytest.raises(TransientDeliveryError):
            await IdentityContactResolver.from_settings(settings, client).address("healuxa-dubai", "u6", "email")


def _message(user_id: str) -> OutboundMessage:
    return OutboundMessage(delivery_id="d", tenant_id="healuxa-dubai", user_id=user_id, channel="email", locale="en",
                           title="Reset your Healuxa password", body="Body", idempotency_key=f"send:k:{user_id}:email")


async def test_smtp_driver_addresses_mail_from_identity(resolver, identity, monkeypatch, caplog) -> None:
    identity.contacts[("u7", "email")] = ADDRESS
    smtp = Settings(email_driver="smtp", allow_real_delivery=True, smtp_host="smtp.test", smtp_password="resolver-pass",
                    service_auth_client_secret="resolver-test-secret")
    registry = DriverRegistry.from_settings(smtp, resolver)
    driver = registry.get("email")
    assert isinstance(driver, SmtpEmailDriver)
    outbox = []
    monkeypatch.setattr(driver, "_deliver", outbox.append)
    caplog.set_level(logging.DEBUG)
    await driver.send(_message("u7"))
    assert outbox[0]["To"] == ADDRESS and outbox[0]["From"] == "Healuxa <no-reply@healuxa.ae>"
    assert all(ADDRESS not in r.getMessage() for r in caplog.records)

    with pytest.raises(PermanentDeliveryError):
        await driver.send(_message("nobody"))

    def refused(email):
        raise smtplib.SMTPRecipientsRefused({})

    monkeypatch.setattr(driver, "_deliver", refused)
    with pytest.raises(PermanentDeliveryError):
        await driver.send(_message("u7"))
