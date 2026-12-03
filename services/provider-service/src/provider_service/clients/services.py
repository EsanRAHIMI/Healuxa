"""Outbound calls to identity-service (staff names, account type) and notification-service (invitation e-mails).

Both are best effort: a staff list still works without names, and an invitation is still created
(with its copyable link) if the e-mail cannot be queued. Never logs addresses, names or tokens.
"""

from __future__ import annotations

import asyncio
import logging
import time
from typing import Protocol

import httpx

from provider_service.config import settings

logger = logging.getLogger(__name__)


class MemberDirectory(Protocol):
    async def profiles(self, tenant_id: str, user_ids: list[str]) -> dict[str, dict]: ...


class Mailer(Protocol):
    async def send_invitation(self, *, tenant_id: str, email: str, facility_name: str, role: str, token: str, invitation_id: str, locale: str) -> bool: ...


class _Tokens:
    def __init__(self) -> None:
        self._token: str | None = None
        self._expires = 0.0
        self._lock = asyncio.Lock()

    async def get(self, client: httpx.AsyncClient) -> str:
        async with self._lock:
            if self._token and time.monotonic() < self._expires:
                return self._token
            response = await client.post(
                settings.identity_service_token_url,
                headers={"X-Service-Client-Id": settings.service_auth_client_id, "X-Service-Client-Secret": settings.service_auth_client_secret},
            )
            response.raise_for_status()
            body = response.json()
            self._token = str(body["access_token"])
            self._expires = time.monotonic() + max(int(body.get("expires_in", 300)) - 30, 1)
            return self._token


class HttpServices:
    def __init__(self, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self._tokens = _Tokens()
        self._transport = transport

    async def profiles(self, tenant_id: str, user_ids: list[str]) -> dict[str, dict]:
        if not settings.outbound_enabled or not user_ids:
            return {}
        try:
            async with httpx.AsyncClient(timeout=3.0, transport=self._transport) as client:
                token = await self._tokens.get(client)
                response = await client.post(
                    f"{settings.identity_service_url.rstrip('/')}/v1/internal/users/profiles",
                    json={"user_ids": user_ids[:200]},
                    headers={"Authorization": f"Bearer {token}"},
                )
            response.raise_for_status()
            return {p["user_id"]: p for p in response.json().get("data", [])}
        except (httpx.HTTPError, ValueError, KeyError) as exc:
            logger.warning("staff names unavailable: %s", type(exc).__name__)
            return {}

    async def send_invitation(self, *, tenant_id: str, email: str, facility_name: str, role: str, token: str, invitation_id: str, locale: str) -> bool:
        if not settings.outbound_enabled:
            return False
        try:
            async with httpx.AsyncClient(timeout=5.0, transport=self._transport) as client:
                bearer = await self._tokens.get(client)
                response = await client.post(
                    f"{settings.notification_service_url.rstrip('/')}/v1/notifications/send",
                    json={
                        "email": email,
                        "tenant_id": tenant_id,
                        "template": "facility.invitation",
                        "locale": locale if locale in ("en", "ar", "fa") else "en",
                        "data": {"facility": facility_name[:120].replace("\n", " "), "role": role, "link": token},
                    },
                    headers={"Authorization": f"Bearer {bearer}", "Idempotency-Key": f"facility-invite-{invitation_id}"},
                )
            return response.status_code == 202
        except (httpx.HTTPError, ValueError, KeyError) as exc:
            logger.warning("invitation e-mail not queued: %s", type(exc).__name__)
            return False

    async def send_claim_invitation(self, *, tenant_id: str, email: str, provider_name: str, token: str, invitation_id: str, locale: str) -> bool:
        """E-mail inviting someone to take over a doctor profile; returns whether it was queued."""
        if not settings.outbound_enabled:
            return False
        try:
            async with httpx.AsyncClient(timeout=5.0, transport=self._transport) as client:
                bearer = await self._tokens.get(client)
                response = await client.post(
                    f"{settings.notification_service_url.rstrip('/')}/v1/notifications/send",
                    json={
                        "email": email,
                        "tenant_id": tenant_id,
                        "template": "provider.claim",
                        "locale": locale if locale in ("en", "ar", "fa") else "en",
                        "data": {"name": provider_name[:120].replace("\n", " "), "link": token},
                    },
                    headers={"Authorization": f"Bearer {bearer}", "Idempotency-Key": f"provider-claim-{invitation_id}"},
                )
            return response.status_code == 202
        except (httpx.HTTPError, ValueError, KeyError) as exc:
            logger.warning("claim e-mail not queued: %s", type(exc).__name__)
            return False

    async def mark_account_type(self, *, tenant_id: str, user_ids: list[str], account_type: str) -> bool:
        """Tell identity-service these accounts own a professional profile (best effort, idempotent)."""
        if not settings.outbound_enabled or not user_ids:
            return False
        try:
            async with httpx.AsyncClient(timeout=5.0, transport=self._transport) as client:
                bearer = await self._tokens.get(client)
                response = await client.post(
                    f"{settings.identity_service_url.rstrip('/')}/v1/internal/users/account-type",
                    json={"user_ids": user_ids[:200], "account_type": account_type},
                    headers={"Authorization": f"Bearer {bearer}"},
                )
            return response.status_code == 200
        except (httpx.HTTPError, ValueError, KeyError) as exc:
            logger.warning("account type not updated: %s", type(exc).__name__)
            return False

    async def notify_users(self, *, tenant_id: str, user_ids: list[str], template: str, data: dict, key: str) -> int:
        """In-app + e-mail notification to each account; returns how many were queued."""
        if not settings.outbound_enabled or not user_ids:
            return 0
        queued = 0
        try:
            async with httpx.AsyncClient(timeout=5.0, transport=self._transport) as client:
                bearer = await self._tokens.get(client)
                for user_id in dict.fromkeys(user_ids):
                    response = await client.post(
                        f"{settings.notification_service_url.rstrip('/')}/v1/notifications/send",
                        json={"user_id": user_id, "tenant_id": tenant_id, "template": template, "data": data},
                        headers={"Authorization": f"Bearer {bearer}", "Idempotency-Key": f"{key}-{user_id}"[:128]},
                    )
                    queued += response.status_code == 202
        except (httpx.HTTPError, ValueError, KeyError) as exc:
            logger.warning("notification not queued: %s", type(exc).__name__)
        return queued


_services: HttpServices | None = None


def get_services() -> HttpServices:
    global _services
    if _services is None:
        _services = HttpServices()
    return _services


def set_services(services) -> None:  # tests
    global _services
    _services = services
