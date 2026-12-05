"""E-mail verification: single-use link to the sign-in address; reported to services as email_verified."""

from __future__ import annotations

import secrets
from datetime import timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from ulid import ULID

from identity_service.domain import email_verification, password_reset
from identity_service.domain.security import utcnow
from identity_service.infra.db import SessionLocal
from identity_service.infra.models import EmailVerificationToken


def _pw() -> str:
    return secrets.token_urlsafe(12)


@pytest.fixture
def mailbox(monkeypatch):
    sent: list[dict] = []

    async def fake_send(self, db, *, user_id, token_id, token, locale):
        sent.append({"user_id": user_id, "token_id": token_id, "token": token, "locale": locale})

    monkeypatch.setattr(email_verification.NotificationClient, "send", fake_send)
    monkeypatch.setattr(password_reset.NotificationClient, "send_reset", fake_send)
    return sent


async def _register(client: AsyncClient, identifier: str, locale: str = "en") -> dict[str, str]:
    r = await client.post("/v1/auth/register", json={"identifier": identifier, "password": _pw(), "locale": locale})
    assert r.status_code == 201, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


async def _verified(client: AsyncClient, auth: dict[str, str]) -> bool:
    r = await client.get("/v1/auth/me", headers=auth)
    assert r.status_code == 200, r.text
    return r.json()["email_verified"]


async def _profiles(client: AsyncClient, service_headers: dict, auth: dict[str, str]) -> dict:
    user_id = (await client.get("/v1/auth/me", headers=auth)).json()["id"]
    token = (await client.post("/v1/auth/service-token", headers=service_headers)).json()["access_token"]
    r = await client.post("/v1/internal/users/profiles", json={"user_ids": [user_id]}, headers={"Authorization": f"Bearer {token}"})
    return r.json()["data"][0]


@pytest.mark.asyncio
async def test_verification_round_trip(client, mailbox, service_headers) -> None:
    auth = await _register(client, f"verify-{ULID()}@example.com", locale="fa")
    assert await _verified(client, auth) is False
    assert (await _profiles(client, service_headers, auth))["email_verified"] is False

    r = await client.post("/v1/auth/email-verification", json={}, headers=auth)
    assert r.status_code == 200 and r.json() == {"status": "sent"}
    [mail] = mailbox
    assert mail["locale"] == "fa"
    async with SessionLocal() as db:
        row = await db.scalar(select(EmailVerificationToken).where(EmailVerificationToken.id == mail["token_id"]))
    assert row.token_hash == email_verification.hash_token(mail["token"]) and row.token_hash != mail["token"]

    # The link works without a session, once
    assert (await client.post("/v1/auth/email-verification/confirm", json={"token": mail["token"]})).status_code == 204
    assert await _verified(client, auth) is True
    assert (await _profiles(client, service_headers, auth))["email_verified"] is True
    again = await client.post("/v1/auth/email-verification/confirm", json={"token": mail["token"]})
    assert again.status_code == 422
    assert (await client.post("/v1/auth/email-verification", headers=auth)).json() == {"status": "already_verified"}
    assert len(mailbox) == 1


@pytest.mark.asyncio
async def test_new_request_replaces_older_link_and_expiry_is_enforced(client, mailbox) -> None:
    auth = await _register(client, f"replace-{ULID()}@example.com")
    await client.post("/v1/auth/email-verification", headers=auth)
    await client.post("/v1/auth/email-verification", headers=auth)
    first, second = mailbox[0]["token"], mailbox[1]["token"]
    assert (await client.post("/v1/auth/email-verification/confirm", json={"token": first})).status_code == 422
    async with SessionLocal() as db:
        await db.execute(
            update(EmailVerificationToken)
            .where(EmailVerificationToken.id == mailbox[1]["token_id"])
            .values(expires_at=utcnow() - timedelta(seconds=1))
        )
        await db.commit()
    assert (await client.post("/v1/auth/email-verification/confirm", json={"token": second})).status_code == 422
    assert await _verified(client, auth) is False


@pytest.mark.asyncio
async def test_requests_need_a_session_and_are_rate_limited(client, mailbox) -> None:
    assert (await client.post("/v1/auth/email-verification")).status_code == 401
    auth = await _register(client, f"limit-{ULID()}@example.com")
    for _ in range(5):
        assert (await client.post("/v1/auth/email-verification", headers=auth)).status_code == 200
    assert (await client.post("/v1/auth/email-verification", headers=auth)).status_code == 429


@pytest.mark.asyncio
async def test_phone_accounts_have_no_email_to_verify(client, mailbox) -> None:
    auth = await _register(client, f"+97150{secrets.randbelow(10**7):07d}")
    assert (await client.post("/v1/auth/email-verification", headers=auth)).json() == {"status": "not_email"}
    assert mailbox == [] and await _verified(client, auth) is False


@pytest.mark.asyncio
async def test_password_reset_also_proves_the_email(client, mailbox) -> None:
    email = f"reset-proves-{ULID()}@example.com"
    auth = await _register(client, email)
    assert (await client.post("/v1/auth/password-reset", json={"identifier": email})).status_code == 202
    [mail] = mailbox
    assert (await client.post("/v1/auth/password-reset/confirm", json={"token": mail["token"], "password": _pw()})).status_code == 204
    async with SessionLocal() as db:
        from identity_service.infra.models import User

        user = await db.scalar(select(User).where(User.identifier == email.lower()))
    assert user is not None and user.email_verified_at is not None
    assert auth  # that session was revoked by the reset; the stored timestamp is the evidence
