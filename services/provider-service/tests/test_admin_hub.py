"""Admin hub: directory rows, attention groups and one-step decisions for doctors and businesses."""

from __future__ import annotations

from httpx import AsyncClient

from helpers import FACILITY_BODY, create_provider, new_user, ok, practice, staff, user


async def test_doctor_without_licence_is_approved_with_the_checked_licence(client: AsyncClient, services) -> None:
    owner = new_user()
    provider = await create_provider(client, owner, display_name="Dr. Quick Approve")
    rows = await ok(await client.get("/v1/admin/hub/providers", params={"group": "attention", "q": "Quick Approve"}, headers=staff()))
    row = next(r for r in rows["data"] if r["id"] == provider["id"])
    assert row["needs"] == "add_licence" and row["licences_submitted"] == 0

    url = f"/v1/admin/providers/{provider['id']}/approve"
    # Owners cannot approve themselves; staff must give the licence they checked when none is on file
    assert (await client.post(url, json={"note": "registry checked"}, headers=user(owner))).status_code == 403
    missing = await client.post(url, json={"note": "registry checked"}, headers=staff())
    assert missing.status_code == 422
    approved = await ok(
        await client.post(url, json={"note": "registry checked", "licence": {"issuing_authority": "dha", "number": "DHA-12345"}}, headers=staff())
    )
    assert approved["status"] == "active" and approved["verification_status"] == "verified" and approved["licence_verified"]
    assert approved["needs"] is None
    public = await ok(await client.get(f"/v1/providers/{provider['id']}"))
    assert public["status"] == "active"


async def test_doctor_with_submitted_licence_is_approved_in_one_step(client: AsyncClient, services) -> None:
    owner = new_user()
    provider = await create_provider(client, owner)
    await ok(
        await client.post(
            f"/v1/providers/{provider['id']}/credentials",
            json={"kind": "professional_license", "issuing_authority": "dha", "number": "DHA-77"},
            headers=user(owner),
        ),
        201,
    )
    rows = await ok(await client.get("/v1/admin/hub/providers", params={"group": "attention"}, headers=staff()))
    assert next(r for r in rows["data"] if r["id"] == provider["id"])["needs"] == "review_licence"
    approved = await ok(await client.post(f"/v1/admin/providers/{provider['id']}/approve", json={"note": "licence verified"}, headers=staff()))
    assert approved["status"] == "active" and approved["licences_submitted"] == 0


async def test_doctor_rejection_keeps_the_profile_offline(client: AsyncClient, services) -> None:
    owner = new_user()
    provider = await create_provider(client, owner)
    await ok(
        await client.post(
            f"/v1/providers/{provider['id']}/credentials",
            json={"kind": "professional_license", "issuing_authority": "dha", "number": "DHA-88"},
            headers=user(owner),
        ),
        201,
    )
    rejected = await ok(await client.post(f"/v1/admin/providers/{provider['id']}/reject", json={"note": "number not in registry"}, headers=staff()))
    assert rejected["status"] == "pending" and rejected["verification_status"] == "rejected"
    creds = await ok(await client.get(f"/v1/providers/{provider['id']}/credentials", headers=user(owner)))
    assert [c["status"] for c in creds["data"]] == ["rejected"]


async def test_business_decisions_and_overview(client: AsyncClient, services) -> None:
    admin = new_user()
    draft = await ok(await client.post("/v1/facilities", json={**FACILITY_BODY, "name": "Hub Draft Clinic", "license_number": None, "license_authority": None}, headers=user(admin)), 201)
    rows = await ok(await client.get("/v1/admin/hub/facilities", params={"group": "attention", "q": "Hub Draft"}, headers=staff()))
    assert next(r for r in rows["data"] if r["id"] == draft["id"])["needs"] == "incomplete"
    url = f"/v1/admin/facilities/{draft['id']}/decision"
    assert (await client.post(url, json={"decision": "approve", "note": "known clinic"}, headers=user(admin))).status_code == 403
    assert (await client.post(url, json={"decision": "request_changes", "note": "add licence"}, headers=staff())).status_code == 422
    asked = await ok(await client.post(url, json={"decision": "request_changes", "note": "add licence", "fields": ["license_number"]}, headers=staff()))
    assert asked["verification_status"] == "changes_requested" and asked["needs"] == "changes_requested"
    approved = await ok(await client.post(url, json={"decision": "approve", "note": "licence checked by phone"}, headers=staff()))
    assert approved["verification_status"] == "verified" and approved["status"] == "active" and approved["needs"] is None
    assert (await client.post(url, json={"decision": "approve", "note": "again"}, headers=staff())).status_code == 409

    s = await practice(client)
    overview = await ok(await client.get(f"/v1/admin/facilities/{s['facility']['id']}/overview", headers=staff()))
    assert overview["row"]["branches"] == 1 and overview["row"]["doctors"] == 1 and overview["row"]["staff"] >= 1
    assert overview["doctors"][0]["provider_id"] == s["provider"]["id"] and overview["doctors"][0]["branches"]
    assert overview["facility"]["private_view"] is True
    assert (await client.get(f"/v1/admin/facilities/{s['facility']['id']}/overview", headers=user(s["admin"]))).status_code == 403
