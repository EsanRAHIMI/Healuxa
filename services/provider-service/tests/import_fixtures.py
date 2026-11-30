"""Clearly fake catalogue files for import tests. Every name is an `Example …` placeholder."""

from __future__ import annotations

import csv
import io
import zipfile
from datetime import UTC, datetime, timedelta
from typing import Any

from openpyxl import Workbook

from provider_service.api.deps import principal_headers
from provider_service.domain.catalog_import.spec import SHEET_BY_NAME

IMPORT_PERMS = "catalog:import"


def importer(user_id: str = "01JIMPORTSTAFF000000000001") -> dict[str, str]:
    return principal_headers(user_id, permissions=IMPORT_PERMS)


def example_catalog(
    *, facilities: int = 3, practitioners: int = 5, services: int = 10, verified: bool = True
) -> dict[str, list[dict[str, Any]]]:
    flag = "yes" if verified else "no"
    valid_until = (datetime.now(UTC).date() + timedelta(days=365)).isoformat()
    sheets: dict[str, list[dict[str, Any]]] = {
        "facilities": [],
        "branches": [],
        "opening_hours": [],
        "practitioners": [],
        "services": [],
        "offerings": [],
        "availability": [],
    }
    for f in range(1, facilities + 1):
        sheets["facilities"].append(
            {
                "external_ref": f"EX-FAC-{f}",
                "name": f"Example Clinic {f}",
                "type": "clinic",
                "license_authority": "DHA",
                "license_number": f"EXAMPLE-F-{f:04d}",
                "description_en": f"Example clinic number {f}.",
                "description_ar": f"عيادة تجريبية {f}",
                "phone": "+971 4 000 0000",
                "content_license": "yes",
                "verified": flag,
                "verification_ref": f"EXAMPLE-CHECK-F{f}" if verified else None,
            }
        )
        sheets["branches"].append(
            {
                "external_ref": f"EX-BR-{f}",
                "facility_ref": f"EX-FAC-{f}",
                "name": f"Example Branch {f}",
                "address_line": f"{f} Example Street",
                "city": "Dubai",
                "emirate": "Dubai",
                "latitude": 25.2,
                "longitude": 55.27,
            }
        )
        for day in ("mon", "tue", "wed", "thu", "fri", "sat", "sun"):
            sheets["opening_hours"].append({"branch_ref": f"EX-BR-{f}", "weekday": day, "open": "08:00", "close": "20:00"})
    for p in range(1, practitioners + 1):
        sheets["practitioners"].append(
            {
                "external_ref": f"EX-PR-{p}",
                "display_name": f"Dr. Example {p}",
                "type": "doctor",
                "title": "Example Consultant",
                "specialties": "dermatology; aesthetics",
                "languages": "en; ar",
                "bio_en": f"Example practitioner {p}.",
                "license_authority": "DHA",
                "license_number": f"EXAMPLE-P-{p:04d}",
                "license_valid_until": valid_until,
                "content_license": "yes",
                "verified": flag,
                "verification_ref": f"EXAMPLE-CHECK-P{p}" if verified else None,
            }
        )
        branch = f"EX-BR-{(p - 1) % facilities + 1}"
        for day in ("mon", "tue", "wed", "thu", "fri"):
            sheets["availability"].append({"practitioner_ref": f"EX-PR-{p}", "branch_ref": branch, "weekday": day, "start": "09:00", "end": "17:00"})
    for s in range(1, services + 1):
        p = (s - 1) % practitioners + 1
        sheets["services"].append(
            {
                "external_ref": f"EX-SV-{s}",
                "name": f"Example Service {s}",
                "category": "consultation" if s % 2 else "aesthetics",
                "description_en": f"Example service {s}.",
                "duration_minutes": 30,
            }
        )
        sheets["offerings"].append(
            {
                "external_ref": f"EX-OF-{s}",
                "service_ref": f"EX-SV-{s}",
                "practitioner_ref": f"EX-PR-{p}",
                "branch_ref": f"EX-BR-{(p - 1) % facilities + 1}",
                "price_type": "fixed",
                "professional_fee_minor": 50000 + s * 100,
                "facility_fee_minor": 10000,
                "buffer_minutes": 10,
            }
        )
    return sheets


def to_xlsx(sheets: dict[str, list[dict[str, Any]]]) -> bytes:
    book = Workbook()
    book.remove(book.active)
    for name, rows in sheets.items():
        page = book.create_sheet(name)
        headers = SHEET_BY_NAME[name].headers if name in SHEET_BY_NAME else sorted({k for r in rows for k in r})
        page.append(headers)
        for row in rows:
            page.append([row.get(h) for h in headers])
    buffer = io.BytesIO()
    book.save(buffer)
    return buffer.getvalue()


def to_csv(name: str, rows: list[dict[str, Any]]) -> bytes:
    headers = SHEET_BY_NAME[name].headers
    buffer = io.StringIO(newline="")
    writer = csv.writer(buffer)
    writer.writerow(headers)
    for row in rows:
        writer.writerow(["" if row.get(h) is None else row.get(h) for h in headers])
    return buffer.getvalue().encode("utf-8")


def to_zip(sheets: dict[str, list[dict[str, Any]]]) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for name, rows in sheets.items():
            archive.writestr(f"{name}.csv", to_csv(name, rows))
    return buffer.getvalue()


async def upload(client, content: bytes, filename: str = "catalogue.xlsx", headers: dict[str, str] | None = None):
    return await client.post(
        "/v1/admin/catalog-imports",
        params={"filename": filename},
        content=content,
        headers={**(headers or importer()), "Content-Type": "application/octet-stream"},
    )
