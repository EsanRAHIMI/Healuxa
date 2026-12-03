"""Laboratory test details on services: sample collection, preparation and time to result."""

from __future__ import annotations

from httpx import AsyncClient

from helpers import ok, practice, user

CONSULT = {"category": "Consultation", "name": "Consultation", "duration_minutes": 30, "buffer_minutes": 10, "price_type": "fixed", "professional_fee_minor": 60000, "facility_fee_minor": 15000}

LAB = {
    **CONSULT,
    "category": "lab_test",
    "name": "Complete blood count",
    "sample_collection": "both",
    "preparation": {"en": "Fast for 8 hours.", "fa": "۸ ساعت ناشتا باشید."},
    "turnaround_hours": 24,
}


async def test_lab_details_are_stored_and_public(client: AsyncClient) -> None:
    s = await practice(client)
    path = f"/v1/providers/{s['provider']['id']}/services"
    created = await ok(await client.post(path, json={**LAB, "branch_id": s["branch"]["id"]}, headers=user(s["owner"])), 201)
    assert created["sample_collection"] == "both" and created["turnaround_hours"] == 24
    assert created["preparation"]["fa"] == "۸ ساعت ناشتا باشید."
    public = await ok(await client.get(f"/v1/services/{created['id']}"))
    assert public["sample_collection"] == "both" and public["preparation"]["en"] == "Fast for 8 hours."
    patched = await ok(
        await client.patch(f"/v1/services/{created['id']}", json={"sample_collection": "home", "turnaround_hours": 48}, headers=user(s["owner"]))
    )
    assert patched["sample_collection"] == "home" and patched["turnaround_hours"] == 48


async def test_lab_details_are_validated(client: AsyncClient) -> None:
    s = await practice(client)
    path = f"/v1/providers/{s['provider']['id']}/services"
    for bad in ({"sample_collection": "drone"}, {"turnaround_hours": 0}, {"turnaround_hours": 99999}, {"preparation": {"xx": "?"}}):
        assert (await client.post(path, json={**LAB, **bad, "branch_id": s["branch"]["id"]}, headers=user(s["owner"]))).status_code == 422
    plain = await ok(await client.post(path, json={**CONSULT, "branch_id": s["branch"]["id"]}, headers=user(s["owner"])), 201)
    assert plain["sample_collection"] is None and plain["preparation"] == {} and plain["turnaround_hours"] is None
