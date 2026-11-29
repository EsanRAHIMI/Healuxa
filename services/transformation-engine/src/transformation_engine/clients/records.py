"""Records-grant facts from profile-service, checked before a grant is linked to a referral.

The customer's grant is created, enforced and revoked by profile-service alone; transformation-engine
only links it for the timeline. It still verifies the link: the grant must belong to the referral's
customer, name the referral's recipient and be active. Anything other than a clean answer refuses the
link (``RecordsUnavailable`` → 503).
"""

from __future__ import annotations

import logging
from typing import Literal, Protocol

import httpx
from pydantic import BaseModel, ValidationError

from transformation_engine.clients.organisations import DirectoryUnavailable, ServiceTokenSource

logger = logging.getLogger(__name__)


class RecordsUnavailable(Exception):
    """profile-service (or the token issuer) could not give a trustworthy answer."""


class GrantFacts(BaseModel):
    id: str
    user_id: str
    grantee_type: Literal["provider", "facility"]
    grantee_id: str
    status: Literal["active", "expired", "revoked"]
    record_count: int = 0


class GrantDirectory(Protocol):
    async def grant(self, tenant_id: str, grant_id: str) -> GrantFacts | None:
        """The grant's facts, or None when it does not exist in that tenant."""


class HttpGrantDirectory:
    def __init__(self, *, client: httpx.AsyncClient, base_url: str, tokens: ServiceTokenSource) -> None:
        self._client = client
        self._base_url = base_url.rstrip("/")
        self._tokens = tokens

    async def grant(self, tenant_id: str, grant_id: str) -> GrantFacts | None:
        for attempt in range(2):
            try:
                token = await self._tokens.token()
            except DirectoryUnavailable as exc:
                raise RecordsUnavailable(str(exc)) from exc
            try:
                response = await self._client.get(
                    f"{self._base_url}/v1/internal/record-grants/{grant_id}",
                    params={"tenant_id": tenant_id},
                    headers={"Authorization": f"Bearer {token}"},
                )
            except httpx.HTTPError as exc:
                logger.warning("profile-service request failed: %r", exc)
                raise RecordsUnavailable("profile-service unreachable") from exc
            if response.status_code == 401 and attempt == 0:
                self._tokens.invalidate()
                continue
            if response.status_code == 404:
                return None
            if response.status_code != 200:
                raise RecordsUnavailable(f"profile-service answered {response.status_code}")
            try:
                facts = GrantFacts.model_validate(response.json())
            except (ValueError, ValidationError) as exc:
                raise RecordsUnavailable("malformed grant facts") from exc
            if facts.id != grant_id:
                raise RecordsUnavailable("grant facts answered for a different grant")
            return facts
        raise RecordsUnavailable("profile-service rejected the service token")


_grants: HttpGrantDirectory | None = None
_http: httpx.AsyncClient | None = None


def get_grant_directory() -> GrantDirectory:
    """profile-service client (one shared connection pool); tests override this dependency."""
    from transformation_engine.config import settings

    global _grants, _http
    if _grants is None:
        _http = httpx.AsyncClient(timeout=settings.provider_timeout_seconds)
        _grants = HttpGrantDirectory(
            client=_http,
            base_url=settings.profile_service_url,
            tokens=ServiceTokenSource(
                client=_http,
                token_url=settings.identity_service_token_url,
                client_id=settings.service_auth_client_id or "",
                client_secret=settings.service_auth_client_secret or "",
            ),
        )
    return _grants


async def close_grant_directory() -> None:
    global _grants, _http
    http, _http, _grants = _http, None, None
    if http is not None:
        await http.aclose()
