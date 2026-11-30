"""Catalogue import jobs: permission, dry run, commit, idempotent re-import, rollback, trust rules."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select

from helpers import FACILITY_BODY, create_provider, new_user, ok, outbox_events, staff, user
from import_fixtures import example_catalog, importer, to_csv, to_xlsx, to_zip, upload
from provider_service.api.deps import principal_headers
from provider_service.domain.catalog_import import importer as importer_module
from provider_service.infra.db import SessionLocal
from provider_service.infra.models import (
    Affiliation,
    AvailabilityRule,
    Branch,
    CatalogAuditEntry,
    Credential,
    Facility,
    OperatingHoursWindow,
    Provider,
    ServiceOffering,
)

COUNTED = (Facility, Branch, Provider, Credential, Affiliation, ServiceOffering, AvailabilityRule, OperatingHoursWindow)


async def _counts() -> dict[str, int]:
    async with SessionLocal() as db:
        return {m.__tablename__: await db.scalar(select(func.count()).select_from(m)) for m in COUNTED}


async def _dry_run(client: AsyncClient, sheets, **kwargs) -> dict:
    return await ok(await upload(client, to_xlsx(sheets), **kwargs), 201)


async def _commit(client: AsyncClient, job_id: str, status: int = 200) -> dict:
    return await ok(await client.post(f"/v1/admin/catalog-imports/{job_id}/commit", headers=importer()), status)


def _issues(job: dict, sheet: str | None = None, severity: str = "error") -> list[dict]:
    return [i for i in job["issues"] if i["severity"] == severity and (sheet is None or i["sheet"] == sheet)]


# ── Permission ───────────────────────────────────────────────────────────────────────────────


@pytest.mark.parametrize("perms", ["providers:onboard,facilities:onboard", "providers:verify,facilities:verify"])
async def test_import_endpoints_require_catalog_import(client: AsyncClient, perms: str) -> None:
    headers = principal_headers(new_user(), permissions=perms)
    assert (await upload(client, to_xlsx(example_catalog()), headers=headers)).status_code == 403
    assert (await client.get("/v1/admin/catalog-imports", headers=headers)).status_code == 403
    assert (await client.get("/v1/admin/catalog-imports/template", headers=headers)).status_code == 403
    assert (await client.post("/v1/admin/catalog-imports/01JXXXXXXXXXXXXXXXXXXXXXXX/commit", headers=headers)).status_code == 403
    assert (await client.get("/v1/admin/catalog-imports")).status_code == 401


async def test_templates_download(client: AsyncClient) -> None:
    xlsx = await client.get("/v1/admin/catalog-imports/template", headers=importer())
    assert xlsx.status_code == 200 and xlsx.content[:2] == b"PK"
    assert "attachment" in xlsx.headers["content-disposition"]
    archive = await client.get("/v1/admin/catalog-imports/template", params={"format": "csv"}, headers=importer())
    assert archive.headers["content-type"] == "application/zip"
    one = await client.get("/v1/admin/catalog-imports/template", params={"format": "csv", "sheet": "offerings"}, headers=importer())
    assert one.text.lstrip("﻿").startswith("external_ref,service_ref,practitioner_ref,branch_ref,price_type")
    assert (await client.get("/v1/admin/catalog-imports/template", params={"format": "csv", "sheet": "x"}, headers=importer())).status_code == 404


# ── Dry run and commit ───────────────────────────────────────────────────────────────────────


async def test_dry_run_writes_nothing_then_commit_publishes_the_catalogue(client: AsyncClient) -> None:
    before = await _counts()
    job = await _dry_run(client, example_catalog())
    assert job["status"] == "validated", _issues(job)
    assert job["error_count"] == 0 and job["row_count"] == 3 + 3 + 21 + 5 + 10 + 10 + 25
    assert job["sheets"]["facilities"] == {"rows": 3, "created": 3, "updated": 0, "unchanged": 0, "errors": 0}
    assert job["sheets"]["practitioners"]["created"] == 5
    assert job["sheets"]["offerings"]["created"] == 10
    assert await _counts() == before  # the dry run was rolled back
    assert await outbox_events("catalog.facility_status_changed") == []

    committed = await _commit(client, job["id"])
    assert committed["status"] == "committed" and committed["committed_at"]
    counts = await _counts()
    assert counts["facilities"] == 3 and counts["providers"] == 5 and counts["service_offerings"] == 10
    assert counts["affiliations"] == 5 and counts["availability_rules"] == 25 and counts["operating_hours"] == 21

    providers = await ok(await client.get("/v1/providers", params={"limit": 50}))
    assert sorted(p["display_name"] for p in providers["data"]) == [f"Dr. Example {i}" for i in range(1, 6)]
    assert all(p["user_id"] is None for p in providers["data"])
    facilities = await ok(await client.get("/v1/facilities", params={"limit": 50}))
    assert len(facilities["data"]) == 3
    services = await ok(await client.get("/v1/services", params={"limit": 50}))
    assert len(services["data"]) == 10
    sample = next(s for s in services["data"] if s["name"] == "Example Service 1")
    assert sample["price"] == {"amount_minor": 50100 + 10000, "currency": "AED"}

    # Normal catalogue events, staged in the same transaction.
    assert len(await outbox_events("catalog.facility_status_changed")) == 3
    provider_events = await outbox_events("catalog.provider_status_changed")
    assert len(provider_events) == 5
    assert all("owner_user_id" not in e["payload"] and e["payload"]["reason"] == "catalog_import" for e in provider_events)
    assert {e["payload"]["status"] for e in await outbox_events("catalog.affiliation_changed")} == {"active"}
    assert len(await outbox_events("catalog.availability_changed")) == 5

    # Audit trail: one entry per created record, verification references recorded.
    async with SessionLocal() as db:
        entries = (await db.scalars(select(CatalogAuditEntry).where(CatalogAuditEntry.job_id == job["id"]))).all()
        verified = [e for e in entries if e.entity_type == "facility"]
        assert {e.detail["verified"] for e in verified} == {"EXAMPLE-CHECK-F1", "EXAMPLE-CHECK-F2", "EXAMPLE-CHECK-F3"}
        credential = await db.scalar(select(Credential).where(Credential.number == "EXAMPLE-P-0001"))
        assert credential.status == "verified" and credential.review_note.endswith("EXAMPLE-CHECK-P1")

    history = await ok(await client.get("/v1/admin/catalog-imports", headers=importer()))
    assert [j["id"] for j in history["data"]] == [job["id"]]
    assert "issues" not in history["data"][0]


async def test_reimport_is_idempotent_and_updates_by_external_ref(client: AsyncClient) -> None:
    sheets = example_catalog()
    await _commit(client, (await _dry_run(client, sheets))["id"])
    counts = await _counts()
    events = len(await outbox_events("catalog.facility_status_changed"))

    again = await _dry_run(client, sheets)
    assert again["status"] == "validated"
    for name, outcome in again["sheets"].items():
        if name != "services":
            assert outcome["created"] == outcome["updated"] == 0, name
    await _commit(client, again["id"])
    assert await _counts() == counts
    assert len(await outbox_events("catalog.facility_status_changed")) == events

    sheets["offerings"][0]["professional_fee_minor"] = 77700
    sheets["facilities"][1]["name"] = "Example Clinic Two"
    changed = await _dry_run(client, sheets)
    assert changed["sheets"]["offerings"]["updated"] == 1 and changed["sheets"]["facilities"]["updated"] == 1
    await _commit(client, changed["id"])
    assert await _counts() == counts
    async with SessionLocal() as db:
        offering = await db.scalar(select(ServiceOffering).where(ServiceOffering.external_ref == "EX-OF-1"))
        assert offering.professional_fee_minor == 77700


async def test_partial_file_references_earlier_import(client: AsyncClient) -> None:
    await _commit(client, (await _dry_run(client, example_catalog()))["id"])
    later = {
        "services": [{"external_ref": "EX-SV-NEW", "name": "Example Follow-up", "category": "consultation", "duration_minutes": 15}],
        "offerings": [
            {"external_ref": "EX-OF-NEW", "service_ref": "EX-SV-NEW", "practitioner_ref": "EX-PR-1", "branch_ref": "EX-BR-1", "price_type": "on_request"}
        ],
    }
    job = await _dry_run(client, later)
    assert job["status"] == "validated", _issues(job)
    await _commit(client, job["id"])
    listing = await ok(await client.get("/v1/services", params={"limit": 50}))
    assert any(s["name"] == "Example Follow-up" and s["price"] is None for s in listing["data"])


async def test_csv_and_zip_uploads(client: AsyncClient) -> None:
    sheets = example_catalog()
    job = await ok(await upload(client, to_zip(sheets), filename="catalogue.zip"), 201)
    assert job["status"] == "validated" and job["file_format"] == "zip"
    single = await ok(await upload(client, to_csv("facilities", sheets["facilities"]), filename="facilities.csv"), 201)
    assert single["status"] == "validated" and single["sheets"]["facilities"]["created"] == 3


# ── Errors and rollback ──────────────────────────────────────────────────────────────────────


async def test_row_errors_are_reported_with_row_and_column_and_block_commit(client: AsyncClient) -> None:
    sheets = example_catalog()
    sheets["facilities"][1]["type"] = "spa"  # row 3
    sheets["branches"][2]["facility_ref"] = "EX-FAC-404"  # row 4
    sheets["offerings"][3]["professional_fee_minor"] = None  # row 5 (practitioner 4 at branch 1: both fine)
    sheets["practitioners"][0]["verification_ref"] = None  # row 2
    sheets["services"].append(dict(sheets["services"][0]))  # duplicate external_ref, row 12
    job = await _dry_run(client, sheets)
    assert job["status"] == "invalid"
    found = {(i["sheet"], i["row"], i["column"]) for i in _issues(job)}
    assert ("facilities", 3, "type") in found
    assert ("branches", 4, "facility_ref") in found
    assert ("offerings", 5, "professional_fee_minor") in found
    assert ("practitioners", 2, "verification_ref") in found
    assert ("services", 12, "external_ref") in found
    # Rows that depend on a broken row say so instead of failing silently.
    assert any(i["sheet"] == "branches" and "has errors" in i["message"] for i in _issues(job))
    before = await _counts()
    response = await client.post(f"/v1/admin/catalog-imports/{job['id']}/commit", headers=importer())
    assert response.status_code == 409
    assert await _counts() == before


async def test_mid_file_failure_at_commit_rolls_back_everything(client: AsyncClient) -> None:
    sheets = example_catalog()
    job = await _dry_run(client, sheets)
    assert job["status"] == "validated"
    # Before the commit, someone registers the third facility's licence through the portal.
    await ok(
        await client.post(
            "/v1/facilities", json={**FACILITY_BODY, "license_authority": "DHA", "license_number": "EXAMPLE-F-0003"}, headers=user(new_user())
        ),
        201,
    )
    before = await _counts()
    response = await client.post(f"/v1/admin/catalog-imports/{job['id']}/commit", headers=importer())
    assert response.status_code == 422
    assert await _counts() == before  # facilities 1 and 2 (processed earlier) were not kept
    failed = await ok(await client.get(f"/v1/admin/catalog-imports/{job['id']}", headers=importer()))
    assert failed["status"] == "failed"
    assert ("facilities", 4, "license_number") in {(i["sheet"], i["row"], i["column"]) for i in _issues(failed)}
    assert (await client.post(f"/v1/admin/catalog-imports/{job['id']}/commit", headers=importer())).status_code == 409


async def test_unexpected_error_mid_import_writes_nothing(client: AsyncClient, monkeypatch: pytest.MonkeyPatch) -> None:
    job = await _dry_run(client, example_catalog())

    async def boom(self) -> None:
        raise RuntimeError("simulated crash after facilities and branches")

    monkeypatch.setattr(importer_module.CatalogImporter, "_practitioners", boom)
    before = await _counts()
    response = await client.post(f"/v1/admin/catalog-imports/{job['id']}/commit", headers=importer())
    assert response.status_code == 503
    assert await _counts() == before
    # Not the file's fault: the job stays committable and a retry applies it.
    monkeypatch.undo()
    assert (await _commit(client, job["id"]))["status"] == "committed"


async def test_commit_is_single_use(client: AsyncClient) -> None:
    job = await _dry_run(client, example_catalog(facilities=1, practitioners=1, services=1))
    await _commit(client, job["id"])
    assert (await client.post(f"/v1/admin/catalog-imports/{job['id']}/commit", headers=importer())).status_code == 409
    assert (await client.post("/v1/admin/catalog-imports/01JNOPE0000000000000000000/commit", headers=importer())).status_code == 404


async def test_stale_dry_run_cannot_be_committed(client: AsyncClient) -> None:
    from provider_service.infra.models import CatalogImportJob

    job = await _dry_run(client, example_catalog(facilities=1, practitioners=1, services=1))
    async with SessionLocal() as db:
        row = await db.get(CatalogImportJob, job["id"])
        row.created_at = datetime.now(UTC) - timedelta(days=2)
        await db.commit()
    response = await client.post(f"/v1/admin/catalog-imports/{job['id']}/commit", headers=importer())
    assert response.status_code == 409 and "24 hours" in response.json()["detail"]


async def test_upload_limits(client: AsyncClient) -> None:
    big = await upload(client, b"x" * (5 * 1024 * 1024 + 1), filename="big.csv")
    assert big.status_code == 413
    bad = await upload(client, b"not a workbook", filename="catalogue.xlsx")
    assert bad.status_code == 422 and bad.json()["errors"][0]["code"] == "unreadable"
    macro = await upload(client, b"PK", filename="catalogue.xlsm")
    assert macro.status_code == 422


# ── Trust rules ──────────────────────────────────────────────────────────────────────────────


async def test_unverified_import_stays_private_and_pending(client: AsyncClient) -> None:
    job = await _dry_run(client, example_catalog(verified=False))
    assert job["status"] == "validated"
    assert _issues(job, "offerings", severity="warning")  # pending affiliation → not bookable
    await _commit(client, job["id"])
    assert (await ok(await client.get("/v1/providers")))["data"] == []
    assert (await ok(await client.get("/v1/facilities")))["data"] == []
    assert (await ok(await client.get("/v1/services")))["data"] == []
    async with SessionLocal() as db:
        assert set((await db.scalars(select(Provider.verification_status))).all()) == {"unverified"}
        assert set((await db.scalars(select(Facility.verification_status))).all()) == {"unverified"}
        assert set((await db.scalars(select(Credential.status))).all()) == {"submitted"}
        assert set((await db.scalars(select(Affiliation.status))).all()) == {"pending"}
    # Staff can still review the submitted licence in the normal credential queue.
    queue = await ok(await client.get("/v1/admin/credentials", headers=staff()))
    assert len(queue["data"]) == 5

    # Verifying later by re-import activates everything and the pending links.
    verified = await _dry_run(client, example_catalog(verified=True))
    await _commit(client, verified["id"])
    assert len((await ok(await client.get("/v1/services", params={"limit": 50})))["data"]) == 10


async def test_import_never_revokes_verification(client: AsyncClient) -> None:
    await _commit(client, (await _dry_run(client, example_catalog()))["id"])
    job = await _dry_run(client, example_catalog(verified=False))
    await _commit(client, job["id"])
    assert len((await ok(await client.get("/v1/providers")))["data"]) == 5


async def test_expired_licence_cannot_be_imported_as_verified(client: AsyncClient) -> None:
    sheets = example_catalog(facilities=1, practitioners=1, services=1)
    sheets["practitioners"][0]["license_valid_until"] = "2020-01-01"
    job = await _dry_run(client, sheets)
    assert ("practitioners", 2, "license_valid_until") in {(i["sheet"], i["row"], i["column"]) for i in _issues(job)}


async def test_claimed_profile_is_not_overwritten(client: AsyncClient) -> None:
    await _commit(client, (await _dry_run(client, example_catalog(facilities=1, practitioners=1, services=1)))["id"])
    owner = new_user()
    async with SessionLocal() as db:
        provider = await db.scalar(select(Provider).where(Provider.external_ref == "EX-PR-1"))
        provider.user_id = owner
        await db.commit()
    sheets = example_catalog(facilities=1, practitioners=1, services=1)
    sheets["practitioners"][0]["display_name"] = "Dr. Example Renamed"
    job = await _dry_run(client, sheets)
    assert any(i["sheet"] == "practitioners" and "claimed" in i["message"] for i in _issues(job))


async def test_existing_portal_facility_licence_is_not_duplicated(client: AsyncClient) -> None:
    await ok(
        await client.post(
            "/v1/facilities", json={**FACILITY_BODY, "license_authority": "DHA", "license_number": "EXAMPLE-F-0001"}, headers=user(new_user())
        ),
        201,
    )
    job = await _dry_run(client, example_catalog(facilities=1, practitioners=1, services=1))
    assert ("facilities", 2, "license_number") in {(i["sheet"], i["row"], i["column"]) for i in _issues(job)}


async def test_availability_must_fit_hours_and_not_overlap_across_branches(client: AsyncClient) -> None:
    sheets = example_catalog(facilities=2, practitioners=1, services=1)
    sheets["availability"].append({"practitioner_ref": "EX-PR-1", "branch_ref": "EX-BR-2", "weekday": "mon", "start": "16:00", "end": "18:00"})
    sheets["availability"].append({"practitioner_ref": "EX-PR-1", "branch_ref": "EX-BR-2", "weekday": "tue", "start": "06:00", "end": "07:00"})
    job = await _dry_run(client, sheets)
    messages = {(i["row"], i["message"].split(" for")[0].split(" (")[0]) for i in _issues(job, "availability")}
    assert (7, "overlaps row 2") in messages
    assert (8, "must fall within the branch's opening hours") in messages


async def test_provider_portal_still_works_after_nullable_owner(client: AsyncClient) -> None:
    owner = new_user()
    provider = await create_provider(client, owner)
    mine = await ok(await client.get("/v1/providers/me", headers=user(owner)))
    assert mine["id"] == provider["id"]
    events = await outbox_events("catalog.provider_status_changed")
    assert events[-1]["payload"]["owner_user_id"] == owner


async def test_imported_offering_has_a_scheduling_context_without_owner(client: AsyncClient) -> None:
    """appointment-service books imported offerings: the context must allow an unclaimed provider."""
    await _commit(client, (await _dry_run(client, example_catalog(facilities=1, practitioners=1, services=1)))["id"])
    async with SessionLocal() as db:
        offering_id = await db.scalar(select(ServiceOffering.id).where(ServiceOffering.external_ref == "EX-OF-1"))
    window = {"tenant_id": "healuxa-dubai", "from": datetime.now(UTC).isoformat(), "to": (datetime.now(UTC) + timedelta(days=7)).isoformat()}
    body = await ok(
        await client.get(f"/v1/internal/scheduling/services/{offering_id}", params=window, headers=principal_headers("appointment-service", permissions="service"))
    )
    assert body["bookable"] is True
    assert body["provider"]["user_id"] is None
    assert len(body["availability_rules"]) == 5 and len(body["operating_hours"]) == 7


# ── Review follow-ups ────────────────────────────────────────────────────────────────────────


async def test_blank_licence_dates_keep_the_recorded_expiry(client: AsyncClient) -> None:
    sheets = example_catalog(facilities=1, practitioners=1, services=1)
    expiry = sheets["practitioners"][0]["license_valid_until"]
    await _commit(client, (await _dry_run(client, sheets))["id"])
    sheets["practitioners"][0]["license_valid_until"] = None
    await _commit(client, (await _dry_run(client, sheets))["id"])
    async with SessionLocal() as db:
        credential = await db.scalar(select(Credential).where(Credential.number == "EXAMPLE-P-0001"))
        assert str(credential.valid_until) == expiry


async def test_verified_licence_dates_change_only_with_verification(client: AsyncClient) -> None:
    sheets = example_catalog(facilities=1, practitioners=1, services=1)
    await _commit(client, (await _dry_run(client, sheets))["id"])
    sheets["practitioners"][0].update(verified="no", verification_ref=None, license_valid_until="2099-12-31")
    job = await _dry_run(client, sheets)
    assert ("practitioners", 2, "license_valid_until") in {(i["sheet"], i["row"], i["column"]) for i in _issues(job)}


async def test_claimed_profile_is_protected_on_every_sheet(client: AsyncClient) -> None:
    await _commit(client, (await _dry_run(client, example_catalog(facilities=1, practitioners=1, services=1)))["id"])
    async with SessionLocal() as db:
        provider = await db.scalar(select(Provider).where(Provider.external_ref == "EX-PR-1"))
        provider.user_id = new_user()
        await db.commit()
    later = {
        "services": [{"external_ref": "EX-SV-X", "name": "Example Extra", "category": "consultation", "duration_minutes": 15}],
        "offerings": [{"external_ref": "EX-OF-X", "service_ref": "EX-SV-X", "practitioner_ref": "EX-PR-1", "branch_ref": "EX-BR-1", "price_type": "on_request"}],
    }
    job = await _dry_run(client, later)
    assert job["status"] == "invalid"
    assert any("claimed" in i["message"] for i in _issues(job, "offerings"))


async def test_import_cannot_override_a_staff_rejection(client: AsyncClient) -> None:
    await _commit(client, (await _dry_run(client, example_catalog(facilities=1, practitioners=1, services=1, verified=False)))["id"])
    async with SessionLocal() as db:
        facility = await db.scalar(select(Facility).where(Facility.external_ref == "EX-FAC-1"))
        facility.verification_status = "rejected"
        await db.commit()
    job = await _dry_run(client, example_catalog(facilities=1, practitioners=1, services=1))
    assert ("facilities", 2, "verified") in {(i["sheet"], i["row"], i["column"]) for i in _issues(job)}
