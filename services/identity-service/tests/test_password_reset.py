"""Password reset: token lifecycle, no account enumeration, rate limits, session revocation."""

from __future__ import annotations

import json
import logging
import secrets
from datetime import timedelta

import httpx
import pytest
from httpx import AsyncClient
from sqlalchemy import func, select, update
from ulid import ULID

from identity_service.domain import password_reset
from identity_service.domain.security import utcnow
from identity_service.infra.db import SessionLocal
from identity_service.infra.models import OUTBOX, PasswordResetToken


def _pw() -> str:
    # Random per run: no fixed passwords in the repository.
    return secrets.token_urlsafe(12)


@pytest.fixture
def mailbox(monkeypatch):
    """Captures what identity would ask notification-service to e-mail."""
    sent: list[dict] = []

    async def fake_send(self, db, *, user_id, token_id, token, locale):
        sent.append({"user_id": user_id, "token_id": token_id, "token": token, "locale": locale})

    monkeypatch.setattr(password_reset.NotificationClient, "send_reset", fake_send)
    return sent


async def _register(client: AsyncClient, email: str, password: str, locale: str = "en") -> dict:
    r = await client.post("/v1/auth/register", json={"identifier": email, "password": password, "locale": locale})
    assert r.status_code == 201, r.text
    return r.json()


async def _login(client: AsyncClient, email: str, password: str) -> httpx.Response:
    return await client.post("/v1/auth/login", json={"identifier": email, "password": password})


async def _request(client: AsyncClient, identifier: str, **extra) -> httpx.Response:
    return await client.post("/v1/auth/password-reset", json={"identifier": identifier, **extra.pop("body", {})}, **extra)


async def _confirm(client: AsyncClient, token: str, password: str) -> httpx.Response:
    return await client.post("/v1/auth/password-reset/confirm", json={"token": token, "password": password})


async def _token_count() -> int:
    async with SessionLocal() as db:
        return await db.scalar(select(func.count()).select_from(PasswordResetToken))


@pytest.mark.asyncio
async def test_reset_round_trip_changes_password_and_revokes_sessions(client, mailbox, service_headers) -> None:
    email, old, new = f"reset-{ULID()}@example.com", _pw(), _pw()
    tokens = await _register(client, email, old, locale="fa")

    r = await _request(client, f"  {email.upper()} ")
    assert r.status_code == 202 and r.content == b""
    assert len(mailbox) == 1 and mailbox[0]["locale"] == "fa"
    raw = mailbox[0]["token"]

    async with SessionLocal() as db:
        row = await db.scalar(select(PasswordResetToken))
    assert row.token_hash == password_reset.hash_reset_token(raw) and row.token_hash != raw
    ttl = row.expires_at - row.created_at
    assert timedelta(minutes=29) < ttl <= timedelta(minutes=30, seconds=5)

    assert (await _confirm(client, raw, new)).status_code == 204
    assert (await _login(client, email, old)).status_code == 401
    assert (await _login(client, email, new)).status_code == 200

    intro = await client.post("/v1/auth/introspect", json={"token": tokens["access_token"]}, headers=service_headers)
    assert intro.json()["active"] is False, "sessions from before the reset must be revoked"
    refresh = await client.post("/v1/auth/refresh", json={"refresh_token": tokens["refresh_token"]})
    assert refresh.status_code == 401

    async with SessionLocal() as db:
        events = [r.event_type for r in (await db.execute(select(OUTBOX.c.event_type))).all()]
        bodies = [json.dumps(b) for (b,) in (await db.execute(select(OUTBOX.c.body))).all()]
    assert "auth.security_event" in events and "auth.session_revoked" in events
    assert all(raw not in b for b in bodies), "the raw token must never reach an event"


@pytest.mark.asyncio
async def test_token_is_single_use(client, mailbox) -> None:
    email = f"once-{ULID()}@example.com"
    await _register(client, email, _pw())
    await _request(client, email)
    raw = mailbox[0]["token"]
    assert (await _confirm(client, raw, _pw())).status_code == 204
    again = await _confirm(client, raw, _pw())
    assert again.status_code == 422 and again.json()["code"] == "unprocessable"


@pytest.mark.asyncio
async def test_new_request_replaces_earlier_token(client, mailbox) -> None:
    email, new = f"replace-{ULID()}@example.com", _pw()
    await _register(client, email, _pw())
    await _request(client, email)
    await _request(client, email)
    first, second = mailbox[0]["token"], mailbox[1]["token"]
    assert first != second
    assert (await _confirm(client, first, _pw())).status_code == 422
    assert (await _confirm(client, second, new)).status_code == 204
    assert (await _login(client, email, new)).status_code == 200


@pytest.mark.asyncio
async def test_expired_token_is_refused(client, mailbox) -> None:
    email = f"expired-{ULID()}@example.com"
    old = _pw()
    await _register(client, email, old)
    await _request(client, email)
    async with SessionLocal() as db:
        await db.execute(update(PasswordResetToken).values(expires_at=utcnow() - timedelta(seconds=1)))
        await db.commit()
    r = await _confirm(client, mailbox[0]["token"], _pw())
    assert r.status_code == 422 and r.json()["code"] == "unprocessable"
    assert (await _login(client, email, old)).status_code == 200


@pytest.mark.asyncio
async def test_unknown_or_phone_account_looks_the_same(client, mailbox) -> None:
    email = f"known-{ULID()}@example.com"
    await _register(client, email, _pw())
    known = await _request(client, email)
    unknown = await _request(client, f"nobody-{ULID()}@example.com")
    phone = await _request(client, "+971501234567")
    assert known.status_code == unknown.status_code == phone.status_code == 202
    assert known.content == unknown.content == phone.content == b""
    assert len(mailbox) == 1 and await _token_count() == 1


@pytest.mark.asyncio
async def test_deleted_account_gets_no_token(client, mailbox) -> None:
    email, pw = f"gone-{ULID()}@example.com", _pw()
    tokens = await _register(client, email, pw)
    r = await client.post(
        "/v1/auth/delete-account", json={"password": pw}, headers={"Authorization": f"Bearer {tokens['access_token']}"}
    )
    assert r.status_code == 204
    assert (await _request(client, email)).status_code == 202
    assert mailbox == [] and await _token_count() == 0


@pytest.mark.asyncio
async def test_rate_limited_per_identifier_whether_or_not_it_exists(client, mailbox) -> None:
    for identifier in (f"rl-{ULID()}@example.com", f"rl-missing-{ULID()}@example.com"):
        if "missing" not in identifier:
            await _register(client, identifier, _pw())
        codes = [(await _request(client, identifier)).status_code for _ in range(6)]
        assert codes == [202] * 5 + [429]
    assert len(mailbox) == 5


@pytest.mark.asyncio
async def test_rate_limited_per_ip(client, mailbox) -> None:
    headers = {"X-Forwarded-For": "203.0.113.7"}
    codes = [(await _request(client, f"ip-{i}-{ULID()}@example.com", headers=headers)).status_code for i in range(21)]
    assert codes[:20] == [202] * 20 and codes[20] == 429
    other = await _request(client, f"ip-other-{ULID()}@example.com", headers={"X-Forwarded-For": "203.0.113.8"})
    assert other.status_code == 202


@pytest.mark.asyncio
async def test_reset_clears_lockout(client, mailbox) -> None:
    email, new = f"locked-{ULID()}@example.com", _pw()
    await _register(client, email, _pw())
    for _ in range(5):
        await _login(client, email, "wrong-" + _pw())
    assert (await _login(client, email, new)).status_code == 429
    await _request(client, email)
    assert (await _confirm(client, mailbox[0]["token"], new)).status_code == 204
    assert (await _login(client, email, new)).status_code == 200


@pytest.mark.asyncio
async def test_new_password_follows_registration_policy(client, mailbox) -> None:
    email = f"policy-{ULID()}@example.com"
    await _register(client, email, _pw())
    await _request(client, email)
    r = await _confirm(client, mailbox[0]["token"], "short")
    assert r.status_code == 422
    # The token survives a rejected password.
    assert (await _confirm(client, mailbox[0]["token"], _pw())).status_code == 204


@pytest.mark.asyncio
async def test_malformed_or_unknown_token(client) -> None:
    assert (await _confirm(client, "x" * 43, _pw())).json()["code"] == "unprocessable"
    assert (await _confirm(client, "bad token!", _pw())).status_code == 422


@pytest.mark.asyncio
async def test_token_never_logged(client, monkeypatch, caplog) -> None:
    """The real sender: payload to notification-service is right and nothing logs the token."""
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(202, json={"notification_id": str(ULID()), "deliveries": []})

    monkeypatch.setattr(password_reset.notification_client, "transport", httpx.MockTransport(handler))
    email = f"wire-{ULID()}@example.com"
    await _register(client, email, _pw(), locale="ar")
    caplog.set_level(logging.DEBUG)
    assert (await _request(client, email, body={"locale": "en"})).status_code == 202

    assert len(seen) == 1
    req = seen[0]
    assert req.url.path == "/v1/notifications/send"
    assert req.headers["authorization"].startswith("Bearer ")
    assert req.headers["idempotency-key"].startswith("pwreset-")
    body = json.loads(req.content)
    assert body["template"] == "account.password_reset" and body["channels"] == ["email"] and body["locale"] == "en"
    raw = body["data"]["link"]
    assert len(raw) >= 40
    assert all(raw not in r.getMessage() and email not in r.getMessage() for r in caplog.records)
    assert (await _confirm(client, raw, _pw())).status_code == 204


@pytest.mark.asyncio
async def test_notification_outage_still_answers_202(client, monkeypatch, caplog) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("down")

    monkeypatch.setattr(password_reset.notification_client, "transport", httpx.MockTransport(handler))
    email = f"outage-{ULID()}@example.com"
    await _register(client, email, _pw())
    assert (await _request(client, email)).status_code == 202
    assert any("not queued" in r.getMessage() for r in caplog.records)
