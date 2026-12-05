"""Doctor accounts: owners become doctor accounts; unclaimed profiles are claimed through an invitation."""

from __future__ import annotations

from httpx import AsyncClient
from sqlalchemy import update
from ulid import ULID

from helpers import create_provider, new_user, ok, staff, user
from provider_service.infra.db import SessionLocal
from provider_service.infra.models import Provider


async def _unclaimed(client: AsyncClient, name: str) -> dict:
    """A profile with no owning account, as a catalogue import leaves it."""
    provider = await create_provider(client, new_user(), display_name=name)
    async with SessionLocal() as db:
        await db.execute(update(Provider).where(Provider.id == provider["id"]).values(user_id=None))
        await db.commit()
    return provider


async def test_creating_a_profile_marks_the_account_as_a_doctor(client: AsyncClient, services) -> None:
    owner = new_user()
    await create_provider(client, owner)
    assert {"user_ids": [owner], "account_type": "doctor"}.items() <= services.account_types[-1].items()


async def test_hub_rows_show_the_owner_account(client: AsyncClient, services) -> None:
    owner = new_user()
    services.names[owner] = {"user_id": owner, "full_name": "Sara Ahmadi", "username": "sara.ahmadi", "email": "sara@example.com"}
    provider = await create_provider(client, owner, display_name=f"Dr. Owner {ULID()}")
    rows = await ok(await client.get("/v1/admin/hub/providers", params={"q": provider["display_name"]}, headers=staff()))
    [row] = rows["data"]
    assert row["owner"] == {"user_id": owner, "full_name": "Sara Ahmadi", "username": "sara.ahmadi", "email": "sara@example.com"}
    assert row["claim"] is None


async def test_unclaimed_profile_is_claimed_by_the_invited_email(client: AsyncClient, services) -> None:
    provider = await _unclaimed(client, f"Dr. Imported {ULID()}")
    url = f"/v1/admin/providers/{provider['id']}/claim-invitation"
    doctor = new_user()
    assert (await client.post(url, json={"email": "doc@example.com"}, headers=user(doctor))).status_code == 403
    first = await ok(await client.post(url, json={"email": "old@example.com"}, headers=staff()), 201)
    invitation = await ok(await client.post(url, json={"email": "Doc@Example.com", "locale": "fa"}, headers=staff()), 201)
    assert invitation["email"] == "doc@example.com" and invitation["email_sent"] and invitation["token"]
    assert services.claims[-1]["locale"] == "fa" and services.claims[-1]["provider_name"] == provider["display_name"]

    rows = await ok(await client.get("/v1/admin/hub/providers", params={"q": provider["display_name"]}, headers=staff()))
    assert rows["data"][0]["owner"] is None and rows["data"][0]["claim"]["email"] == "doc@example.com"

    # The replaced invitation no longer works
    stale = await ok(await client.post("/v1/provider-invitations/preview", json={"token": first["token"]}, headers=user(doctor)))
    assert stale["status"] == "revoked"
    preview = await ok(await client.post("/v1/provider-invitations/preview", json={"token": invitation["token"]}, headers=user(doctor)))
    assert preview["status"] == "pending" and preview["display_name"] == provider["display_name"]

    accept = "/v1/provider-invitations/accept"
    services.names[doctor] = {"user_id": doctor, "full_name": "Other", "username": "other", "email": "other@example.com"}
    assert (await client.post(accept, json={"token": invitation["token"]}, headers=user(doctor))).status_code == 403
    services.names[doctor]["email"] = "doc@example.com"
    assert (await client.post(accept, json={"token": invitation["token"]}, headers=user(doctor))).status_code == 403  # not verified
    services.names[doctor]["email_verified"] = True
    claimed = await ok(await client.post(accept, json={"token": invitation["token"]}, headers=user(doctor)))
    assert claimed["provider_id"] == provider["id"]
    assert services.account_types[-1]["user_ids"] == [doctor]

    mine = await ok(await client.get("/v1/providers/me", headers=user(doctor)))
    assert mine["id"] == provider["id"]
    assert (await client.post(accept, json={"token": invitation["token"]}, headers=user(doctor))).status_code == 409
    # The owner's own e-mail cannot be invited again; another e-mail becomes a handover invitation
    assert (await client.post(url, json={"email": "doc@example.com"}, headers=staff())).status_code == 409
    handover = await ok(await client.post(url, json={"email": "x@example.com"}, headers=staff()), 201)
    assert handover["kind"] == "transfer"


async def test_an_account_with_a_profile_cannot_claim_another(client: AsyncClient, services) -> None:
    provider = await _unclaimed(client, f"Dr. Second {ULID()}")
    doctor = new_user()
    await create_provider(client, doctor)
    services.names[doctor] = {"user_id": doctor, "full_name": None, "username": None, "email": "two@example.com", "email_verified": True}
    inv = await ok(await client.post(f"/v1/admin/providers/{provider['id']}/claim-invitation", json={"email": "two@example.com"}, headers=staff()), 201)
    res = await client.post("/v1/provider-invitations/accept", json={"token": inv["token"]}, headers=user(doctor))
    assert res.status_code == 409


async def test_withdrawn_invitation_cannot_be_used(client: AsyncClient, services) -> None:
    provider = await _unclaimed(client, f"Dr. Withdrawn {ULID()}")
    url = f"/v1/admin/providers/{provider['id']}/claim-invitation"
    inv = await ok(await client.post(url, json={"email": "w@example.com"}, headers=staff()), 201)
    assert (await client.delete(url, headers=staff())).status_code == 204
    doctor = new_user()
    services.names[doctor] = {"user_id": doctor, "full_name": None, "username": None, "email": "w@example.com", "email_verified": True}
    assert (await client.post("/v1/provider-invitations/accept", json={"token": inv["token"]}, headers=user(doctor))).status_code == 409


async def test_single_hub_row(client: AsyncClient, services) -> None:
    owner = new_user()
    provider = await create_provider(client, owner)
    row = await ok(await client.get(f"/v1/admin/hub/providers/{provider['id']}", headers=staff()))
    assert row["id"] == provider["id"] and row["owner"]["user_id"] == owner and row["needs"] == "add_licence"
    assert (await client.get(f"/v1/admin/hub/providers/{provider['id']}", headers=user(owner))).status_code == 403
