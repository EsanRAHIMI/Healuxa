"""GET/PATCH /v1/auth/me and short account numbers (identity.openapi.yaml v3.5)."""

from __future__ import annotations

import re
from datetime import datetime, timezone

from httpx import AsyncClient
from ulid import ULID

from identity_service.domain.account_number import format_number, minute_key, normalise_country

NUMBER_RE = re.compile(r"^[A-Z]{2}[UDCLH]\d{6}\d{4}\d{3,}$")


async def _register(client: AsyncClient, **extra) -> dict:
    body = {"identifier": f"user-{ULID()}@example.com", "password": "password123", "locale": "en", **extra}
    res = await client.post("/v1/auth/register", json=body)
    assert res.status_code == 201, res.text
    return {"email": body["identifier"], **res.json()}


def _auth(tokens: dict) -> dict:
    return {"Authorization": f"Bearer {tokens['access_token']}"}


def test_number_format_uses_dubai_time() -> None:
    at = datetime(2026, 11, 25, 10, 3, tzinfo=timezone.utc)  # 14:03 in Dubai
    assert format_number("AE", "D", at, 1) == "AED2611251403001"
    assert minute_key("AE", at) == "AE2611251403"
    assert normalise_country("ae") == "AE"
    assert normalise_country(None) == "XX"
    assert normalise_country("T1") == "XX"


async def test_register_assigns_short_number_and_me_returns_details(client: AsyncClient) -> None:
    tokens = await _register(client, full_name="  Sara   Ahmadi ", phone="+971 50 123 4567", country="ae")
    res = await client.get("/v1/auth/me", headers=_auth(tokens))
    assert res.status_code == 200, res.text
    me = res.json()
    assert me["email"] == tokens["email"].lower()
    assert me["full_name"] == "Sara Ahmadi"
    assert me["phone"] == "+971 50 123 4567"
    assert me["country"] == "AE"
    assert me["account_type"] == "user"
    assert NUMBER_RE.match(me["account_number"]), me["account_number"]
    assert me["account_number"].startswith("AEU")


async def test_same_minute_same_country_increments_order(client: AsyncClient) -> None:
    first = (await client.get("/v1/auth/me", headers=_auth(await _register(client, country="IR")))).json()["account_number"]
    second = (await client.get("/v1/auth/me", headers=_auth(await _register(client, country="IR")))).json()["account_number"]
    other = (await client.get("/v1/auth/me", headers=_auth(await _register(client)))).json()["account_number"]
    assert first != second
    if first[3:13] == second[3:13]:  # same minute
        assert int(second[13:]) == int(first[13:]) + 1
    assert other.startswith("XXU")


async def test_cloudflare_country_header_is_used_when_body_has_none(client: AsyncClient) -> None:
    body = {"identifier": f"user-{ULID()}@example.com", "password": "password123", "account_type": "doctor"}
    res = await client.post("/v1/auth/register", json=body, headers={"CF-IPCountry": "SA"})
    assert res.status_code == 201
    me = (await client.get("/v1/auth/me", headers=_auth(res.json()))).json()
    assert me["account_number"].startswith("SAD")


async def test_patch_me_updates_and_clears_fields(client: AsyncClient) -> None:
    tokens = await _register(client)
    res = await client.patch("/v1/auth/me", headers=_auth(tokens), json={"full_name": "Ali Rezaei", "phone": "+98 912 000 0000", "locale": "fa"})
    assert res.status_code == 200, res.text
    assert res.json()["full_name"] == "Ali Rezaei"
    assert res.json()["locale"] == "fa"
    res = await client.patch("/v1/auth/me", headers=_auth(tokens), json={"phone": ""})
    assert res.status_code == 200
    assert res.json()["phone"] is None
    assert res.json()["full_name"] == "Ali Rezaei"


async def test_patch_me_rejects_bad_phone_and_unknown_fields(client: AsyncClient) -> None:
    tokens = await _register(client)
    assert (await client.patch("/v1/auth/me", headers=_auth(tokens), json={"phone": "call me"})).status_code == 422
    assert (await client.patch("/v1/auth/me", headers=_auth(tokens), json={"account_number": "X"})).status_code == 422


async def test_me_requires_token(client: AsyncClient) -> None:
    assert (await client.get("/v1/auth/me")).status_code == 401
