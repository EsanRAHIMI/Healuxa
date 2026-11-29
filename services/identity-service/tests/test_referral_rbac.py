"""referrals RBAC (migration 0013): every account may read and act on referrals it is a party to;
transformation-engine decides the party from the journey and live practice membership."""

from __future__ import annotations

import secrets

from sqlalchemy import select

from identity_service.config import settings
from identity_service.infra.db import SessionLocal
from identity_service.infra.models import Role

REFERRALS = {"referrals:read", "referrals:write"}


async def _permissions(role_name: str) -> set[str]:
    async with SessionLocal() as db:
        role = await db.scalar(select(Role).where(Role.tenant_id == settings.tenant_default, Role.name == role_name))
    assert role is not None
    return set(role.permissions or [])


async def test_user_and_admin_roles_have_referral_permissions() -> None:
    assert REFERRALS <= await _permissions("user")
    assert REFERRALS <= await _permissions("admin")


async def test_finance_role_gets_no_referral_access() -> None:
    assert not REFERRALS & await _permissions("finance")


async def test_new_account_token_carries_referral_permissions(client) -> None:
    password = f"Rf-{secrets.token_hex(8)}-Aa1"
    response = await client.post("/v1/auth/register", json={"identifier": "referral-rbac@example.com", "password": password, "locale": "en"})
    assert response.status_code == 201, response.text
    introspect = await client.post(
        "/v1/auth/introspect",
        json={"token": response.json()["access_token"]},
        headers={"X-Service-Client-Id": settings.service_auth_client_id, "X-Service-Client-Secret": settings.service_auth_client_secret},
    )
    assert REFERRALS <= set(introspect.json()["perms"])
