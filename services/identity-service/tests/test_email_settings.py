"""Mail server settings (/v1/iam/email-settings, /v1/internal/email-settings). Synthetic values only."""

from __future__ import annotations

import json

import httpx
from httpx import AsyncClient
from sqlalchemy import select
from ulid import ULID

from identity_service.domain import email_settings
from identity_service.domain.admin_service import sync_superadmins
from identity_service.infra.db import SessionLocal
from identity_service.infra.models import AdminAuditLog, MailServerSettings

PASSWORD = "password123"
SMTP_SECRET = "synthetic-smtp-secret"

SETTINGS = {
    "enabled": True,
    "host": "smtp.example.test",
    "port": 587,
    "security": "starttls",
    "username": "no-reply@example.test",
    "password": SMTP_SECRET,
    "from_address": "no-reply@example.test",
    "from_name": "Healuxa",
    "reply_to": "admin@example.test",
}


async def _register(client: AsyncClient) -> tuple[str, dict]:
    email = f"user-{ULID()}@example.com"
    res = await client.post("/v1/auth/register", json={"identifier": email, "password": PASSWORD})
    assert res.status_code == 201, res.text
    return email, {"Authorization": f"Bearer {res.json()['access_token']}"}


async def _superadmin(client: AsyncClient) -> dict:
    email, _ = await _register(client)
    async with SessionLocal() as db:
        await sync_superadmins(db, email)
    res = await client.post("/v1/auth/login", json={"identifier": email, "password": PASSWORD})
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


async def _service(client: AsyncClient, service_headers: dict) -> dict:
    res = await client.post("/v1/auth/service-token", headers=service_headers)
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


async def test_only_super_admins_manage_settings(client: AsyncClient, service_headers) -> None:
    _, member = await _register(client)
    assert (await client.get("/v1/iam/email-settings", headers=member)).status_code == 403
    assert (await client.put("/v1/iam/email-settings", json=SETTINGS, headers=member)).status_code == 403
    assert (await client.post("/v1/iam/email-settings/test", json={"to": "a@example.test"}, headers=member)).status_code == 403
    assert (await client.get("/v1/iam/email-settings")).status_code == 401
    # The internal read takes service tokens only, never a user's (even a super admin's).
    admin = await _superadmin(client)
    assert (await client.get("/v1/internal/email-settings", headers=admin)).status_code == 403
    assert (await client.get("/v1/internal/email-settings", headers=member)).status_code == 403


async def test_password_is_write_only_encrypted_and_never_audited(client: AsyncClient, service_headers) -> None:
    admin = await _superadmin(client)
    empty = (await client.get("/v1/iam/email-settings", headers=admin)).json()
    assert empty["configured"] is False and empty["password_set"] is False and empty["port"] == 587

    res = await client.put("/v1/iam/email-settings", json=SETTINGS, headers=admin)
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["password_set"] is True and body["enabled"] is True and "password" not in body
    assert SMTP_SECRET not in res.text
    got = await client.get("/v1/iam/email-settings", headers=admin)
    assert SMTP_SECRET not in got.text and got.json()["host"] == "smtp.example.test"

    async with SessionLocal() as db:
        row = await db.get(MailServerSettings, "healuxa-dubai")
        assert row is not None and row.password_enc and SMTP_SECRET not in row.password_enc
        audits = list(await db.scalars(select(AdminAuditLog).where(AdminAuditLog.action == "email_settings.updated")))
    assert len(audits) == 1
    assert audits[0].detail["password_changed"] is True and "host" in audits[0].detail["changed"]
    assert SMTP_SECRET not in json.dumps(audits[0].detail)

    # Saving without a password keeps the stored one.
    keep = {k: v for k, v in SETTINGS.items() if k != "password"} | {"from_name": "Healuxa Team"}
    res = await client.put("/v1/iam/email-settings", json=keep, headers=admin)
    assert res.json()["password_set"] is True and res.json()["from_name"] == "Healuxa Team"

    internal = await client.get("/v1/internal/email-settings", headers=await _service(client, service_headers))
    assert internal.status_code == 200
    assert internal.json()["password"] == SMTP_SECRET and internal.json()["from_name"] == "Healuxa Team"

    audit_page = await client.get("/v1/iam/audit", params={"action": "email_settings.updated"}, headers=admin)
    entries = audit_page.json()["data"]
    assert len(entries) == 2 and entries[0]["detail"]["changed"] == ["from_name"] and entries[0]["detail"]["password_changed"] is False


async def test_validation_and_clearing(client: AsyncClient, service_headers) -> None:
    admin = await _superadmin(client)
    for bad in (
        {**SETTINGS, "security": "none"},
        {**SETTINGS, "port": 0},
        {**SETTINGS, "from_address": "not-an-address"},
        {**SETTINGS, "host": "bad host!"},
        {**SETTINGS, "host": ""},
        {**SETTINGS, "unknown": 1},
        {**SETTINGS, "clear_password": True},
    ):
        assert (await client.put("/v1/iam/email-settings", json=bad, headers=admin)).status_code == 422, bad
    # A username without any password cannot be enabled…
    no_pw = {k: v for k, v in SETTINGS.items() if k != "password"}
    assert (await client.put("/v1/iam/email-settings", json=no_pw, headers=admin)).status_code == 422
    # …but can be saved disabled, and clearing the password works.
    assert (await client.put("/v1/iam/email-settings", json={**no_pw, "enabled": False}, headers=admin)).status_code == 200
    assert (await client.put("/v1/iam/email-settings", json=SETTINGS, headers=admin)).json()["password_set"] is True
    cleared = await client.put("/v1/iam/email-settings", json={**no_pw, "enabled": False, "clear_password": True}, headers=admin)
    assert cleared.json()["password_set"] is False
    internal = await client.get("/v1/internal/email-settings", headers=await _service(client, service_headers))
    assert internal.json()["enabled"] is False and internal.json()["password"] == ""


async def test_internal_read_is_404_until_configured(client: AsyncClient, service_headers) -> None:
    res = await client.get("/v1/internal/email-settings", headers=await _service(client, service_headers))
    assert res.status_code == 404


async def test_send_test_relays_outcome_and_audits(client: AsyncClient, monkeypatch) -> None:
    admin = await _superadmin(client)
    seen: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v1/internal/email/test"
        assert request.headers["authorization"].startswith("Bearer ")
        seen.append(json.loads(request.content))
        return httpx.Response(200, json={"sent": False, "error_code": "auth_failed", "smtp_code": 535})

    monkeypatch.setattr(email_settings.notification_test_client, "transport", httpx.MockTransport(handler))
    res = await client.post("/v1/iam/email-settings/test", json={"to": "owner@example.test", "locale": "fa"}, headers=admin)
    assert res.status_code == 200
    assert res.json() == {"sent": False, "error_code": "auth_failed", "smtp_code": 535}
    assert seen == [{"to": "owner@example.test", "locale": "fa"}]

    def down(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused")

    monkeypatch.setattr(email_settings.notification_test_client, "transport", httpx.MockTransport(down))
    res = await client.post("/v1/iam/email-settings/test", json={"to": "owner@example.test"}, headers=admin)
    assert res.json()["error_code"] == "service_unavailable"
    assert (await client.post("/v1/iam/email-settings/test", json={"to": "nope"}, headers=admin)).status_code == 422

    entries = (await client.get("/v1/iam/audit", params={"action": "email_settings.test"}, headers=admin)).json()["data"]
    assert [e["detail"] for e in entries] == [
        {"sent": False, "error_code": "service_unavailable"},
        {"sent": False, "error_code": "auth_failed"},
    ]
    assert "owner@example.test" not in json.dumps(entries)


async def test_password_whitespace_from_paste_is_removed(client: AsyncClient, service_headers) -> None:
    admin = await _superadmin(client)
    res = await client.put("/v1/iam/email-settings", json={**SETTINGS, "password": f"  {SMTP_SECRET}\n"}, headers=admin)
    assert res.status_code == 200
    internal = await client.get("/v1/internal/email-settings", headers=await _service(client, service_headers))
    assert internal.json()["password"] == SMTP_SECRET
    assert (await client.put("/v1/iam/email-settings", json={**SETTINGS, "password": "   "}, headers=admin)).status_code == 422
