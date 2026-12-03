"""GET /v1/payments/summary — platform totals for the admin dashboard."""

from __future__ import annotations

from httpx import AsyncClient

from helpers import customer, new_id, ok, paid_appointment, staff


async def test_summary_totals_and_daily(client: AsyncClient, gateway, catalog) -> None:
    first = await paid_appointment(client, gateway, catalog, new_id())
    await paid_appointment(client, gateway, catalog, new_id())
    summary = await ok(await client.get("/v1/payments/summary", params={"days": 7}, headers=staff()))
    assert summary["days"] == 7
    [total] = summary["totals"]
    captured = first["payment"]["amount_captured_minor"]
    assert total["payments"] == 2
    assert total["captured_minor"] == captured * 2
    assert total["net_minor"] == total["captured_minor"] - total["refunded_minor"]
    assert sum(summary["by_status"].values()) == 2
    assert sum(d["captured_minor"] for d in summary["daily_captured"]) == captured * 2


async def test_summary_needs_staff(client: AsyncClient) -> None:
    assert (await client.get("/v1/payments/summary", headers=customer(new_id()))).status_code == 403
    finance_only = staff(permissions="payments:read,finance:reconcile")
    assert (await client.get("/v1/payments/summary", headers=finance_only)).status_code == 200
