"""Native push delivery: Apple Push Notification service (HTTP/2, token auth) and Firebase Cloud
Messaging HTTP v1, using the device tokens the mobile app registers (APNs token on iOS, FCM token on
Android). Selected with ``PUSH_DRIVER=native`` plus ``ALLOW_REAL_DELIVERY=true``.

Credentials come from the environment only (``APNS_*``, ``FCM_SERVICE_ACCOUNT_JSON``); a platform
whose credentials are missing is reported at startup, and its devices are skipped, never guessed.

Outcome per message: success if any device accepted it; tokens the provider reports as gone are
returned in ``DeliveryResult.invalid_tokens`` so the worker can forget them; otherwise a transient
error (retry with backoff) if any device failed transiently, else a permanent one.
"""

from __future__ import annotations

import base64
import json
import logging
import time
import uuid
from dataclasses import dataclass
from typing import Any

import httpx
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, padding
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature

from notification_service.channels.base import (
    ContactResolver,
    DeliveryResult,
    OutboundMessage,
    PermanentDeliveryError,
    PushDevice,
    TransientDeliveryError,
)
from notification_service.config import Settings

logger = logging.getLogger(__name__)

APNS_PRODUCTION = "https://api.push.apple.com"
APNS_SANDBOX = "https://api.sandbox.push.apple.com"
FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging"
TOKEN_URL_DEFAULT = "https://oauth2.googleapis.com/token"
# Provider tokens are reused well inside their lifetime (APNs: 60 min, Google: 60 min).
_REUSE_SECONDS = 45 * 60


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _jwt(header: dict[str, Any], claims: dict[str, Any], key: Any) -> str:
    signing_input = f"{_b64url(json.dumps(header, separators=(',', ':')).encode())}.{_b64url(json.dumps(claims, separators=(',', ':')).encode())}"
    if header["alg"] == "ES256":
        der = key.sign(signing_input.encode(), ec.ECDSA(hashes.SHA256()))
        r, s = decode_dss_signature(der)
        signature = r.to_bytes(32, "big") + s.to_bytes(32, "big")
    else:  # RS256
        signature = key.sign(signing_input.encode(), padding.PKCS1v15(), hashes.SHA256())
    return f"{signing_input}.{_b64url(signature)}"


class _Outcome:
    def __init__(self) -> None:
        self.accepted: list[str] = []
        self.invalid: list[str] = []
        self.transient: list[str] = []
        self.permanent: list[str] = []


class ApnsSender:
    def __init__(self, settings: Settings, client: httpx.AsyncClient) -> None:
        self._key = serialization.load_pem_private_key(settings.apns_key_p8.replace("\\n", "\n").encode(), password=None)
        self._key_id, self._team_id, self._topic = settings.apns_key_id, settings.apns_team_id, settings.apns_bundle_id
        self._base = APNS_SANDBOX if settings.apns_use_sandbox else APNS_PRODUCTION
        self._client = client
        self._token: tuple[str, float] | None = None

    def _bearer(self) -> str:
        now = time.time()
        if self._token is None or now - self._token[1] > _REUSE_SECONDS:
            self._token = (_jwt({"alg": "ES256", "kid": self._key_id}, {"iss": self._team_id, "iat": int(now)}, self._key), now)
        return self._token[0]

    async def send(self, message: OutboundMessage, token: str, out: _Outcome) -> None:
        payload = {"aps": {"alert": {"title": message.title, "body": message.body}, "sound": "default"}, "delivery_id": message.delivery_id}
        headers = {
            "authorization": f"bearer {self._bearer()}",
            "apns-topic": self._topic,
            "apns-push-type": "alert",
            "apns-priority": "10",
            # Stable per (event, recipient, device): a retried send is collapsed by APNs, not shown twice.
            "apns-id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"{message.idempotency_key}:{token}")),
        }
        try:
            response = await self._client.post(f"{self._base}/3/device/{token}", json=payload, headers=headers)
        except httpx.HTTPError:
            out.transient.append(token)
            return
        if response.status_code == 200:
            out.accepted.append(token)
            return
        reason = _reason(response)
        if response.status_code == 410 or reason in {"BadDeviceToken", "Unregistered", "DeviceTokenNotForTopic"}:
            out.invalid.append(token)
        elif response.status_code == 403 and reason == "ExpiredProviderToken":
            self._token = None
            out.transient.append(token)
        elif response.status_code in {429, 500, 503}:
            out.transient.append(token)
        else:
            logger.warning("apns rejected delivery %s: %s %s", message.delivery_id, response.status_code, reason)
            out.permanent.append(token)


class FcmSender:
    def __init__(self, settings: Settings, client: httpx.AsyncClient) -> None:
        account = json.loads(settings.fcm_service_account_json)
        self._email = account["client_email"]
        self._project = account["project_id"]
        self._token_url = account.get("token_uri") or TOKEN_URL_DEFAULT
        self._key = serialization.load_pem_private_key(account["private_key"].encode(), password=None)
        self._client = client
        self._access: tuple[str, float] | None = None

    async def _bearer(self) -> str:
        now = time.time()
        if self._access is None or now - self._access[1] > _REUSE_SECONDS:
            assertion = _jwt(
                {"alg": "RS256", "typ": "JWT"},
                {"iss": self._email, "scope": FCM_SCOPE, "aud": self._token_url, "iat": int(now), "exp": int(now) + 3600},
                self._key,
            )
            response = await self._client.post(
                self._token_url, data={"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer", "assertion": assertion}
            )
            if response.status_code != 200:
                raise TransientDeliveryError(f"fcm auth failed ({response.status_code})")
            self._access = (response.json()["access_token"], now)
        return self._access[0]

    async def send(self, message: OutboundMessage, token: str, out: _Outcome) -> None:
        body = {
            "message": {
                "token": token,
                "notification": {"title": message.title, "body": message.body},
                "data": {"delivery_id": message.delivery_id},
                "android": {"priority": "high", "notification": {"channel_id": "default"}},
            }
        }
        try:
            bearer = await self._bearer()
            response = await self._client.post(
                f"https://fcm.googleapis.com/v1/projects/{self._project}/messages:send",
                json=body,
                headers={"authorization": f"Bearer {bearer}"},
            )
        except (httpx.HTTPError, TransientDeliveryError):
            out.transient.append(token)
            return
        if response.status_code == 200:
            out.accepted.append(token)
            return
        status = _fcm_status(response)
        if response.status_code == 404 or status in {"UNREGISTERED", "INVALID_ARGUMENT"}:
            out.invalid.append(token)
        elif response.status_code == 401:
            self._access = None
            out.transient.append(token)
        elif response.status_code in {429, 500, 503} or status in {"UNAVAILABLE", "INTERNAL", "QUOTA_EXCEEDED"}:
            out.transient.append(token)
        else:
            logger.warning("fcm rejected delivery %s: %s %s", message.delivery_id, response.status_code, status)
            out.permanent.append(token)


def _reason(response: httpx.Response) -> str:
    try:
        return str(response.json().get("reason", ""))
    except ValueError:
        return ""


def _fcm_status(response: httpx.Response) -> str:
    try:
        error = response.json().get("error", {})
        for detail in error.get("details", []):
            if detail.get("errorCode"):
                return str(detail["errorCode"])
        return str(error.get("status", ""))
    except ValueError:
        return ""


@dataclass
class NativePushDriver:
    name = "native"
    channel = "push"
    enabled = True

    apns: ApnsSender | None
    fcm: FcmSender | None

    @classmethod
    def from_settings(cls, settings: Settings, contacts: ContactResolver | None = None, client: httpx.AsyncClient | None = None) -> NativePushDriver:
        http = client or httpx.AsyncClient(http2=True, timeout=httpx.Timeout(10.0))
        apns = ApnsSender(settings, http) if settings.apns_key_p8 and settings.apns_key_id and settings.apns_team_id else None
        fcm = FcmSender(settings, http) if settings.fcm_service_account_json else None
        if apns is None and fcm is None:
            raise ValueError("PUSH_DRIVER=native needs APNS_KEY_P8/APNS_KEY_ID/APNS_TEAM_ID and/or FCM_SERVICE_ACCOUNT_JSON")
        if apns is None:
            logger.warning("push: APNs credentials not set; iOS devices will be skipped")
        if fcm is None:
            logger.warning("push: FCM credentials not set; Android devices will be skipped")
        return cls(apns=apns, fcm=fcm)

    async def send(self, message: OutboundMessage) -> DeliveryResult:
        devices: tuple[PushDevice, ...] = message.devices
        if not devices:
            raise PermanentDeliveryError("no registered device token")
        out = _Outcome()
        for device in devices:
            sender = self.apns if device.platform == "ios" else self.fcm if device.platform == "android" else None
            if sender is None:
                out.permanent.append(device.token)
                continue
            await sender.send(message, device.token, out)
        invalid = tuple(out.invalid)
        if out.accepted:
            return DeliveryResult(provider_ref=f"push:{len(out.accepted)}/{len(devices)}", invalid_tokens=invalid)
        if out.transient:
            # Forget dead tokens even when the rest must be retried.
            raise TransientDeliveryError(f"{len(out.transient)} device(s) unavailable", invalid_tokens=invalid)
        raise PermanentDeliveryError("no device accepted the notification", invalid_tokens=invalid)
