"""GET /v1/internal/users/{id}/contact: service tokens only, one address per channel, 404 otherwise."""

from __future__ import annotations

import secrets

import pytest
from httpx import AsyncClient
from ulid import ULID


async def _user(client: AsyncClient, identifier: str, service_headers: dict) -> tuple[str, str]:
    r = await client.post("/v1/auth/register", json={"identifier": identifier, "password": secrets.token_urlsafe(12)})
    assert r.status_code == 201, r.text
    access = r.json()["access_token"]
    intro = await client.post("/v1/auth/introspect", json={"token": access}, headers=service_headers)
    return intro.json()["sub"], access


async def _service_bearer(client: AsyncClient, service_headers: dict) -> dict:
    r = await client.post("/v1/auth/service-token", headers=service_headers)
    assert r.status_code == 200
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.mark.asyncio
async def test_contact_requires_a_service_token(client, service_headers) -> None:
    user_id, user_access = await _user(client, f"c-{ULID()}@example.com", service_headers)
    path = f"/v1/internal/users/{user_id}/contact"
    assert (await client.get(path, params={"channel": "email"})).status_code == 401
    as_user = await client.get(path, params={"channel": "email"}, headers={"Authorization": f"Bearer {user_access}"})
    assert as_user.status_code == 403
    # Client credentials alone are not a token.
    assert (await client.get(path, params={"channel": "email"}, headers=service_headers)).status_code == 401


@pytest.mark.asyncio
async def test_contact_returns_only_the_channel_address(client, service_headers) -> None:
    email = f"contact-{ULID()}@example.com"
    user_id, _ = await _user(client, email, service_headers)
    auth = await _service_bearer(client, service_headers)
    r = await client.get(f"/v1/internal/users/{user_id}/contact", params={"channel": "email"}, headers=auth)
    assert r.status_code == 200
    assert r.json() == {"channel": "email", "address": email.lower()}
    sms = await client.get(f"/v1/internal/users/{user_id}/contact", params={"channel": "sms"}, headers=auth)
    assert sms.status_code == 404 and sms.json()["code"] == "not_found"


@pytest.mark.asyncio
async def test_contact_for_phone_and_unknown_users(client, service_headers) -> None:
    user_id, _ = await _user(client, "+971 50 123 4567", service_headers)
    auth = await _service_bearer(client, service_headers)
    sms = await client.get(f"/v1/internal/users/{user_id}/contact", params={"channel": "sms"}, headers=auth)
    assert sms.json() == {"channel": "sms", "address": "+971501234567"}
    assert (await client.get(f"/v1/internal/users/{user_id}/contact", params={"channel": "email"}, headers=auth)).status_code == 404
    missing = await client.get(f"/v1/internal/users/{ULID()}/contact", params={"channel": "email"}, headers=auth)
    assert missing.status_code == 404
    bad = await client.get(f"/v1/internal/users/{user_id}/contact", params={"channel": "push"}, headers=auth)
    assert bad.status_code == 422


@pytest.mark.asyncio
async def test_profiles_batch_returns_names_for_service_callers(client, service_headers) -> None:
    email = f"staff-{ULID()}@example.com"
    r = await client.post("/v1/auth/register", json={"identifier": email, "password": secrets.token_urlsafe(12), "full_name": "Reza Staff"})
    access = r.json()["access_token"]
    user_id = (await client.post("/v1/auth/introspect", json={"token": access}, headers=service_headers)).json()["sub"]
    bearer = await _service_bearer(client, service_headers)
    res = await client.post("/v1/internal/users/profiles", json={"user_ids": [user_id, str(ULID())]}, headers=bearer)
    assert res.status_code == 200, res.text
    [profile] = res.json()["data"]
    assert profile == {"user_id": user_id, "full_name": "Reza Staff", "username": profile["username"], "email": email.lower(), "email_verified": False}
    as_user = await client.post("/v1/internal/users/profiles", json={"user_ids": [user_id]}, headers={"Authorization": f"Bearer {access}"})
    assert as_user.status_code == 403


@pytest.mark.asyncio
async def test_account_type_upgrades_plain_users_only(client, service_headers) -> None:
    plain, plain_access = await _user(client, f"doc-{ULID()}@example.com", service_headers)
    r = await client.post(
        "/v1/auth/register",
        json={"identifier": f"clinic-{ULID()}@example.com", "password": secrets.token_urlsafe(12), "account_type": "clinic"},
    )
    clinic = (await client.post("/v1/auth/introspect", json={"token": r.json()["access_token"]}, headers=service_headers)).json()["sub"]
    bearer = await _service_bearer(client, service_headers)
    path = "/v1/internal/users/account-type"
    res = await client.post(path, json={"user_ids": [plain, clinic], "account_type": "doctor"}, headers=bearer)
    assert res.status_code == 200, res.text
    assert res.json()["updated"] == [plain]
    again = await client.post(path, json={"user_ids": [plain], "account_type": "doctor"}, headers=bearer)
    assert again.json()["updated"] == []
    me = await client.get("/v1/auth/me", headers={"Authorization": f"Bearer {plain_access}"})
    assert me.json()["account_type"] == "doctor"
    assert (await client.post(path, json={"user_ids": [plain], "account_type": "admin"}, headers=bearer)).status_code == 422
    as_user = await client.post(path, json={"user_ids": [plain], "account_type": "doctor"}, headers={"Authorization": f"Bearer {plain_access}"})
    assert as_user.status_code == 403
