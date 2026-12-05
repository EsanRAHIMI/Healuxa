"""Draft → complete → submit → review (incl. requested changes) → publish → bookings; test mode; invitations."""

from __future__ import annotations

from httpx import AsyncClient
from ulid import ULID

from helpers import BRANCH_BODY, WEEKDAY_HOURS, new_user, ok, outbox_events, staff, user

DRAFT = {"type": "laboratory", "name": "Healuxa Test Lab", "city": "Dubai", "contact_email": "Lab.Owner@Example.com"}


async def _draft(client: AsyncClient, owner: str, **extra) -> dict:
    return await ok(await client.post("/v1/facilities", json={**DRAFT, **extra}, headers=user(owner)), 201)


async def test_draft_needs_only_basics_and_stays_private(client: AsyncClient) -> None:
    owner = new_user()
    draft = await _draft(client, owner)
    assert draft["verification_status"] == "draft" and draft["status"] == "pending"
    assert draft["type"] == "laboratory" and draft["contact_email"] == "lab.owner@example.com"
    assert draft["license_number"] is None and draft["booking_enabled"] is False
    assert (await client.get(f"/v1/facilities/{draft['id']}")).status_code == 404  # not public
    mine = await ok(await client.get("/v1/facilities/mine", headers=user(owner)))
    assert [f["id"] for f in mine["data"]] == [draft["id"]]


async def test_submit_reports_every_missing_field(client: AsyncClient) -> None:
    owner = new_user()
    draft = await _draft(client, owner, contact_email=None)
    res = await client.post(f"/v1/facilities/{draft['id']}/submit", json={"accept_content_license": True}, headers=user(owner))
    assert res.status_code == 422
    fields = {e["field"] for e in res.json()["errors"]}
    assert fields == {"license_authority", "license_number", "contact_email", "description", "branches"}
    # What was entered is kept even when something else is missing.
    res = await client.post(f"/v1/facilities/{draft['id']}/submit", json={"accept_content_license": True, "license_authority": "dha", "license_number": "KEEP-1"}, headers=user(owner))
    assert res.status_code == 422
    kept = await ok(await client.get(f"/v1/facilities/{draft['id']}", headers=user(owner)))
    assert kept["license_number"] == "KEEP-1" and kept["verification_status"] == "draft"


async def _complete(client: AsyncClient, owner: str, facility_id: str) -> None:
    patch = {"description": {"en": "Blood tests with home sample collection."}, "contact_email": "owner@example.com", "public_email": "hello@lab.example"}
    await ok(await client.patch(f"/v1/facilities/{facility_id}", json=patch, headers=user(owner)))
    branch = await ok(await client.post(f"/v1/facilities/{facility_id}/branches", json=BRANCH_BODY, headers=user(owner)), 201)
    await ok(await client.put(f"/v1/branches/{branch['id']}/operating-hours", json=WEEKDAY_HOURS, headers=user(owner)))


async def test_full_path_with_requested_changes_then_publish_and_bookings(client: AsyncClient) -> None:
    owner = new_user()
    draft = await _draft(client, owner)
    fid = draft["id"]
    await _complete(client, owner, fid)
    body = {"accept_content_license": True, "license_authority": "dha", "license_number": f"LAB-{ULID()}"}
    submitted = await ok(await client.post(f"/v1/facilities/{fid}/submit", json=body, headers=user(owner)))
    assert submitted["verification_status"] == "under_review" and submitted["submitted_at"]
    assert submitted["content_license_accepted_at"]

    asked = await client.post(f"/v1/facilities/{fid}/review", json={"decision": "request_changes", "note": "Licence number is unreadable", "fields": ["license_number"]}, headers=staff())
    assert asked.status_code == 200, asked.text
    assert asked.json()["verification_status"] == "changes_requested" and asked.json()["review_fields"] == ["license_number"]
    fixed = await ok(await client.patch(f"/v1/facilities/{fid}", json={"license_number": f"LAB-{ULID()}"}, headers=user(owner)))
    assert fixed["verification_status"] == "changes_requested"
    await ok(await client.post(f"/v1/facilities/{fid}/submit", json={"accept_content_license": True}, headers=user(owner)))

    # Bookings cannot be switched on before verification.
    early = await client.patch(f"/v1/facilities/{fid}", json={"booking_enabled": True}, headers=user(owner))
    assert early.status_code == 422
    await ok(await client.post(f"/v1/facilities/{fid}/review", json={"decision": "verify"}, headers=staff()))
    public = await ok(await client.get(f"/v1/facilities/{fid}"))
    assert public["booking_enabled"] is False and public["contact_email"] is None and public["public_email"] == "hello@lab.example"
    assert (await client.patch(f"/v1/facilities/{fid}", json={"license_number": "X-1"}, headers=user(owner))).status_code == 409
    on = await ok(await client.patch(f"/v1/facilities/{fid}", json={"booking_enabled": True}, headers=user(owner)))
    assert on["booking_enabled"] is True


async def test_request_changes_needs_note_and_fields(client: AsyncClient) -> None:
    owner = new_user()
    fid = (await _draft(client, owner))["id"]
    await _complete(client, owner, fid)
    await ok(await client.post(f"/v1/facilities/{fid}/submit", json={"accept_content_license": True, "license_authority": "dha", "license_number": f"L-{ULID()}"}, headers=user(owner)))
    assert (await client.post(f"/v1/facilities/{fid}/review", json={"decision": "request_changes", "note": "fix"}, headers=staff())).status_code == 422
    assert (await client.post(f"/v1/facilities/{fid}/review", json={"decision": "request_changes", "fields": ["name"]}, headers=staff())).status_code == 422


async def test_test_facility_is_never_public_bookable_or_announced(client: AsyncClient) -> None:
    owner = new_user()
    before = len(await outbox_events("catalog.facility_status_changed"))
    fid = (await _draft(client, owner, is_test=True))["id"]
    await _complete(client, owner, fid)
    await ok(await client.post(f"/v1/facilities/{fid}/submit", json={"accept_content_license": True, "license_authority": "dha", "license_number": f"T-{ULID()}"}, headers=user(owner)))
    verified = await ok(await client.post(f"/v1/facilities/{fid}/review", json={"decision": "verify"}, headers=staff()))
    assert verified["verification_status"] == "verified" and verified["is_test"] is True
    assert (await client.get(f"/v1/facilities/{fid}")).status_code == 404
    listing = await ok(await client.get("/v1/facilities", params={"limit": 100}))
    assert fid not in [f["id"] for f in listing["data"]]
    assert (await client.patch(f"/v1/facilities/{fid}", json={"booking_enabled": True}, headers=user(owner))).status_code == 422
    assert len(await outbox_events("catalog.facility_status_changed")) == before


async def test_invitation_link_adds_staff_once(client: AsyncClient, services) -> None:
    owner, scheduler, stranger = new_user(), new_user(), new_user()
    fid = (await _draft(client, owner))["id"]
    inv = await ok(await client.post(f"/v1/facilities/{fid}/invitations", json={"email": "Desk@Clinic.example", "role": "scheduler", "locale": "fa"}, headers=user(owner)), 201)
    token = inv["token"]
    assert inv["email"] == "desk@clinic.example" and token and inv["email_sent"] is True
    [mail] = services.sent
    assert mail["email"] == "desk@clinic.example" and mail["token"] == token and mail["locale"] == "fa"
    assert mail["facility_name"] == "Healuxa Test Lab" and mail["role"] == "scheduler"
    dup = await client.post(f"/v1/facilities/{fid}/invitations", json={"email": "desk@clinic.example", "role": "billing"}, headers=user(owner))
    assert dup.status_code == 409
    assert (await client.post(f"/v1/facilities/{fid}/invitations", json={"email": "x@y.example", "role": "scheduler"}, headers=user(stranger))).status_code == 403
    listed = await ok(await client.get(f"/v1/facilities/{fid}/invitations", headers=user(owner)))
    assert listed["data"][0]["token"] is None  # the secret is shown only once

    preview = await ok(await client.post("/v1/facility-invitations/preview", json={"token": token}, headers=user(scheduler)))
    assert preview["facility_name"] == "Healuxa Test Lab" and preview["role"] == "scheduler" and preview["status"] == "pending"
    # The invited e-mail must be the account's sign-in e-mail, and verified.
    services.names[scheduler] = {"user_id": scheduler, "full_name": "Sara Desk", "email": "desk@clinic.example", "username": "sara.desk"}
    unverified = await client.post("/v1/facility-invitations/accept", json={"token": token}, headers=user(scheduler))
    assert unverified.status_code == 403 and unverified.json()["errors"][0]["code"] == "email_unverified"
    services.names[scheduler]["email_verified"] = True
    member = await ok(await client.post("/v1/facility-invitations/accept", json={"token": token}, headers=user(scheduler)))
    assert member["user_id"] == scheduler and member["role"] == "scheduler"
    assert (await client.post("/v1/facility-invitations/accept", json={"token": token}, headers=user(stranger))).status_code == 409
    services.names[scheduler] = {"user_id": scheduler, "full_name": "Sara Desk", "email": "desk@clinic.example", "username": "sara.desk"}
    staff_list = await ok(await client.get(f"/v1/facilities/{fid}/staff", headers=user(owner)))
    assert {s["user_id"] for s in staff_list["data"]} == {owner, scheduler}
    named = next(s for s in staff_list["data"] if s["user_id"] == scheduler)
    assert named["full_name"] == "Sara Desk" and named["email"] == "desk@clinic.example"


async def test_revoked_invitation_cannot_be_used(client: AsyncClient) -> None:
    owner = new_user()
    fid = (await _draft(client, owner))["id"]
    inv = await ok(await client.post(f"/v1/facilities/{fid}/invitations", json={"email": "a@b.example", "role": "billing"}, headers=user(owner)), 201)
    assert (await client.delete(f"/v1/facilities/{fid}/invitations/{inv['id']}", headers=user(owner))).status_code == 204
    preview = await ok(await client.post("/v1/facility-invitations/preview", json={"token": inv["token"]}, headers=user(new_user())))
    assert preview["status"] == "revoked"
    assert (await client.post("/v1/facility-invitations/accept", json={"token": inv["token"]}, headers=user(new_user()))).status_code == 409
    assert (await client.post("/v1/facility-invitations/preview", json={"token": "x" * 40}, headers=user(new_user()))).status_code == 404


async def test_test_facility_sends_no_invitation_email(client: AsyncClient, services) -> None:
    owner = new_user()
    fid = (await _draft(client, owner, is_test=True))["id"]
    inv = await ok(await client.post(f"/v1/facilities/{fid}/invitations", json={"email": "x@y.example", "role": "billing"}, headers=user(owner)), 201)
    assert inv["email_sent"] is False and services.sent == []
