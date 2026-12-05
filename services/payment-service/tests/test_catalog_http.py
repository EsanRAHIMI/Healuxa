"""HttpCatalog reads the commercial terms from provider-service's internal API with a service token."""

import httpx

from payment_service.infra.catalog import HttpCatalog


def _transport(body: dict) -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/service-token"):
            return httpx.Response(200, json={"access_token": "t", "expires_in": 300})
        assert request.url.path == "/v1/internal/commissions/agreed"
        assert request.headers["Authorization"] == "Bearer t"
        return httpx.Response(200, json=body)

    return httpx.MockTransport(handler)


async def test_commission_terms_include_the_business_rate() -> None:
    catalog = HttpCatalog("http://provider", transport=_transport({"business_share_bps": 4000, "proposal_id": "p", "platform_fee_bps": 750}))
    assert await catalog.commission_terms("t", "f", "p") == (4000, 750)


async def test_commission_terms_default_to_none() -> None:
    catalog = HttpCatalog("http://provider", transport=_transport({"business_share_bps": None, "proposal_id": None}))
    assert await catalog.commission_terms("t", "f", "p") == (None, None)


def _finance_transport(status: int, body: dict | None = None) -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/service-token"):
            return httpx.Response(200, json={"access_token": "t", "expires_in": 300})
        assert request.url.path == "/v1/internal/finance-access"
        assert request.url.params["facility_id"] == "f" and request.url.params["user_id"] == "u"
        assert request.url.params["tenant_id"] == "t" and request.headers["Authorization"] == "Bearer t"
        return httpx.Response(status, json=body or {})

    return httpx.MockTransport(handler)


async def test_facility_finance_access_is_read_from_provider_service() -> None:
    assert await HttpCatalog("http://provider", transport=_finance_transport(200, {"allowed": True})).facility_finance_access("t", "f", "u")
    assert not await HttpCatalog("http://provider", transport=_finance_transport(200, {"allowed": False})).facility_finance_access("t", "f", "u")
    assert not await HttpCatalog("http://provider", transport=_finance_transport(404)).facility_finance_access("t", "f", "u")
