"""Contact lookup at send time: identity-service owns e-mail addresses and phone numbers.

``IdentityContactResolver`` asks ``GET /v1/internal/users/{id}/contact?channel=email|sms`` with a
client-credentials service token (same pattern as transformation-engine's ``ServiceTokenSource``).
Addresses are never stored or logged here; they exist only in memory for the one send.
404 → ``None`` (the driver dead-letters: nobody to address). Anything else unclean raises
``TransientDeliveryError`` so the worker retries with backoff.
"""

from __future__ import annotations

import asyncio
import logging
import time

import httpx

from notification_service.channels.base import TransientDeliveryError

logger = logging.getLogger(__name__)

LOOKUP_CHANNELS = {"email": "email", "sms": "sms", "whatsapp": "sms"}


class ServiceTokenSource:
    """Client-credentials service token from identity-service, cached until shortly before expiry."""

    def __init__(self, *, client: httpx.AsyncClient, token_url: str, client_id: str, client_secret: str) -> None:
        self._client = client
        self._token_url = token_url
        self._client_id = client_id
        self._client_secret = client_secret
        self._token: str | None = None
        self._expires_at = 0.0
        self._lock = asyncio.Lock()

    def invalidate(self) -> None:
        self._token = None

    async def token(self) -> str:
        async with self._lock:
            if self._token is not None and time.monotonic() < self._expires_at:
                return self._token
            try:
                response = await self._client.post(
                    self._token_url,
                    headers={"X-Service-Client-Id": self._client_id, "X-Service-Client-Secret": self._client_secret},
                )
            except httpx.HTTPError as exc:
                raise TransientDeliveryError(f"service token request failed: {type(exc).__name__}") from exc
            if response.status_code != 200:
                raise TransientDeliveryError(f"service token request returned {response.status_code}")
            try:
                body = response.json()
                token, ttl = body["access_token"], int(body.get("expires_in", 300))
            except (ValueError, KeyError, TypeError) as exc:
                raise TransientDeliveryError("malformed service token response") from exc
            self._token = token
            self._expires_at = time.monotonic() + max(ttl - 30, 1)
            return token


class IdentityContactResolver:
    def __init__(self, *, client: httpx.AsyncClient, base_url: str, tokens: ServiceTokenSource) -> None:
        self._client = client
        self._base_url = base_url.rstrip("/")
        self._tokens = tokens

    @classmethod
    def from_settings(cls, settings, client: httpx.AsyncClient) -> IdentityContactResolver:
        base = settings.identity_service_url.rstrip("/")
        tokens = ServiceTokenSource(
            client=client,
            token_url=f"{base}/v1/auth/service-token",
            client_id=settings.service_auth_client_id,
            client_secret=settings.service_auth_client_secret,
        )
        return cls(client=client, base_url=base, tokens=tokens)

    async def address(self, tenant_id: str, user_id: str, channel: str) -> str | None:
        lookup = LOOKUP_CHANNELS.get(channel)
        if lookup is None:
            return None
        for attempt in range(2):
            token = await self._tokens.token()
            try:
                response = await self._client.get(
                    f"{self._base_url}/v1/internal/users/{user_id}/contact",
                    params={"channel": lookup},
                    headers={"Authorization": f"Bearer {token}"},
                )
            except httpx.HTTPError as exc:
                raise TransientDeliveryError(f"contact lookup failed: {type(exc).__name__}") from exc
            if response.status_code == 401 and attempt == 0:
                self._tokens.invalidate()  # token expired or keys rotated: fetch a fresh one once
                continue
            if response.status_code == 404:
                return None
            if response.status_code != 200:
                raise TransientDeliveryError(f"contact lookup returned {response.status_code}")
            try:
                address = response.json()["address"]
            except (ValueError, KeyError, TypeError) as exc:
                raise TransientDeliveryError("malformed contact response") from exc
            return address if isinstance(address, str) and address else None
        raise TransientDeliveryError("contact lookup unauthorized")
