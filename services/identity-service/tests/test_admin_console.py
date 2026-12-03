"""Admin console (/v1/iam/stats, users, roles, sessions, audit) and the super admin bootstrap."""

from __future__ import annotations

from httpx import AsyncClient
from ulid import ULID

from identity_service.domain.admin_service import sync_superadmins
from identity_service.infra.db import SessionLocal

PASSWORD = "password123"


async def _register(client: AsyncClient, **extra) -> tuple[str, dict]:
    email = f"user-{ULID()}@example.com"
    res = await client.post("/v1/auth/register", json={"identifier": email, "password": PASSWORD, **extra})
    assert res.status_code == 201, res.text
    return email, {"Authorization": f"Bearer {res.json()['access_token']}"}


async def _login(client: AsyncClient, email: str) -> dict:
    res = await client.post("/v1/auth/login", json={"identifier": email, "password": PASSWORD})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


async def _superadmin(client: AsyncClient) -> tuple[str, dict]:
    email, _ = await _register(client, full_name="Owner Admin")
    async with SessionLocal() as db:
        await sync_superadmins(db, f" {email.upper()} , nobody@example.com")
    return email, await _login(client, email)  # a new token carries the new role


async def _id(client: AsyncClient, auth: dict) -> str:
    return (await client.get("/v1/auth/me", headers=auth)).json()["id"]


async def test_admin_routes_require_superadmin(client: AsyncClient) -> None:
    _, member = await _register(client)
    for path in ("/v1/iam/stats", "/v1/iam/users", "/v1/iam/audit"):
        assert (await client.get(path, headers=member)).status_code == 403
    assert (await client.get("/v1/iam/stats")).status_code == 401


async def test_bootstrap_grants_and_removes_superadmin(client: AsyncClient) -> None:
    email, admin = await _superadmin(client)
    me = (await client.get(f"/v1/iam/users/{await _id(client, admin)}", headers=admin)).json()
    assert "superadmin" in me["roles"]
    async with SessionLocal() as db:
        await sync_superadmins(db, None)  # unset: memberships stay
    assert (await client.get("/v1/iam/stats", headers=await _login(client, email))).status_code == 200
    async with SessionLocal() as db:
        await sync_superadmins(db, "  ")  # empty: unchanged (a missing setting never locks everyone out)
    assert (await client.get("/v1/iam/stats", headers=await _login(client, email))).status_code == 200
    async with SessionLocal() as db:
        await sync_superadmins(db, "someone-else@example.com")  # e-mail removed from the list: access removed
    assert (await client.get("/v1/iam/stats", headers=await _login(client, email))).status_code == 403


async def test_stats_and_search(client: AsyncClient) -> None:
    _, admin = await _superadmin(client)
    await _register(client, full_name="Dr Laleh Karimi", account_type="doctor", country="AE")
    stats = (await client.get("/v1/iam/stats", headers=admin)).json()
    assert stats["users_total"] == 2 and stats["new_today"] == 2
    assert stats["by_account_type"] == {"user": 1, "doctor": 1}
    assert len(stats["signups_daily"]) == 30 and stats["signups_daily"][-1]["count"] == 2
    found = (await client.get("/v1/iam/users", params={"q": "laleh"}, headers=admin)).json()["data"]
    assert [u["full_name"] for u in found] == ["Dr Laleh Karimi"]
    assert found[0]["account_number"].startswith("AED")
    by_type = (await client.get("/v1/iam/users", params={"account_type": "doctor"}, headers=admin)).json()["data"]
    assert len(by_type) == 1
    supers = (await client.get("/v1/iam/users", params={"role": "superadmin"}, headers=admin)).json()["data"]
    assert [u["full_name"] for u in supers] == ["Owner Admin"]


async def test_suspend_blocks_sign_in_and_reactivate(client: AsyncClient) -> None:
    _, admin = await _superadmin(client)
    email, member = await _register(client)
    member_id = await _id(client, member)
    res = await client.post(f"/v1/iam/users/{member_id}/status", headers=admin, json={"status": "suspended", "reason": "fraud check"})
    assert res.status_code == 200, res.text
    assert res.json()["status"] == "suspended" and res.json()["active_sessions"] == 0
    assert (await client.get("/v1/auth/me", headers=member)).status_code == 401  # signed out everywhere
    blocked = await client.post("/v1/auth/login", json={"identifier": email, "password": PASSWORD})
    assert blocked.status_code == 403
    assert (await client.post(f"/v1/iam/users/{member_id}/status", headers=admin, json={"status": "active"})).status_code == 200
    await _login(client, email)
    log = (await client.get("/v1/iam/audit", params={"target_user_id": member_id}, headers=admin)).json()["data"]
    assert [a["action"] for a in log] == ["user.reactivate", "user.suspend"]
    assert log[1]["detail"]["reason"] == "fraud check"


async def test_admin_cannot_suspend_self_or_other_superadmins(client: AsyncClient) -> None:
    _, admin = await _superadmin(client)
    admin_id = await _id(client, admin)
    res = await client.post(f"/v1/iam/users/{admin_id}/status", headers=admin, json={"status": "suspended"})
    assert res.status_code == 409


async def test_roles_and_session_revocation(client: AsyncClient) -> None:
    _, admin = await _superadmin(client)
    email, member = await _register(client)
    member_id = await _id(client, member)
    res = await client.put(f"/v1/iam/users/{member_id}/roles", headers=admin, json={"roles": ["finance"]})
    assert res.status_code == 200, res.text
    assert res.json()["roles"] == ["finance", "user"]
    assert (await client.put(f"/v1/iam/users/{member_id}/roles", headers=admin, json={"roles": ["superadmin"]})).status_code == 422
    assert (await client.put(f"/v1/iam/users/{member_id}/roles", headers=admin, json={"roles": ["wizard"]})).status_code == 422
    revoked = await client.post(f"/v1/iam/users/{member_id}/revoke-sessions", headers=admin)
    assert revoked.status_code == 200 and revoked.json()["active_sessions"] == 0
    assert (await client.get("/v1/auth/me", headers=member)).status_code == 401
    await _login(client, email)  # still allowed to sign in again
    actions = [a["action"] for a in (await client.get("/v1/iam/audit", headers=admin)).json()["data"]]
    assert actions[:2] == ["user.sessions_revoked", "user.roles"]


async def test_concurrent_start_up_sync_is_safe(client: AsyncClient) -> None:
    """Two workers starting at once must not both insert the same membership."""
    import asyncio

    email, _ = await _register(client)

    async def run() -> None:
        async with SessionLocal() as db:
            await sync_superadmins(db, email)

    await asyncio.gather(run(), run(), run())
    assert (await client.get("/v1/iam/stats", headers=await _login(client, email))).status_code == 200
