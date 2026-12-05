"""Read-only port to provider-service's published catalog (OHS ``GET /v1/services/{id}``).

Prices for bookings come from here, server side — never from the client. Only the public offering
view is used for prices; the doctor–business commission agreement (not public) is read from the internal
API with a service token.
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Protocol

import httpx

from payment_service.config import settings


class CatalogUnavailable(Exception):
    pass


@dataclass(frozen=True)
class Offering:
    id: str
    provider_id: str
    facility_id: str | None
    status: str
    price_type: str
    professional_fee_minor: int | None
    facility_fee_minor: int | None
    currency: str


class Catalog(Protocol):
    async def get_offering(self, service_id: str) -> Offering | None: ...

    async def commission_terms(self, tenant_id: str, facility_id: str, provider_id: str) -> tuple[int | None, int | None]:
        """``(business_share_bps, platform_fee_bps)``: the doctor–business agreement's business share
        (basis points of the remainder after Healuxa's commission, None without an accepted agreement)
        and the business's own Healuxa commission rate set by the super admin (None = platform default)."""
        ...

    async def facility_finance_access(self, tenant_id: str, facility_id: str, user_id: str) -> bool:
        """Whether this user may see the facility's transactions right now (facility_admin, billing, or
        a member the facility's admin granted finance access). Read live from provider-service."""
        ...


def offering_from_contract(body: dict) -> Offering:
    def minor(money: dict | None) -> int | None:
        return int(money["amount_minor"]) if money else None

    currency = next(
        (m["currency"] for m in (body.get("price"), body.get("professional_fee"), body.get("facility_fee")) if m),
        settings.currency,
    )
    return Offering(
        id=body["id"],
        provider_id=body["provider_id"],
        facility_id=body.get("facility_id"),
        status=body.get("status") or "draft",
        price_type=body.get("price_type") or "on_request",
        professional_fee_minor=minor(body.get("professional_fee")),
        facility_fee_minor=minor(body.get("facility_fee")),
        currency=currency,
    )


class HttpCatalog:
    def __init__(self, base_url: str, *, timeout: float = 5.0, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self._base_url = base_url.rstrip("/")
        self._token: str | None = None
        self._token_expires = 0.0
        self._timeout = timeout
        self._transport = transport

    async def get_offering(self, service_id: str) -> Offering | None:
        try:
            async with httpx.AsyncClient(timeout=self._timeout, transport=self._transport) as client:
                response = await client.get(f"{self._base_url}/v1/services/{service_id}")
        except httpx.HTTPError:
            raise CatalogUnavailable("provider-service unreachable") from None
        if response.status_code == 404:
            return None
        if response.status_code != 200:
            raise CatalogUnavailable(f"provider-service returned {response.status_code}")
        return offering_from_contract(response.json())

    async def commission_terms(self, tenant_id: str, facility_id: str, provider_id: str) -> tuple[int | None, int | None]:
        # Commercial terms are not public: read them from provider-service's internal API with a service token.
        try:
            async with httpx.AsyncClient(timeout=self._timeout, transport=self._transport) as client:
                token = await self._service_token(client)
                response = await client.get(
                    f"{self._base_url}/v1/internal/commissions/agreed",
                    params={"tenant_id": tenant_id, "facility_id": facility_id, "provider_id": provider_id},
                    headers={"Authorization": f"Bearer {token}"},
                )
        except httpx.HTTPError:
            raise CatalogUnavailable("provider-service unreachable") from None
        if response.status_code != 200:
            raise CatalogUnavailable(f"provider-service returned {response.status_code} for commissions")
        body = response.json()
        share, fee = body.get("business_share_bps"), body.get("platform_fee_bps")
        return (int(share) if share is not None else None, int(fee) if fee is not None else None)

    async def facility_finance_access(self, tenant_id: str, facility_id: str, user_id: str) -> bool:
        try:
            async with httpx.AsyncClient(timeout=self._timeout, transport=self._transport) as client:
                token = await self._service_token(client)
                response = await client.get(
                    f"{self._base_url}/v1/internal/finance-access",
                    params={"tenant_id": tenant_id, "facility_id": facility_id, "user_id": user_id},
                    headers={"Authorization": f"Bearer {token}"},
                )
        except httpx.HTTPError:
            raise CatalogUnavailable("provider-service unreachable") from None
        if response.status_code == 404:
            return False
        if response.status_code != 200:
            raise CatalogUnavailable(f"provider-service returned {response.status_code} for finance access")
        return response.json().get("allowed") is True

    async def _service_token(self, client: httpx.AsyncClient) -> str:
        now = time.monotonic()
        if self._token and now < self._token_expires:
            return self._token
        response = await client.post(
            settings.identity_service_token_url,
            headers={"X-Service-Client-Id": settings.service_auth_client_id, "X-Service-Client-Secret": settings.service_auth_client_secret},
        )
        if response.status_code != 200:
            raise CatalogUnavailable(f"service token request returned {response.status_code}")
        body = response.json()
        self._token = str(body["access_token"])
        self._token_expires = now + max(int(body.get("expires_in", 300)) - 30, 1)
        return self._token


_catalog: Catalog | None = None


def get_catalog() -> Catalog:
    global _catalog
    if _catalog is None:
        _catalog = HttpCatalog(settings.provider_service_url)
    return _catalog


def set_catalog(catalog: Catalog | None) -> None:
    global _catalog
    _catalog = catalog
