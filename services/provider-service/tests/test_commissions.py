"""Doctor–business commission agreements: propose, accept/decline/withdraw, history, internal lookup."""

from __future__ import annotations

from httpx import AsyncClient

from helpers import new_user, ok, practice, staff, user
from provider_service.api.deps import principal_headers


def service() -> dict[str, str]:
    return principal_headers("payment-service", permissions="service")


async def _agreed(client: AsyncClient, setup: dict) -> dict:
    params = {"tenant_id": "healuxa-dubai", "facility_id": setup["facility"]["id"], "provider_id": setup["provider"]["id"]}
    return await ok(await client.get("/v1/internal/commissions/agreed", params=params, headers=service()))


async def test_business_proposes_doctor_accepts_and_history_is_shared(client: AsyncClient, services) -> None:
    s = await practice(client)
    pair = {"facility_id": s["facility"]["id"], "provider_id": s["provider"]["id"]}
    assert (await _agreed(client, s))["business_share_bps"] is None

    proposed = await ok(await client.post("/v1/commissions/proposals", json={**pair, "business_share_bps": 3000, "note": "standard"}, headers=user(s["admin"])), 201)
    assert proposed["pending"]["business_share_bps"] == 3000 and proposed["pending"]["proposed_by_side"] == "facility"
    assert proposed["business_share_bps"] is None and proposed["my_sides"] == ["facility"]
    pid = proposed["pending"]["id"]
    [note] = services.notified
    assert note["template"] == "commission.proposed" and note["user_ids"] == [s["owner"]] and note["data"]["share"] == "30%"

    # The proposing side cannot accept its own proposal; the doctor can.
    assert (await client.post(f"/v1/commissions/proposals/{pid}/accept", json={}, headers=user(s["admin"]))).status_code == 403
    accepted = await ok(await client.post(f"/v1/commissions/proposals/{pid}/accept", json={"note": "ok"}, headers=user(s["owner"])))
    assert accepted["business_share_bps"] == 3000 and accepted["pending"] is None and accepted["agreed_at"]
    assert (await _agreed(client, s))["business_share_bps"] == 3000
    answer = services.notified[-1]
    assert answer["template"] == "commission.answered" and answer["user_ids"] == [s["admin"]] and answer["data"]["outcome"] == "accepted"

    # Both sides and Healuxa staff see the same history.
    for headers in (user(s["admin"]), staff()):
        listing = await ok(await client.get("/v1/commissions", params={"facility_id": pair["facility_id"]}, headers=headers))
        assert [h["status"] for h in listing["data"][0]["history"]] == ["accepted"]
    mine = await ok(await client.get("/v1/commissions", params={"provider_id": pair["provider_id"]}, headers=user(s["owner"])))
    assert mine["data"][0]["facility_name"] and mine["data"][0]["my_sides"] == ["provider"]


async def test_doctor_counter_proposal_supersedes_and_decline_keeps_old_share(client: AsyncClient) -> None:
    s = await practice(client)
    pair = {"facility_id": s["facility"]["id"], "provider_id": s["provider"]["id"]}
    first = await ok(await client.post("/v1/commissions/proposals", json={**pair, "business_share_bps": 4000}, headers=user(s["admin"])), 201)
    await ok(await client.post(f"/v1/commissions/proposals/{first['pending']['id']}/accept", json={}, headers=user(s["owner"])))

    second = await ok(await client.post("/v1/commissions/proposals", json={**pair, "business_share_bps": 3500}, headers=user(s["admin"])), 201)
    counter = await ok(await client.post("/v1/commissions/proposals", json={**pair, "business_share_bps": 2500}, headers=user(s["owner"])), 201)
    assert counter["pending"]["proposed_by_side"] == "provider"
    statuses = [h["status"] for h in counter["history"]]
    assert statuses == ["pending", "superseded", "accepted"]
    assert second["pending"]["id"] in [h["id"] for h in counter["history"] if h["status"] == "superseded"]

    declined = await ok(await client.post(f"/v1/commissions/proposals/{counter['pending']['id']}/decline", json={"note": "too low"}, headers=user(s["admin"])))
    assert declined["business_share_bps"] == 4000  # the last accepted share still applies
    assert declined["history"][0]["decision_note"] == "too low"
    assert (await client.post(f"/v1/commissions/proposals/{counter['pending']['id']}/accept", json={}, headers=user(s["admin"]))).status_code == 409


async def test_withdraw_and_access_rules(client: AsyncClient) -> None:
    s = await practice(client)
    pair = {"facility_id": s["facility"]["id"], "provider_id": s["provider"]["id"]}
    stranger = new_user()
    assert (await client.post("/v1/commissions/proposals", json={**pair, "business_share_bps": 1000}, headers=user(stranger))).status_code == 403
    assert (await client.get("/v1/commissions", params={"facility_id": pair["facility_id"]}, headers=user(stranger))).status_code == 403
    assert (await client.post("/v1/commissions/proposals", json={**pair, "business_share_bps": 10001}, headers=user(s["admin"]))).status_code == 422
    p = await ok(await client.post("/v1/commissions/proposals", json={**pair, "business_share_bps": 2000}, headers=user(s["admin"])), 201)
    pid = p["pending"]["id"]
    assert (await client.post(f"/v1/commissions/proposals/{pid}/withdraw", json={}, headers=user(s["owner"]))).status_code == 403
    w = await ok(await client.post(f"/v1/commissions/proposals/{pid}/withdraw", json={}, headers=user(s["admin"])))
    assert w["history"][0]["status"] == "withdrawn" and w["business_share_bps"] is None


async def test_pair_must_be_affiliated(client: AsyncClient) -> None:
    a, b = await practice(client), await practice(client)
    res = await client.post(
        "/v1/commissions/proposals",
        json={"facility_id": a["facility"]["id"], "provider_id": b["provider"]["id"], "business_share_bps": 1000},
        headers=user(a["admin"]),
    )
    assert res.status_code == 422


async def test_internal_lookup_needs_service_credentials(client: AsyncClient) -> None:
    s = await practice(client)
    params = {"tenant_id": "healuxa-dubai", "facility_id": s["facility"]["id"], "provider_id": s["provider"]["id"]}
    assert (await client.get("/v1/internal/commissions/agreed", params=params, headers=user(s["admin"]))).status_code == 403


def superadmin() -> dict[str, str]:
    return principal_headers(new_user(), permissions="commission:manage")


async def test_super_admin_sets_a_business_rate_with_history(client: AsyncClient, services) -> None:
    s = await practice(client)
    fid = s["facility"]["id"]
    assert (await _agreed(client, s))["platform_fee_bps"] is None
    url = f"/v1/admin/facilities/{fid}/platform-fee"
    # The business and ordinary staff cannot change it
    for headers in (user(s["admin"]), staff()):
        assert (await client.put(url, json={"platform_fee_bps": 500}, headers=headers)).status_code == 403
        assert (await client.get("/v1/admin/platform-fees", headers=headers)).status_code == 403
    assert (await client.put(url, json={"platform_fee_bps": 6000}, headers=superadmin())).status_code == 422

    set_ = await ok(await client.put(url, json={"platform_fee_bps": 750, "note": "launch partner"}, headers=superadmin()))
    assert set_["platform_fee_bps"] == 750
    assert [(h["old_bps"], h["new_bps"], h["note"]) for h in set_["history"]] == [(None, 750, "launch partner")]
    assert (await _agreed(client, s))["platform_fee_bps"] == 750
    # Saving the same rate again adds no history; clearing returns to the default
    await ok(await client.put(url, json={"platform_fee_bps": 750}, headers=superadmin()))
    cleared = await ok(await client.put(url, json={"platform_fee_bps": None}, headers=superadmin()))
    assert cleared["platform_fee_bps"] is None
    assert [(h["old_bps"], h["new_bps"]) for h in cleared["history"]] == [(750, None), (None, 750)]
    assert (await _agreed(client, s))["platform_fee_bps"] is None

    listing = await ok(await client.get("/v1/admin/platform-fees", params={"q": s["facility"]["name"][:6]}, headers=superadmin()))
    assert fid in [row["facility_id"] for row in listing["data"]]


async def test_business_sees_its_rate_read_only(client: AsyncClient, services) -> None:
    s = await practice(client)
    fid = s["facility"]["id"]
    await ok(await client.put(f"/v1/admin/facilities/{fid}/platform-fee", json={"platform_fee_bps": 1200}, headers=superadmin()))
    mine = await ok(await client.get(f"/v1/facilities/{fid}", headers=user(s["admin"])))
    assert mine["platform_fee_bps"] == 1200
    public = await ok(await client.get(f"/v1/facilities/{fid}"))
    assert public["platform_fee_bps"] is None
