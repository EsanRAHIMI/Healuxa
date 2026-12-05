"""Doctor profile handover and facility membership (provider.openapi.yaml v3.16), with synthetic accounts.

Doctor: someone else created the profile; the doctor is invited, the creator keeps access until the
doctor accepts with the verified invited e-mail, then ownership moves atomically: same profile id,
credentials, affiliations, services and availability; the creator loses every ownership-based access.

Facility: the primary admin invites people with a role and optional finance access; accepting grants
exactly that, in that facility only; admins change or revoke access; the facility always keeps an admin.
Every step is single use, expiring, revocable, e-mail-checked on the server and written to the history.
"""

from __future__ import annotations

from datetime import date, timedelta

from httpx import AsyncClient
from sqlalchemy import update

from helpers import create_verified_facility, new_user, ok, outbox_events, practice, staff, user
from provider_service.api.deps import principal_headers
from provider_service.infra.db import SessionLocal
from provider_service.infra.models import FacilityInvitation, ProviderInvitation

OFFERING = {
    "category": "consultation",
    "name": "Initial consultation",
    "duration_minutes": 30,
    "buffer_minutes": 10,
    "price_type": "fixed",
    "professional_fee_minor": 50000,
    "facility_fee_minor": 10000,
    "currency": "AED",
}


def service() -> dict[str, str]:
    return principal_headers("payment-service", permissions="service")


def person(services, user_id: str, email: str, *, verified: bool = True, name: str | None = None) -> None:
    services.names[user_id] = {"user_id": user_id, "full_name": name, "username": None, "email": email, "email_verified": verified}


async def _owned_practice(client: AsyncClient) -> dict:
    """A verified doctor profile created by an assistant account, with an affiliation, a service and a rule."""
    setup = await practice(client)
    pid, branch_id, creator = setup["provider"]["id"], setup["branch"]["id"], setup["owner"]
    setup["offering"] = await ok(
        await client.post(f"/v1/providers/{pid}/services", json={**OFFERING, "branch_id": branch_id}, headers=user(creator)), 201
    )
    setup["rule"] = await ok(
        await client.post(
            f"/v1/providers/{pid}/availability-rules",
            json={"branch_id": branch_id, "weekday": 0, "start": "09:00", "end": "12:00", "effective_from": str(date.today())},
            headers=user(creator),
        ),
        201,
    )
    return setup


# ── Doctor profile handover ─────────────────────────────────────────────────────────────────────


async def test_handover_keeps_the_profile_and_moves_access_atomically(client: AsyncClient, services) -> None:
    setup = await _owned_practice(client)
    pid, creator, doctor = setup["provider"]["id"], setup["owner"], new_user()
    person(services, creator, "assistant@example.com")
    url = f"/v1/providers/{pid}/ownership-invitation"
    before = await ok(await client.get(f"/v1/providers/{pid}", headers=user(creator)))
    credentials_before = await ok(await client.get(f"/v1/providers/{pid}/credentials", headers=user(creator)))

    # Only the owner (or platform staff) may hand the profile over
    assert (await client.post(url, json={"email": "doctor@example.com"}, headers=user(doctor))).status_code == 403
    assert (await client.post(url, json={"email": "assistant@example.com"}, headers=user(creator))).status_code == 409
    inv = await ok(await client.post(url, json={"email": "Doctor@Example.com", "locale": "ar"}, headers=user(creator)), 201)
    assert inv["kind"] == "transfer" and inv["email"] == "doctor@example.com" and inv["token"]
    assert services.claims[-1]["locale"] == "ar"
    shown = await ok(await client.get(url, headers=user(creator)))
    assert shown["invitation"]["id"] == inv["id"] and shown["invitation"]["token"] is None

    # Until acceptance the creator keeps full access and the doctor has none
    await ok(await client.patch(f"/v1/providers/{pid}", json={"bio": {"en": "Edited by the assistant."}}, headers=user(creator)))
    assert (await client.get("/v1/providers/me", headers=user(doctor))).status_code == 404

    preview = await ok(await client.post("/v1/provider-invitations/preview", json={"token": inv["token"]}, headers=user(doctor)))
    assert preview["kind"] == "transfer" and preview["status"] == "pending"

    accept = "/v1/provider-invitations/accept"
    # Wrong e-mail, then the right but unverified e-mail: refused on the server
    person(services, doctor, "someone-else@example.com")
    res = await client.post(accept, json={"token": inv["token"]}, headers=user(doctor))
    assert res.status_code == 403 and res.json()["errors"][0]["code"] == "email_mismatch"
    person(services, doctor, "doctor@example.com", verified=False)
    res = await client.post(accept, json={"token": inv["token"]}, headers=user(doctor))
    assert res.status_code == 403 and res.json()["errors"][0]["code"] == "email_unverified"
    person(services, doctor, "doctor@example.com")
    done = await ok(await client.post(accept, json={"token": inv["token"]}, headers=user(doctor)))
    assert done["provider_id"] == pid

    # Same profile id and every linked record
    mine = await ok(await client.get("/v1/providers/me", headers=user(doctor)))
    assert mine["id"] == pid and mine["display_name"] == before["display_name"] and mine["status"] == before["status"]
    assert mine["verification_status"] == before["verification_status"]
    credentials_after = await ok(await client.get(f"/v1/providers/{pid}/credentials", headers=user(doctor)))
    assert [c["id"] for c in credentials_after["data"]] == [c["id"] for c in credentials_before["data"]]
    affiliations = await ok(await client.get(f"/v1/providers/{pid}/affiliations", headers=user(doctor)))
    assert [a["id"] for a in affiliations["data"]] == [setup["affiliation"]["id"]] and affiliations["data"][0]["status"] == "active"
    rules = await ok(await client.get(f"/v1/providers/{pid}/availability-rules", headers=user(doctor)))
    assert [r["id"] for r in rules["data"]] == [setup["rule"]["id"]]
    offering = await ok(await client.get(f"/v1/services/{setup['offering']['id']}"))
    assert offering["provider_id"] == pid

    # The new owner manages the profile fully
    await ok(await client.patch(f"/v1/providers/{pid}", json={"bio": {"en": "Edited by the doctor."}}, headers=user(doctor)))
    await ok(await client.post(f"/v1/providers/{pid}/services", json={**OFFERING, "name": "Follow-up", "branch_id": setup["branch"]["id"]}, headers=user(doctor)), 201)

    # The creator's ownership-based access ended at once
    assert (await client.get("/v1/providers/me", headers=user(creator))).status_code == 404
    assert (await client.patch(f"/v1/providers/{pid}", json={"bio": {"en": "Hijack."}}, headers=user(creator))).status_code in (403, 404)
    assert (await client.get(f"/v1/providers/{pid}/credentials", headers=user(creator))).status_code in (403, 404)
    assert (await client.post(f"/v1/providers/{pid}/services", json={**OFFERING, "branch_id": setup["branch"]["id"]}, headers=user(creator))).status_code in (403, 404)
    assert (await client.get(url, headers=user(creator))).status_code == 403
    actors = principal_headers("appointment-service", permissions="service")
    params = {"tenant_id": "healuxa-dubai"}
    old = await ok(await client.get(f"/v1/internal/scheduling/actors/{creator}", params=params, headers=actors))
    new = await ok(await client.get(f"/v1/internal/scheduling/actors/{doctor}", params=params, headers=actors))
    assert old["provider_ids"] == [] and new["provider_ids"] == [pid]
    records = await ok(await client.get(f"/v1/internal/records-access/actors/{creator}", params=params, headers=actors))
    assert records["providers"] == []

    # Single use; the event names the new owner; the history records the transfer
    assert (await client.post(accept, json={"token": inv["token"]}, headers=user(doctor))).status_code == 409
    [event] = [e for e in await outbox_events("catalog.provider_status_changed") if e["payload"]["provider_id"] == pid and e["payload"].get("reason") == "ownership_transferred"]
    assert event["payload"]["owner_user_id"] == doctor
    assert services.account_types[-1]["user_ids"] == [doctor]
    history = await ok(await client.get(f"/v1/providers/{pid}/access-log", headers=user(doctor)))
    actions = [h["action"] for h in history["data"]]
    assert actions[:2] == ["ownership_transferred", "invitation_created"]
    assert history["data"][0]["detail"] == {"previous_user_id": creator} and history["data"][0]["subject_user_id"] == doctor


async def test_handover_invitation_is_revocable_and_expires(client: AsyncClient, services) -> None:
    setup = await _owned_practice(client)
    pid, creator, doctor = setup["provider"]["id"], setup["owner"], new_user()
    person(services, doctor, "doc2@example.com")
    url = f"/v1/providers/{pid}/ownership-invitation"
    accept = "/v1/provider-invitations/accept"

    revoked = await ok(await client.post(url, json={"email": "doc2@example.com"}, headers=user(creator)), 201)
    assert (await client.delete(url, headers=user(creator))).status_code == 204
    assert (await client.post(accept, json={"token": revoked["token"]}, headers=user(doctor))).status_code == 409
    assert (await ok(await client.get(url, headers=user(creator))))["invitation"] is None

    expired = await ok(await client.post(url, json={"email": "doc2@example.com"}, headers=staff()), 201)
    async with SessionLocal() as db:
        await db.execute(update(ProviderInvitation).where(ProviderInvitation.id == expired["id"]).values(expires_at=ProviderInvitation.created_at - timedelta(minutes=1)))
        await db.commit()
    assert (await client.post(accept, json={"token": expired["token"]}, headers=user(doctor))).status_code == 409
    preview = await ok(await client.post("/v1/provider-invitations/preview", json={"token": expired["token"]}, headers=user(doctor)))
    assert preview["status"] == "expired"
    # The creator still owns the profile
    assert (await ok(await client.get("/v1/providers/me", headers=user(creator))))["id"] == pid
    history = await ok(await client.get(f"/v1/providers/{pid}/access-log", headers=user(creator)))
    assert "invitation_revoked" in [h["action"] for h in history["data"]]


async def test_handover_fails_if_ownership_changed_meanwhile(client: AsyncClient, services) -> None:
    setup = await _owned_practice(client)
    pid, creator = setup["provider"]["id"], setup["owner"]
    first_doctor, second_doctor = new_user(), new_user()
    person(services, first_doctor, "first@example.com")
    person(services, second_doctor, "second@example.com")
    url = f"/v1/providers/{pid}/ownership-invitation"
    stale = await ok(await client.post(url, json={"email": "second@example.com"}, headers=user(creator)), 201)
    # Simulate a pending invitation surviving an ownership change (e.g. issued before a direct fix by staff)
    current = await ok(await client.post(url, json={"email": "first@example.com"}, headers=user(creator)), 201)
    await ok(await client.post("/v1/provider-invitations/accept", json={"token": current["token"]}, headers=user(first_doctor)))
    async with SessionLocal() as db:
        await db.execute(update(ProviderInvitation).where(ProviderInvitation.id == stale["id"]).values(status="pending"))
        await db.commit()
    res = await client.post("/v1/provider-invitations/accept", json={"token": stale["token"]}, headers=user(second_doctor))
    assert res.status_code == 409
    assert (await ok(await client.get("/v1/providers/me", headers=user(first_doctor))))["id"] == pid


# ── Facility membership ────────────────────────────────────────────────────────────────────────


async def test_member_gets_exactly_the_invited_access_in_that_facility_only(client: AsyncClient, services) -> None:
    admin, doctor_member, other_admin = new_user(), new_user(), new_user()
    facility, branch = await create_verified_facility(client, admin, type="hospital")
    other, _ = await create_verified_facility(client, other_admin, type="laboratory")
    fid = facility["id"]
    person(services, doctor_member, "member@example.com", name="Member One")

    inv = await ok(
        await client.post(f"/v1/facilities/{fid}/invitations", json={"email": "member@example.com", "role": "scheduler", "finance_access": True}, headers=user(admin)),
        201,
    )
    assert inv["finance_access"] is True and inv["role"] == "scheduler"
    preview = await ok(await client.post("/v1/facility-invitations/preview", json={"token": inv["token"]}, headers=user(doctor_member)))
    assert preview["finance_access"] is True
    joined = await ok(await client.post("/v1/facility-invitations/accept", json={"token": inv["token"]}, headers=user(doctor_member)))
    assert joined["role"] == "scheduler" and joined["finance_access"] is True and joined["can_view_finance"] is True
    assert (await client.post("/v1/facility-invitations/accept", json={"token": inv["token"]}, headers=user(doctor_member))).status_code == 409

    # What the member can and cannot do here
    seen = await ok(await client.get(f"/v1/facilities/{fid}", headers=user(doctor_member)))
    assert seen["my_role"] == "scheduler" and seen["my_finance_access"] is True and seen["private_view"] is True
    assert (await client.patch(f"/v1/facilities/{fid}", json={"name": "Renamed"}, headers=user(doctor_member))).status_code == 403
    assert (await client.post(f"/v1/facilities/{fid}/branches", json={"name": "Second branch", "address_line": "Road 2", "city": "Dubai", "country": "AE", "timezone": "Asia/Dubai"}, headers=user(doctor_member))).status_code == 403
    assert (await client.get(f"/v1/facilities/{fid}/staff", headers=user(doctor_member))).status_code == 403
    assert (await client.post(f"/v1/facilities/{fid}/invitations", json={"email": "x@example.com", "role": "facility_admin"}, headers=user(doctor_member))).status_code == 403
    # ...and nothing at another facility
    assert (await ok(await client.get(f"/v1/facilities/{other['id']}", headers=user(doctor_member))))["private_view"] is False
    assert (await client.get(f"/v1/facilities/{other['id']}/staff", headers=user(doctor_member))).status_code == 403

    # Finance access is read live by payment-service, per facility
    check = "/v1/internal/finance-access"

    def tenant_q(facility: str, member: str) -> dict:
        return {"tenant_id": "healuxa-dubai", "facility_id": facility, "user_id": member}

    assert (await ok(await client.get(check, params=tenant_q(fid, doctor_member), headers=service())))["allowed"] is True
    assert (await ok(await client.get(check, params=tenant_q(other["id"], doctor_member), headers=service())))["allowed"] is False
    assert (await client.get(check, params=tenant_q(fid, doctor_member), headers=user(doctor_member))).status_code == 403

    # The admin takes finance away, then changes the role, then removes the member
    patched = await ok(await client.patch(f"/v1/facilities/{fid}/staff/{doctor_member}", json={"finance_access": False}, headers=user(admin)))
    assert patched["finance_access"] is False and patched["can_view_finance"] is False and patched["full_name"] == "Member One"
    assert (await ok(await client.get(check, params=tenant_q(fid, doctor_member), headers=service())))["allowed"] is False
    assert (await client.patch(f"/v1/facilities/{fid}/staff/{doctor_member}", json={"role": "billing"}, headers=user(doctor_member))).status_code == 403
    billing = await ok(await client.patch(f"/v1/facilities/{fid}/staff/{doctor_member}", json={"role": "billing"}, headers=user(admin)))
    assert billing["role"] == "billing" and billing["can_view_finance"] is True
    assert (await client.delete(f"/v1/facilities/{fid}/staff/{doctor_member}", headers=user(admin))).status_code == 204
    assert (await ok(await client.get(f"/v1/facilities/{fid}", headers=user(doctor_member))))["private_view"] is False
    assert (await ok(await client.get(check, params=tenant_q(fid, doctor_member), headers=service())))["allowed"] is False

    history = await ok(await client.get(f"/v1/facilities/{fid}/access-log", headers=user(admin)))
    actions = [h["action"] for h in history["data"]]
    assert actions[:5] == ["member_removed", "member_updated", "member_updated", "invitation_accepted", "invitation_created"]
    assert history["data"][1]["detail"] == {"from": {"role": "scheduler", "finance_access": False}, "to": {"role": "billing", "finance_access": False}}
    assert (await client.get(f"/v1/facilities/{fid}/access-log", headers=user(doctor_member))).status_code == 403
    staff_events = [e["payload"] for e in await outbox_events("catalog.facility_staff_changed") if e["payload"]["facility_id"] == fid]
    assert [(e["user_id"], e["change"], e["role"]) for e in staff_events if e["user_id"] == doctor_member] == [
        (doctor_member, "added", "scheduler"),
        (doctor_member, "added", "billing"),
        (doctor_member, "removed", "billing"),
    ]


async def test_facility_always_keeps_a_primary_admin(client: AsyncClient, services) -> None:
    admin, second = new_user(), new_user()
    facility, _ = await create_verified_facility(client, admin)
    fid = facility["id"]
    # The only admin can be neither demoted nor removed
    assert (await client.patch(f"/v1/facilities/{fid}/staff/{admin}", json={"role": "scheduler"}, headers=user(admin))).status_code == 409
    assert (await client.delete(f"/v1/facilities/{fid}/staff/{admin}", headers=user(admin))).status_code == 409
    person(services, second, "second-admin@example.com")
    inv = await ok(await client.post(f"/v1/facilities/{fid}/invitations", json={"email": "second-admin@example.com", "role": "facility_admin"}, headers=user(admin)), 201)
    joined = await ok(await client.post("/v1/facility-invitations/accept", json={"token": inv["token"]}, headers=user(second)))
    assert joined["role"] == "facility_admin" and joined["can_view_finance"] is True
    # With two admins one may step down; the remaining one is protected again
    await ok(await client.patch(f"/v1/facilities/{fid}/staff/{admin}", json={"role": "scheduler"}, headers=user(admin)))
    assert (await client.patch(f"/v1/facilities/{fid}/staff/{second}", json={"role": "billing"}, headers=user(second))).status_code == 409
    assert (await client.patch(f"/v1/facilities/{fid}/staff/{admin}", json={"role": "facility_admin"}, headers=user(admin))).status_code == 403


async def test_facility_invitation_expiry_revocation_and_reinvite(client: AsyncClient, services) -> None:
    admin, invitee = new_user(), new_user()
    facility, _ = await create_verified_facility(client, admin)
    fid = facility["id"]
    person(services, invitee, "late@example.com")
    first = await ok(await client.post(f"/v1/facilities/{fid}/invitations", json={"email": "late@example.com", "role": "scheduler"}, headers=user(admin)), 201)
    async with SessionLocal() as db:
        await db.execute(update(FacilityInvitation).where(FacilityInvitation.id == first["id"]).values(expires_at=FacilityInvitation.created_at - timedelta(minutes=1)))
        await db.commit()
    assert (await client.post("/v1/facility-invitations/accept", json={"token": first["token"]}, headers=user(invitee))).status_code == 409
    # An expired invitation does not block a new one to the same address
    second = await ok(await client.post(f"/v1/facilities/{fid}/invitations", json={"email": "late@example.com", "role": "scheduler"}, headers=user(admin)), 201)
    assert (await client.delete(f"/v1/facilities/{fid}/invitations/{second['id']}", headers=user(admin))).status_code == 204
    listed = await ok(await client.get(f"/v1/facilities/{fid}/invitations", headers=user(admin)))
    revoked = next(i for i in listed["data"] if i["id"] == second["id"])
    assert revoked["status"] == "revoked" and revoked["revoked_at"]
    assert (await client.post("/v1/facility-invitations/accept", json={"token": second["token"]}, headers=user(invitee))).status_code == 409
    assert (await ok(await client.get(f"/v1/facilities/{fid}", headers=user(invitee))))["my_role"] is None
