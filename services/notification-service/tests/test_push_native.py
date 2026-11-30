"""Native push driver: APNs (token auth) and FCM HTTP v1 against a fake provider, plus the worker's
handling of tokens the provider reports as gone."""

from __future__ import annotations

import base64
import json

import httpx
import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, padding, rsa
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
from httpx import AsyncClient
from sqlalchemy import select

from notification_service.channels.base import OutboundMessage, PermanentDeliveryError, PushDevice, TransientDeliveryError
from notification_service.channels.drivers import DriverRegistry
from notification_service.channels.push import NativePushDriver
from notification_service.config import Settings
from notification_service.infra.db import SessionLocal
from notification_service.infra.models import DeviceToken
from helpers import deliveries, new_id, ok, send, user

EC_KEY = ec.generate_private_key(ec.SECP256R1())
RSA_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
EC_PEM = EC_KEY.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()
RSA_PEM = RSA_KEY.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()
ACCOUNT = json.dumps({"client_email": "push@test.iam.example", "project_id": "healuxa-test", "private_key": RSA_PEM, "token_uri": "https://oauth.test/token"})
APNS_HOSTS = {"api.push.apple.com", "api.sandbox.push.apple.com"}
IOS, ANDROID = "a" * 64, "fcm-registration-token-0001"


def _unb64(part: str) -> bytes:
    return base64.urlsafe_b64decode(part + "=" * (-len(part) % 4))


def _verify(jwt: str, public_key) -> dict:
    head, claims, sig = jwt.split(".")
    data, raw = f"{head}.{claims}".encode(), _unb64(sig)
    if isinstance(public_key, ec.EllipticCurvePublicKey):
        der = encode_dss_signature(int.from_bytes(raw[:32], "big"), int.from_bytes(raw[32:], "big"))
        public_key.verify(der, data, ec.ECDSA(hashes.SHA256()))
    else:
        public_key.verify(raw, data, padding.PKCS1v15(), hashes.SHA256())
    return {"header": json.loads(_unb64(head)), "claims": json.loads(_unb64(claims))}


class FakeProviders:
    """Records requests; `apns` / `fcm` map a token to the (status, json) to answer."""

    def __init__(self) -> None:
        self.apns: dict[str, tuple[int, dict]] = {}
        self.fcm: dict[str, tuple[int, dict]] = {}
        self.requests: list[httpx.Request] = []
        self.token_calls = 0

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if request.url.host == "oauth.test":
            self.token_calls += 1
            form = dict(x.split("=", 1) for x in request.content.decode().split("&"))
            jwt = _verify(form["assertion"], RSA_KEY.public_key())
            assert jwt["claims"]["scope"].endswith("firebase.messaging") and jwt["claims"]["aud"] == "https://oauth.test/token"
            return httpx.Response(200, json={"access_token": "ya29.test", "expires_in": 3600})
        if request.url.host in APNS_HOSTS:
            jwt = _verify(request.headers["authorization"].split(" ", 1)[1], EC_KEY.public_key())
            assert jwt["header"] == {"alg": "ES256", "kid": "KEY123"} and jwt["claims"]["iss"] == "TEAM123"
            assert request.headers["apns-topic"] == "ae.healuxa.app" and request.headers["apns-push-type"] == "alert"
            token = request.url.path.rsplit("/", 1)[1]
            status, body = self.apns.get(token, (200, {}))
            return httpx.Response(status, json=body)
        if request.url.host == "fcm.googleapis.com":
            assert request.headers["authorization"] == "Bearer ya29.test"
            assert request.url.path == "/v1/projects/healuxa-test/messages:send"
            token = json.loads(request.content)["message"]["token"]
            status, body = self.fcm.get(token, (200, {"name": "projects/healuxa-test/messages/1"}))
            return httpx.Response(status, json=body)
        return httpx.Response(599)


def _settings(**extra) -> Settings:
    base = dict(
        push_driver="native", allow_real_delivery=True, apns_key_p8=EC_PEM, apns_key_id="KEY123", apns_team_id="TEAM123",
        fcm_service_account_json=ACCOUNT,
    )
    return Settings(**{**base, **extra})


def _driver(fake: FakeProviders, **extra) -> NativePushDriver:
    return NativePushDriver.from_settings(_settings(**extra), client=httpx.AsyncClient(transport=httpx.MockTransport(fake.handler)))


def _message(*devices: PushDevice) -> OutboundMessage:
    return OutboundMessage(
        delivery_id="d1", tenant_id="t", user_id="u", channel="push", locale="en", title="Booking confirmed", body="See your journey",
        idempotency_key="evt:u:push", device_tokens=tuple(d.token for d in devices), devices=devices,
    )


async def test_sends_to_apns_and_fcm_with_signed_credentials() -> None:
    fake = FakeProviders()
    result = await _driver(fake).send(_message(PushDevice("ios", IOS), PushDevice("android", ANDROID)))
    assert result.provider_ref == "push:2/2" and result.invalid_tokens == ()
    apns = next(r for r in fake.requests if r.url.host in APNS_HOSTS)
    assert apns.url.host == "api.push.apple.com" and json.loads(apns.content)["aps"]["alert"]["title"] == "Booking confirmed"
    # Same event, recipient and device give the same apns-id, so a retry collapses instead of showing twice.
    again = FakeProviders()
    await _driver(again).send(_message(PushDevice("ios", IOS)))
    assert again.requests[0].headers["apns-id"] == apns.headers["apns-id"]


async def test_provider_tokens_are_reused() -> None:
    fake = FakeProviders()
    driver = _driver(fake)
    for _ in range(3):
        await driver.send(_message(PushDevice("android", ANDROID), PushDevice("ios", IOS)))
    assert fake.token_calls == 1
    bearers = {r.headers["authorization"] for r in fake.requests if r.url.host in APNS_HOSTS}
    assert len(bearers) == 1


async def test_gone_tokens_are_reported_and_others_still_succeed() -> None:
    fake = FakeProviders()
    fake.apns[IOS] = (410, {"reason": "Unregistered"})
    result = await _driver(fake).send(_message(PushDevice("ios", IOS), PushDevice("android", ANDROID)))
    assert result.provider_ref == "push:1/2" and result.invalid_tokens == (IOS,)


async def test_all_gone_is_permanent_with_tokens_to_forget() -> None:
    fake = FakeProviders()
    fake.fcm[ANDROID] = (404, {"error": {"status": "NOT_FOUND", "details": [{"errorCode": "UNREGISTERED"}]}})
    with pytest.raises(PermanentDeliveryError) as err:
        await _driver(fake).send(_message(PushDevice("android", ANDROID)))
    assert err.value.invalid_tokens == (ANDROID,)


async def test_provider_outage_is_transient() -> None:
    fake = FakeProviders()
    fake.apns[IOS] = (503, {"reason": "ServiceUnavailable"})
    with pytest.raises(TransientDeliveryError):
        await _driver(fake).send(_message(PushDevice("ios", IOS)))


async def test_platform_without_credentials_is_skipped_not_guessed() -> None:
    fake = FakeProviders()
    driver = _driver(fake, fcm_service_account_json="")
    with pytest.raises(PermanentDeliveryError):
        await driver.send(_message(PushDevice("android", ANDROID)))
    assert fake.requests == []


def test_native_driver_needs_credentials_and_explicit_permission() -> None:
    with pytest.raises(ValueError, match="ALLOW_REAL_DELIVERY"):
        DriverRegistry.from_settings(_settings(allow_real_delivery=False))
    with pytest.raises(ValueError, match="needs APNS_KEY_P8"):
        DriverRegistry.from_settings(_settings(apns_key_p8="", fcm_service_account_json=""))
    assert DriverRegistry.from_settings(_settings()).get("push").name == "native"


async def test_worker_forgets_a_token_the_provider_rejects(client: AsyncClient, worker) -> None:
    fake = FakeProviders()
    original = worker.registry.get("push")
    worker.registry.replace("push", _driver(fake))
    try:
        uid = new_id()
        await ok(await client.post("/v1/notification-devices", json={"platform": "ios", "token": IOS}, headers=user(uid)), 201)
        await ok(await client.post("/v1/notification-devices", json={"platform": "android", "token": ANDROID}, headers=user(uid)), 201)
        fake.apns[IOS] = (410, {"reason": "Unregistered"})
        await send(client, uid)
        await worker.run_once()
        assert (await deliveries(uid))["push"].status == "sent"
        async with SessionLocal() as db:
            left = (await db.scalars(select(DeviceToken.token).where(DeviceToken.user_id == uid))).all()
        assert left == [ANDROID]
    finally:
        worker.registry.replace("push", original)
