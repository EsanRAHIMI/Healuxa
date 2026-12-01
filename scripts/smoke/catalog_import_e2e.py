"""End-to-end catalogue import smoke across real identity, provider and appointment services.

Builds a clearly fake workbook (3 facilities, 5 practitioners, 10 services; every name is
`Example …`), then as a staff account with `catalog:import`: downloads the template, uploads the
workbook (dry run), commits it, and checks that the public /v1/providers, /v1/facilities and
/v1/services list it. A customer then books an imported service (hold → request). Finally the same
file is imported again and must change nothing.

Usage: python scripts/smoke/catalog_import_e2e.py  (env: IDENTITY, PROVIDER, APPOINTMENT base URLs,
IDENTITY_DB = libpq URL of the identity database for the one admin-role grant).
Run it only against a local or disposable stack: it writes catalogue data.
"""

from __future__ import annotations

import base64
import io
import json
import os
import subprocess
import sys
import uuid
from datetime import UTC, datetime, timedelta

import httpx
from openpyxl import Workbook

ID = os.environ.get("IDENTITY", "http://127.0.0.1:8601")
PR = os.environ.get("PROVIDER", "http://127.0.0.1:8605")
AP = os.environ.get("APPOINTMENT", "http://127.0.0.1:8607")
IDENTITY_DB = os.environ.get("IDENTITY_DB", "postgresql://healuxa:dev@127.0.0.1:5432/import_e2e_identity")
PSQL = os.environ.get("PSQL", "/opt/homebrew/opt/postgresql@16/bin/psql")
ADMIN_ROLE = "01JROLE00000000000000002"
RUN = uuid.uuid4().hex[:6].upper()  # keeps refs and licence numbers unique per run
PASSWORD = f"Smk-{uuid.uuid4().hex}-Aa1"  # throwaway accounts on a local stack; random per run


def check(response: httpx.Response, status: int = 200) -> dict:
    if response.status_code != status:
        sys.exit(f"FAIL {response.request.method} {response.request.url} → {response.status_code}: {response.text[:2000]}")
    return response.json() if response.content and "json" in response.headers.get("content-type", "") else {}


def register(client: httpx.Client, label: str) -> tuple[dict, str, str]:
    identifier = f"{label}-{uuid.uuid4().hex[:8]}@example.com"
    tokens = check(client.post(f"{ID}/v1/auth/register", json={"identifier": identifier, "password": PASSWORD, "locale": "en"}), 201)
    payload = tokens["access_token"].split(".")[1]
    sub = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))["sub"]
    return {"Authorization": f"Bearer {tokens['access_token']}"}, sub, identifier


def login(client: httpx.Client, identifier: str) -> dict:
    tokens = check(client.post(f"{ID}/v1/auth/login", json={"identifier": identifier, "password": PASSWORD}))
    return {"Authorization": f"Bearer {tokens['access_token']}"}


def workbook() -> bytes:
    until = (datetime.now(UTC).date() + timedelta(days=365)).isoformat()
    sheets: dict[str, tuple[list[str], list[list]]] = {
        "facilities": (["external_ref", "name", "type", "license_authority", "license_number", "description_en", "description_ar", "content_license", "verified", "verification_ref"], []),
        "branches": (["external_ref", "facility_ref", "name", "address_line", "city", "emirate", "latitude", "longitude"], []),
        "opening_hours": (["branch_ref", "weekday", "open", "close"], []),
        "practitioners": (["external_ref", "display_name", "type", "specialties", "languages", "license_authority", "license_number", "license_valid_until", "content_license", "verified", "verification_ref"], []),
        "services": (["external_ref", "name", "category", "description_en", "duration_minutes"], []),
        "offerings": (["external_ref", "service_ref", "practitioner_ref", "branch_ref", "price_type", "professional_fee_minor", "facility_fee_minor", "buffer_minutes"], []),
        "availability": (["practitioner_ref", "branch_ref", "weekday", "start", "end"], []),
    }
    for f in range(1, 4):
        sheets["facilities"][1].append([f"SMK-{RUN}-FAC-{f}", f"Example Smoke Clinic {RUN}-{f}", "clinic", "DHA", f"EXAMPLE-{RUN}-F{f}", f"Example clinic {f}.", f"عيادة تجريبية {f}", "yes", "yes", f"EXAMPLE-CHECK-{RUN}-F{f}"])
        sheets["branches"][1].append([f"SMK-{RUN}-BR-{f}", f"SMK-{RUN}-FAC-{f}", f"Example Branch {f}", f"{f} Example Street", "Dubai", "Dubai", 25.2, 55.27])
        for day in ("mon", "tue", "wed", "thu", "fri", "sat", "sun"):
            sheets["opening_hours"][1].append([f"SMK-{RUN}-BR-{f}", day, "08:00", "20:00"])
    for p in range(1, 6):
        branch = f"SMK-{RUN}-BR-{(p - 1) % 3 + 1}"
        sheets["practitioners"][1].append([f"SMK-{RUN}-PR-{p}", f"Dr. Example Smoke {RUN}-{p}", "doctor", "dermatology", "en; ar", "DHA", f"EXAMPLE-{RUN}-P{p}", until, "yes", "yes", f"EXAMPLE-CHECK-{RUN}-P{p}"])
        for day in ("mon", "tue", "wed", "thu", "fri", "sat", "sun"):
            sheets["availability"][1].append([f"SMK-{RUN}-PR-{p}", branch, day, "09:00", "17:00"])
    for s in range(1, 11):
        p = (s - 1) % 5 + 1
        sheets["services"][1].append([f"SMK-{RUN}-SV-{s}", f"Example Smoke Service {RUN}-{s}", "consultation", f"Example service {s}.", 30])
        sheets["offerings"][1].append([f"SMK-{RUN}-OF-{s}", f"SMK-{RUN}-SV-{s}", f"SMK-{RUN}-PR-{p}", f"SMK-{RUN}-BR-{(p - 1) % 3 + 1}", "fixed", 50000 + s * 100, 10000, 10])
    book = Workbook()
    book.remove(book.active)
    for name, (headers, rows) in sheets.items():
        page = book.create_sheet(name)
        page.append(headers)
        for row in rows:
            page.append(row)
    buffer = io.BytesIO()
    book.save(buffer)
    return buffer.getvalue()


def all_pages(client: httpx.Client, url: str) -> list[dict]:
    out, cursor = [], None
    while True:
        page = check(client.get(url, params={"limit": 100, **({"cursor": cursor} if cursor else {})}))
        out += page["data"]
        if not page["page"]["has_more"]:
            return out
        cursor = page["page"]["next_cursor"]


def main() -> None:
    c = httpx.Client(timeout=60)
    _, _, staff_email = register(c, "importer")
    subprocess.run(
        [PSQL, IDENTITY_DB, "-qtAc", f"INSERT INTO user_roles (user_id, role_id) SELECT id, '{ADMIN_ROLE}' FROM users WHERE identifier = '{staff_email}'"],
        check=True,
    )
    staff = login(c, staff_email)
    customer, _, _ = register(c, "customer")

    template = c.get(f"{PR}/v1/admin/catalog-imports/template", headers=staff)
    assert template.status_code == 200 and template.content[:2] == b"PK", template.text[:300]
    denied = c.get(f"{PR}/v1/admin/catalog-imports", headers=customer)
    assert denied.status_code == 403, denied.status_code
    print("template downloaded; a customer token is refused (403)")

    content = workbook()
    job = check(c.post(f"{PR}/v1/admin/catalog-imports", params={"filename": "example-smoke.xlsx"}, content=content, headers={**staff, "Content-Type": "application/octet-stream"}), 201)
    errors = [i for i in job["issues"] if i["severity"] == "error"]
    assert job["status"] == "validated", errors[:10]
    print(f"dry run: {job['row_count']} rows, " + ", ".join(f"{k} +{v['created']}" for k, v in job["sheets"].items()))
    assert not [p for p in all_pages(c, f"{PR}/v1/providers") if p["display_name"].startswith(f"Dr. Example Smoke {RUN}-")], "dry run wrote data"

    committed = check(c.post(f"{PR}/v1/admin/catalog-imports/{job['id']}/commit", headers=staff))
    assert committed["status"] == "committed"
    print(f"committed at {committed['committed_at']}")

    providers = [p for p in all_pages(c, f"{PR}/v1/providers") if p["display_name"].startswith(f"Dr. Example Smoke {RUN}-")]
    facilities = [f for f in all_pages(c, f"{PR}/v1/facilities") if f["name"].startswith(f"Example Smoke Clinic {RUN}-")]
    services = [s for s in all_pages(c, f"{PR}/v1/services") if s["name"].startswith(f"Example Smoke Service {RUN}-")]
    assert (len(facilities), len(providers), len(services)) == (3, 5, 10), (len(facilities), len(providers), len(services))
    print("public listings: 3 facilities, 5 providers, 10 services")

    service = services[0]
    start = datetime.now(UTC) + timedelta(days=1)
    slots = check(c.get(f"{AP}/v1/services/{service['id']}/slots", params={"from": start.date().isoformat(), "to": (start + timedelta(days=2)).date().isoformat()}))
    assert slots["slots"], "no slots derived for an imported service"
    slot = slots["slots"][0]["scheduled_at"]
    hold = check(c.post(f"{AP}/v1/appointments", json={"service_id": service["id"], "scheduled_at": slot}, headers={**customer, "Idempotency-Key": uuid.uuid4().hex}), 201)
    requested = check(c.post(f"{AP}/v1/appointments/{hold['id']}/status", json={"transition": "submit"}, headers=customer))
    print(f"booking: {len(slots['slots'])} slots; {hold['status']} → {requested['status']} for {service['name']} at {slots['slots'][0]['local_start']}")

    again = check(c.post(f"{PR}/v1/admin/catalog-imports", params={"filename": "example-smoke.xlsx"}, content=content, headers={**staff, "Content-Type": "application/octet-stream"}), 201)
    changed = {k: v["created"] + v["updated"] for k, v in again["sheets"].items() if v["created"] + v["updated"]}
    assert again["status"] == "validated" and not changed, changed
    check(c.post(f"{PR}/v1/admin/catalog-imports/{again['id']}/commit", headers=staff))
    assert len([p for p in all_pages(c, f"{PR}/v1/providers") if p["display_name"].startswith(f"Dr. Example Smoke {RUN}-")]) == 5
    history = check(c.get(f"{PR}/v1/admin/catalog-imports", headers=staff))
    print(f"re-import: nothing changed; history shows {len(history['data'])} jobs")
    print("PASS catalogue import end to end")


if __name__ == "__main__":
    main()
