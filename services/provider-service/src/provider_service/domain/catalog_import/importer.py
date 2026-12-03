"""Applies parsed catalogue rows to the database: the single code path for dry run and commit.

A dry run executes exactly what a commit would (inside a savepoint that is then rolled back), so the
report the operator confirms is the report of the real write. Every row is validated; any error
means nothing is kept. Records are matched on the operator's `external_ref`, so importing the same
file twice changes nothing the second time.

Trust rules mirror the interactive API:
- new records start unverified and pending; `verified = yes` needs a `verification_ref` (and, for a
  practitioner, an unexpired licence) and is written to the audit log; an import never revokes
  verification or a content licence;
- an affiliation is active only when both the practitioner and the facility are verified, otherwise
  it stays pending (warned) and the offering is not bookable;
- availability must sit inside the branch's opening hours and never overlap across branches.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from healuxa_py_common.events.envelope import EventActor
from healuxa_py_common.middleware.auth import Principal
from sqlalchemy import select, text, tuple_
from sqlalchemy.ext.asyncio import AsyncSession
from ulid import ULID

from provider_service.config import settings
from provider_service.domain.catalog_import.spec import SHEETS, coerce_row
from provider_service.domain.providers import LICENSE, provider_status_payload
from provider_service.events.publisher import event_publisher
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

MAX_REPORTED_ISSUES = 2_000


@dataclass
class Report:
    issues: list[dict[str, Any]] = field(default_factory=list)
    error_count: int = 0
    warning_count: int = 0
    summary: dict[str, dict[str, int]] = field(default_factory=dict)
    crashed: bool = False  # stopped on an unexpected error, not on the file's content
    _error_rows: set[tuple[str, int]] = field(default_factory=set)

    def _add(self, severity: str, sheet: str | None, row: int | None, column: str | None, message: str) -> None:
        if len(self.issues) < MAX_REPORTED_ISSUES:
            self.issues.append({"severity": severity, "sheet": sheet, "row": row, "column": column, "message": message})

    def error(self, sheet: str | None, row: int | None, column: str | None, message: str) -> None:
        self.error_count += 1
        self._add("error", sheet, row, column, message)
        if sheet is not None and row is not None and (sheet, row) not in self._error_rows:
            self._error_rows.add((sheet, row))
            if sheet in self.summary:
                self.summary[sheet]["errors"] += 1

    def warning(self, sheet: str | None, row: int | None, column: str | None, message: str) -> None:
        self.warning_count += 1
        self._add("warning", sheet, row, column, message)

    def count(self, sheet: str, outcome: str, n: int = 1) -> None:
        self.summary[sheet][outcome] += n

    def has_error(self, sheet: str, row: int) -> bool:
        return (sheet, row) in self._error_rows

    @property
    def ok(self) -> bool:
        return self.error_count == 0


@dataclass
class Row:
    sheet: str
    number: int
    values: dict[str, Any]


def _today() -> date:
    return datetime.now(UTC).date()


def _now() -> datetime:
    return datetime.now(UTC)


def _localized(existing: dict[str, str] | None, en: str | None, ar: str | None) -> dict[str, str]:
    """The sheet owns en/ar; other languages already on the record (e.g. fa) are kept."""
    out = {k: v for k, v in (existing or {}).items() if k not in ("en", "ar")}
    if en:
        out["en"] = en
    if ar:
        out["ar"] = ar
    return out


def _windows_overlap(windows: list[tuple[int, int, int]]) -> bool:
    by_day: dict[int, list[tuple[int, int]]] = defaultdict(list)
    for weekday, start, end in windows:
        by_day[weekday].append((start, end))
    for spans in by_day.values():
        spans.sort()
        if any(spans[i][1] > spans[i + 1][0] for i in range(len(spans) - 1)):
            return True
    return False


def _dates_overlap(a_from: date, a_until: date | None, b_from: date, b_until: date | None) -> bool:
    return (a_until is None or b_from <= a_until) and (b_until is None or a_from <= b_until)


class CatalogImporter:
    def __init__(
        self, db: AsyncSession, principal: Principal, job_id: str, raw: dict[str, list[dict[str, Any]]], *, lock_rows: bool = False
    ) -> None:
        # At commit the matched rows are locked, so concurrent staff edits cannot be overwritten from stale state.
        self.lock_rows = lock_rows
        self.db = db
        self.principal = principal
        self.tenant = principal.tenant_id
        self.actor = principal.user_id
        self.job_id = job_id
        self.raw = raw
        self.report = Report()
        self.rows: dict[str, list[Row]] = {s.name: [] for s in SHEETS}
        self.failed: dict[str, set[str]] = defaultdict(set)  # sheet → external refs of rows with errors
        # Resolved entities by external_ref (database and this file).
        self.facilities: dict[str, Facility] = {}
        self.facility_by_id: dict[str, Facility] = {}
        self.branches: dict[str, Branch] = {}
        self.providers: dict[str, Provider] = {}
        self.offerings: dict[str, ServiceOffering] = {}
        self.services: dict[str, dict[str, Any]] = {}
        self.credentials: dict[str, list[Credential]] = defaultdict(list)
        self.open_affiliations: dict[tuple[str, str], Affiliation] = {}
        self.ended_pairs: set[tuple[str, str]] = set()
        self.windows: dict[str, list[tuple[int, int, int]]] = defaultdict(list)
        self.rules: dict[str, list[AvailabilityRule]] = defaultdict(list)
        self.licence_owner: dict[tuple[str, str], Facility] = {}
        self.hours_changed: set[str] = set()
        self.signalled: set[tuple[str, str]] = set()  # (provider, branch) pairs already sent availability_changed

    # ── Entry point ─────────────────────────────────────────────────────────────────────────

    async def run(self) -> Report:
        await self.db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:key))"), {"key": f"catalog_import:{self.tenant}"})
        self._coerce()
        await self._preload()
        # The models declare no ORM relationships, so the flush order is ours: each stage is flushed
        # before the stages whose rows reference it.
        for stage in (self._facilities, self._branches, self._hours, self._practitioners, self._affiliations, self._offerings, self._availability):
            if stage == self._affiliations:
                self._services()
            await stage()
            await self.db.flush()
        await self._hours_events()
        await self.db.flush()
        return self.report

    # ── Typing, duplicates ──────────────────────────────────────────────────────────────────

    def _coerce(self) -> None:
        for sheet in SHEETS:
            entries = self.raw.get(sheet.name)
            if entries is None:
                continue
            self.report.summary[sheet.name] = {"rows": len(entries), "created": 0, "updated": 0, "unchanged": 0, "errors": 0}
            seen: dict[tuple, int] = {}
            for entry in entries:
                values, errors = coerce_row(sheet, entry.get("values") or {})
                number = int(entry["row"])
                key = tuple(values.get(k) for k in sheet.key)
                for column, message in errors:
                    self.report.error(sheet.name, number, column, message)
                if not errors and key in seen:
                    self.report.error(
                        sheet.name, number, sheet.key[0], f"duplicates row {seen[key]} ({', '.join(sheet.key)} must be unique)"
                    )
                    continue
                if errors:
                    if "external_ref" in sheet.by_name and values.get("external_ref"):
                        self.failed[sheet.name].add(values["external_ref"])
                    continue
                seen[key] = number
                self.rows[sheet.name].append(Row(sheet.name, number, values))

    def _refs(self, sheet: str, column: str) -> set[str]:
        refs = {r.values[column] for r in self.rows[sheet] if r.values.get(column)}
        return refs | self.failed.get(sheet, set()) if column == "external_ref" else refs

    async def _preload(self) -> None:
        db, tenant = self.db, self.tenant
        facility_refs = self._refs("facilities", "external_ref") | self._refs("branches", "facility_ref")
        branch_refs = (
            self._refs("branches", "external_ref")
            | self._refs("opening_hours", "branch_ref")
            | self._refs("offerings", "branch_ref")
            | self._refs("affiliations", "branch_ref")
            | self._refs("availability", "branch_ref")
        )
        provider_refs = (
            self._refs("practitioners", "external_ref")
            | self._refs("offerings", "practitioner_ref")
            | self._refs("affiliations", "practitioner_ref")
            | self._refs("availability", "practitioner_ref")
        )
        if facility_refs:
            for f in await db.scalars(self._locked(select(Facility).where(Facility.tenant_id == tenant, Facility.external_ref.in_(facility_refs)))):
                self.facilities[f.external_ref] = f
                self.facility_by_id[f.id] = f
        if branch_refs:
            for b in await db.scalars(self._locked(select(Branch).where(Branch.tenant_id == tenant, Branch.external_ref.in_(branch_refs)))):
                self.branches[b.external_ref] = b
            missing = {b.facility_id for b in self.branches.values()} - set(self.facility_by_id)
            if missing:
                for f in await db.scalars(select(Facility).where(Facility.id.in_(missing))):
                    self.facility_by_id[f.id] = f
            branch_ids = [b.id for b in self.branches.values()]
            if branch_ids:
                for w in await db.scalars(select(OperatingHoursWindow).where(OperatingHoursWindow.branch_id.in_(branch_ids))):
                    self.windows[w.branch_id].append((w.weekday, w.start_minute, w.end_minute))
        if provider_refs:
            for p in await db.scalars(self._locked(select(Provider).where(Provider.tenant_id == tenant, Provider.external_ref.in_(provider_refs)))):
                self.providers[p.external_ref] = p
            provider_ids = [p.id for p in self.providers.values()]
            if provider_ids:
                for c in await db.scalars(select(Credential).where(Credential.provider_id.in_(provider_ids))):
                    self.credentials[c.provider_id].append(c)
                for a in await db.scalars(
                    select(Affiliation).where(Affiliation.provider_id.in_(provider_ids), Affiliation.status.in_(("pending", "active")))
                ):
                    self.open_affiliations[(a.provider_id, a.branch_id)] = a
                for r in await db.scalars(select(AvailabilityRule).where(AvailabilityRule.provider_id.in_(provider_ids))):
                    self.rules[r.provider_id].append(r)
        offering_refs = self._refs("offerings", "external_ref")
        if offering_refs:
            for o in await db.scalars(
                self._locked(select(ServiceOffering).where(ServiceOffering.tenant_id == tenant, ServiceOffering.external_ref.in_(offering_refs)))
            ):
                self.offerings[o.external_ref] = o
        licences = {(r.values["license_authority"], r.values["license_number"].strip()) for r in self.rows["facilities"]}
        if licences:
            for f in await db.scalars(
                select(Facility).where(
                    Facility.tenant_id == tenant, tuple_(Facility.license_authority, Facility.license_number).in_(list(licences))
                )
            ):
                self.licence_owner[(f.license_authority, f.license_number)] = f
                self.facility_by_id.setdefault(f.id, f)

    def _locked(self, stmt):
        return stmt.with_for_update() if self.lock_rows else stmt

    # ── Helpers ─────────────────────────────────────────────────────────────────────────────

    def _resolve(self, index: dict[str, Any], kind: str, row: Row, column: str):
        ref = row.values[column]
        if ref in self.failed.get(kind, set()):
            self.report.error(row.sheet, row.number, column, f"'{ref}' refers to a {kind} row that has errors")
            return None
        found = index.get(ref)
        if found is None:
            self.report.error(row.sheet, row.number, column, f"'{ref}' is not in the {kind} sheet and was not imported before")
        elif kind == "practitioners" and found.user_id is not None:
            self.report.error(row.sheet, row.number, column, f"'{ref}' has been claimed by the practitioner; it is managed in the practitioner portal")
            return None
        return found

    def _audit(self, entity_type: str, entity_id: str, ref: str | None, action: str, detail: dict[str, Any] | None = None) -> None:
        self.db.add(
            CatalogAuditEntry(
                id=str(ULID()),
                tenant_id=self.tenant,
                job_id=self.job_id,
                actor_id=self.actor,
                entity_type=entity_type,
                entity_id=entity_id,
                external_ref=ref,
                action=action,
                detail=detail or {},
            )
        )

    @property
    def _event_actor(self) -> EventActor:
        return EventActor(type="user", id=self.actor)

    async def _publish(self, event_type: str, payload: dict[str, Any]) -> None:
        await event_publisher.publish(db=self.db, event_type=event_type, tenant_id=self.tenant, payload=payload, actor=self._event_actor)

    @staticmethod
    def _assign(entity: Any, values: dict[str, Any]) -> dict[str, Any]:
        """Sets changed attributes; returns {field: new value} for the audit log."""
        changed: dict[str, Any] = {}
        for name, value in values.items():
            if getattr(entity, name) != value:
                setattr(entity, name, value)
                changed[name] = value
        return changed

    def _record_license(self, entity: Facility | Provider) -> bool:
        if entity.content_license_accepted_at is not None:
            return False
        entity.content_license_version = settings.content_license_version
        entity.content_license_accepted_at = _now()
        entity.content_license_accepted_by = self.actor
        return True

    def _fail(self, row: Row) -> None:
        ref = row.values.get("external_ref")
        if ref:
            self.failed[row.sheet].add(ref)

    # ── Facilities ──────────────────────────────────────────────────────────────────────────

    async def _facilities(self) -> None:
        claimed_licence: dict[tuple[str, str], str] = {}
        for row in self.rows["facilities"]:
            v = row.values
            ref = v["external_ref"]
            licence = (v["license_authority"], v["license_number"].strip())
            existing = self.facilities.get(ref)
            problems = False
            if v["verified"] and not v["verification_ref"]:
                self.report.error(row.sheet, row.number, "verification_ref", "is required when verified is yes")
                problems = True
            if v["verified"] and existing is not None and existing.verification_status == "rejected":
                self.report.error(row.sheet, row.number, "verified", "staff rejected this facility at review; resolve it in the admin console, not by import")
                problems = True
            owner = self.licence_owner.get(licence)
            if owner is not None and (existing is None or owner.id != existing.id):
                where = f"external_ref '{owner.external_ref}'" if owner.external_ref else f"id {owner.id}"
                self.report.error(row.sheet, row.number, "license_number", f"is already registered to another facility ({where})")
                problems = True
            if licence in claimed_licence:
                self.report.error(row.sheet, row.number, "license_number", f"is also used by facility '{claimed_licence[licence]}' in this file")
                problems = True
            if problems:
                self._fail(row)
                continue
            claimed_licence[licence] = ref

            fields = {
                "name": v["name"],
                "type": v["type"],
                "license_authority": licence[0],
                "license_number": licence[1],
                "description": _localized(existing.description if existing else None, v["description_en"], v["description_ar"]),
                "website": v["website"],
                "phone": v["phone"],
            }
            created = existing is None
            if created:
                facility = Facility(
                    id=str(ULID()),
                    tenant_id=self.tenant,
                    external_ref=ref,
                    status="pending",
                    verification_status="unverified",
                    created_by=self.actor,
                    **fields,
                )
                self.db.add(facility)
                self.facilities[ref] = facility
                self.facility_by_id[facility.id] = facility
                changes: dict[str, Any] = dict(fields)
                before = (None, None)
            else:
                facility = existing
                before = (facility.status, facility.verification_status)
                licence_changed = (facility.license_authority, facility.license_number) != licence
                changes = self._assign(facility, fields)
                if licence_changed and not v["verified"] and facility.verification_status == "verified":
                    # A new licence has not been checked: hide the facility until it is verified again.
                    facility.verification_status = "unverified"
                    facility.review_note = "Licence changed by catalogue import; needs verification."
                    self.report.warning(row.sheet, row.number, "license_number", "licence changed: the facility is unverified until checked again")
            if v["content_license"] and self._record_license(facility):
                changes["content_license"] = settings.content_license_version
            if v["verified"] and facility.verification_status != "verified":
                facility.verification_status = "verified"
                facility.review_note = f"Verified at catalogue import: {v['verification_ref']}"
                if facility.status == "pending":
                    facility.status = "active"
                # Operator-verified catalogue rows take bookings as soon as they are published.
                facility.booking_enabled = True
                changes["verified"] = v["verification_ref"]
            if changes:
                facility.updated_at = _now()
            self._outcome(row, created, changes)
            if created or changes:
                self._audit("facility", facility.id, ref, "created" if created else "updated", _jsonable(changes))
            if created or before != (facility.status, facility.verification_status):
                await self._publish(
                    "catalog.facility_status_changed",
                    {
                        "facility_id": facility.id,
                        "status": facility.status,
                        "verification_status": facility.verification_status,
                        "changed_at": _now().isoformat(),
                    },
                )

    def _outcome(self, row: Row, created: bool, changes: dict[str, Any]) -> None:
        self.report.count(row.sheet, "created" if created else "updated" if changes else "unchanged")

    # ── Branches & opening hours ────────────────────────────────────────────────────────────

    async def _branches(self) -> None:
        for row in self.rows["branches"]:
            v = row.values
            ref = v["external_ref"]
            facility = self._resolve(self.facilities, "facilities", row, "facility_ref")
            if facility is None:
                self._fail(row)
                continue
            existing = self.branches.get(ref)
            country = (v["country"] or "AE").upper()
            problems = False
            if existing is not None and existing.facility_id != facility.id:
                self.report.error(row.sheet, row.number, "facility_ref", "a branch cannot move to another facility; use a new external_ref")
                problems = True
            if len(country) != 2 or not country.isalpha():
                self.report.error(row.sheet, row.number, "country", "must be a 2-letter ISO code such as AE")
                problems = True
            try:
                ZoneInfo(v["timezone"])
            except (ZoneInfoNotFoundError, ValueError):
                self.report.error(row.sheet, row.number, "timezone", "is not a known IANA timezone such as Asia/Dubai")
                problems = True
            if (v["latitude"] is None) != (v["longitude"] is None):
                self.report.error(row.sheet, row.number, "latitude", "latitude and longitude go together")
                problems = True
            if problems:
                self._fail(row)
                continue
            fields = {
                "name": v["name"],
                "address_line": v["address_line"],
                "city": v["city"],
                "emirate": v["emirate"],
                "country": country,
                "timezone": v["timezone"],
                "latitude": v["latitude"],
                "longitude": v["longitude"],
                "phone": v["phone"],
                "status": v["status"],
            }
            if existing is None:
                branch = Branch(id=str(ULID()), tenant_id=self.tenant, facility_id=facility.id, external_ref=ref, **fields)
                self.db.add(branch)
                self.branches[ref] = branch
                self._outcome(row, True, fields)
                self._audit("branch", branch.id, ref, "created", _jsonable(fields))
            else:
                changes = self._assign(existing, fields)
                self._outcome(row, False, changes)
                if changes:
                    self._audit("branch", existing.id, ref, "updated", _jsonable(changes))

    async def _hours(self) -> None:
        groups: dict[str, list[Row]] = defaultdict(list)
        for row in self.rows["opening_hours"]:
            groups[row.values["branch_ref"]].append(row)
        for ref, rows in groups.items():
            branch = self._resolve(self.branches, "branches", rows[0], "branch_ref")
            if branch is None:
                for extra in rows[1:]:
                    self.report.error(extra.sheet, extra.number, "branch_ref", f"'{ref}' could not be resolved (see row {rows[0].number})")
                continue
            windows: list[tuple[int, int, int]] = []
            bad = False
            for row in rows:
                start, end = row.values["open"], row.values["close"]
                if start >= end:
                    self.report.error(row.sheet, row.number, "close", "must be after open")
                    bad = True
                windows.append((row.values["weekday"], start, end))
            if not bad and _windows_overlap(windows):
                self.report.error(rows[0].sheet, rows[0].number, "open", f"opening hours of branch '{ref}' overlap on the same weekday")
                bad = True
            if bad:
                continue
            if sorted(windows) == sorted(self.windows.get(branch.id, [])):
                self.report.count("opening_hours", "unchanged", len(rows))
                continue
            outcome = "updated" if self.windows.get(branch.id) else "created"
            await self.db.flush()  # the branch row must exist before its windows are replaced
            await self.db.execute(OperatingHoursWindow.__table__.delete().where(OperatingHoursWindow.branch_id == branch.id))
            for weekday, start, end in windows:
                self.db.add(OperatingHoursWindow(id=str(ULID()), branch_id=branch.id, weekday=weekday, start_minute=start, end_minute=end))
            self.windows[branch.id] = windows
            self.hours_changed.add(branch.id)
            self.report.count("opening_hours", outcome, len(rows))
            self._audit("branch", branch.id, ref, "hours_replaced", {"windows": [list(w) for w in sorted(windows)]})

    async def _hours_events(self) -> None:
        if not self.hours_changed:
            return
        pairs = (
            await self.db.execute(
                select(Affiliation.provider_id, Affiliation.branch_id).where(
                    Affiliation.branch_id.in_(self.hours_changed), Affiliation.status == "active"
                )
            )
        ).all()
        for provider_id, branch_id in sorted(set(pairs) - self.signalled):
            await self._publish(
                "catalog.availability_changed",
                {"provider_id": provider_id, "branch_id": branch_id, "change": "operating_hours_replaced", "changed_at": _now().isoformat()},
            )

    # ── Practitioners ───────────────────────────────────────────────────────────────────────

    async def _practitioners(self) -> None:
        today = _today()
        new_credentials: list[Credential] = []
        for row in self.rows["practitioners"]:
            v = row.values
            ref = v["external_ref"]
            existing = self.providers.get(ref)
            authority, number = v["license_authority"], (v["license_number"] or "").strip() or None
            problems: list[tuple[str, str]] = []
            if existing is not None and existing.user_id is not None:
                problems.append(("external_ref", "this profile has been claimed by the practitioner; it is edited in the practitioner portal"))
            if bool(authority) != bool(number):
                problems.append(("license_number" if authority else "license_authority", "license_authority and license_number go together"))
            if v["license_valid_from"] and v["license_valid_until"] and v["license_valid_until"] < v["license_valid_from"]:
                problems.append(("license_valid_until", "must not be before license_valid_from"))
            if v["verified"] and existing is not None and existing.verification_status == "rejected":
                problems.append(("verified", "staff rejected this practitioner at review; resolve it in the admin console, not by import"))
            if v["verified"]:
                if not v["verification_ref"]:
                    problems.append(("verification_ref", "is required when verified is yes"))
                if not number:
                    problems.append(("license_number", "is required when verified is yes"))
                if v["license_valid_until"] and v["license_valid_until"] < today:
                    problems.append(("license_valid_until", "the licence has expired; it cannot be imported as verified"))
                if v["license_valid_from"] and v["license_valid_from"] > today:
                    problems.append(("license_valid_from", "the licence is not valid yet; it cannot be imported as verified"))
            credential = None
            if number and existing is not None:
                credential = next(
                    (
                        c
                        for c in self.credentials.get(existing.id, [])
                        if c.kind == LICENSE and c.issuing_authority == authority and c.number == number
                    ),
                    None,
                )
                if credential is not None and credential.status == "rejected" and v["verified"]:
                    problems.append(("license_number", "this licence was rejected at review; it cannot be imported as verified"))
                if credential is not None and credential.status == "verified" and not v["verified"]:
                    for k in ("valid_from", "valid_until"):
                        new = v[f"license_{k}"]
                        if new is not None and new != getattr(credential, k):
                            problems.append((f"license_{k}", "changes a verified licence; set verified = yes with a verification_ref to confirm it"))
            if problems:
                for column, message in problems:
                    self.report.error(row.sheet, row.number, column, message)
                self._fail(row)
                continue

            fields = {
                "type": v["type"],
                "display_name": v["display_name"],
                "title": v["title"],
                "bio": _localized(existing.bio if existing else None, v["bio_en"], v["bio_ar"]),
                "specialties": v["specialties"],
                "languages": v["languages"],
            }
            created = existing is None
            if created:
                provider = Provider(
                    id=str(ULID()),
                    tenant_id=self.tenant,
                    user_id=None,
                    external_ref=ref,
                    status="pending",
                    verification_status="unverified",
                    **fields,
                )
                self.db.add(provider)
                self.providers[ref] = provider
                changes: dict[str, Any] = dict(fields)
                before = (None, None)
            else:
                provider = existing
                before = (provider.status, provider.verification_status)
                changes = self._assign(provider, {**fields, "specialties": list(fields["specialties"]), "languages": list(fields["languages"])})
            if v["content_license"] and self._record_license(provider):
                changes["content_license"] = settings.content_license_version

            if number:
                if credential is None:
                    credential = Credential(
                        id=str(ULID()),
                        tenant_id=self.tenant,
                        provider_id=provider.id,
                        kind=LICENSE,
                        issuing_authority=authority,
                        jurisdiction="AE",
                        number=number,
                        valid_from=v["license_valid_from"],
                        valid_until=v["license_valid_until"],
                        status="submitted",
                    )
                    new_credentials.append(credential)  # added once the provider rows are flushed
                    self.credentials[provider.id].append(credential)
                    changes["license"] = f"{authority} {number}"
                else:
                    # A blank date cell keeps the recorded date: an import never widens a licence's validity.
                    dates = {k: v[f"license_{k}"] for k in ("valid_from", "valid_until") if v[f"license_{k}"] is not None}
                    changes.update({f"license_{k}": str(val) for k, val in self._assign(credential, dates).items()})
                if v["verified"] and credential.status != "verified":
                    credential.status = "verified"
                    credential.reviewed_by = self.actor
                    credential.reviewed_at = _now()
                    credential.review_note = f"Verified at catalogue import: {v['verification_ref']}"
            if v["verified"] and provider.verification_status != "verified":
                provider.verification_status = "verified"
                if provider.status == "pending":
                    provider.status = "active"
                changes["verified"] = v["verification_ref"]
            if changes and not created:
                provider.version += 1
                provider.updated_at = _now()
            self._outcome(row, created, changes)
            if created or changes:
                self._audit("provider", provider.id, ref, "created" if created else "updated", _jsonable(changes))
            if created or before != (provider.status, provider.verification_status):
                await self._publish(
                    "catalog.provider_status_changed",
                    provider_status_payload(provider, previous=before[0], reason="catalog_import"),
                )
        await self.db.flush()
        self.db.add_all(new_credentials)

    # ── Services (definitions reused by offerings; not stored on their own) ─────────────────

    def _services(self) -> None:
        for row in self.rows["services"]:
            # Services are templates for offerings: their effect is counted on the offerings sheet.
            self.services[row.values["external_ref"]] = row.values

    # ── Affiliations ────────────────────────────────────────────────────────────────────────

    async def _affiliations(self) -> None:
        explicit: dict[tuple[str, str], Row] = {(r.values["practitioner_ref"], r.values["branch_ref"]): r for r in self.rows["affiliations"]}
        implied: dict[tuple[str, str], Row] = {}
        for sheet in ("offerings", "availability"):
            for r in self.rows[sheet]:
                implied.setdefault((r.values["practitioner_ref"], r.values["branch_ref"]), r)
        for pair, row in {**implied, **explicit}.items():
            is_explicit = pair in explicit
            provider = self._resolve(self.providers, "practitioners", row, "practitioner_ref")
            branch = self._resolve(self.branches, "branches", row, "branch_ref")
            if provider is None or branch is None:
                continue
            facility = self.facility_by_id[branch.facility_id]
            target = row.values["status"] if is_explicit else "active"
            key = (provider.id, branch.id)
            current = self.open_affiliations.get(key)
            verified = provider.verification_status == "verified" and facility.verification_status == "verified"
            outcome = "unchanged"
            if target == "ended":
                if current is not None:
                    current.status = "ended"
                    current.decided_by, current.decided_at = self.actor, _now()
                    del self.open_affiliations[key]
                    outcome = "updated"
                    affiliation = current
                self.ended_pairs.add(key)
            else:
                if branch.status != "active":
                    self.report.error(row.sheet, row.number, "branch_ref", f"branch '{pair[1]}' is closed; it cannot take affiliations")
                    continue
                if current is None:
                    affiliation = Affiliation(
                        id=str(ULID()),
                        tenant_id=self.tenant,
                        provider_id=provider.id,
                        facility_id=facility.id,
                        branch_id=branch.id,
                        status="active" if verified else "pending",
                        initiated_by="facility",
                        decided_by=self.actor if verified else None,
                        decided_at=_now() if verified else None,
                    )
                    self.db.add(affiliation)
                    self.open_affiliations[key] = affiliation
                    outcome = "created"
                elif current.status == "pending" and verified:
                    current.status = "active"
                    current.decided_by, current.decided_at = self.actor, _now()
                    affiliation = current
                    outcome = "updated"
                else:
                    affiliation = current
                if affiliation.status == "pending":
                    self.report.warning(
                        row.sheet,
                        row.number,
                        "practitioner_ref",
                        f"'{pair[0]}' at '{pair[1]}' stays pending (not bookable) until both the practitioner and the facility are verified",
                    )
            if is_explicit:
                self.report.count("affiliations", outcome)
            if outcome != "unchanged":
                self._audit("affiliation", affiliation.id, None, outcome, {"practitioner_ref": pair[0], "branch_ref": pair[1], "status": affiliation.status})
                await self._publish(
                    "catalog.affiliation_changed",
                    {
                        "affiliation_id": affiliation.id,
                        "provider_id": affiliation.provider_id,
                        "facility_id": affiliation.facility_id,
                        "branch_id": affiliation.branch_id,
                        "status": affiliation.status,
                        "changed_at": _now().isoformat(),
                    },
                )

    def _practice(self, row: Row) -> tuple[Provider, Branch] | None:
        provider = self.providers.get(row.values["practitioner_ref"])
        branch = self.branches.get(row.values["branch_ref"])
        if provider is None or branch is None:
            return None  # already reported while resolving affiliations
        key = (provider.id, branch.id)
        if key in self.ended_pairs:
            self.report.error(row.sheet, row.number, "branch_ref", "the affiliation with this branch is ended in this file")
            return None
        if key not in self.open_affiliations:
            return None  # the affiliation could not be created; the reason is reported on the first row
        return provider, branch

    # ── Offerings ───────────────────────────────────────────────────────────────────────────

    async def _offerings(self) -> None:
        for row in self.rows["offerings"]:
            v = row.values
            ref = v["external_ref"]
            service = self.services.get(v["service_ref"])
            if service is None:
                reason = "has errors" if v["service_ref"] in self.failed.get("services", set()) else "is not in the services sheet of this file"
                self.report.error(row.sheet, row.number, "service_ref", f"'{v['service_ref']}' {reason}")
                continue
            practice = self._practice(row)
            if practice is None:
                if not self.report.has_error(row.sheet, row.number):
                    self.report.error(row.sheet, row.number, "practitioner_ref", "the practitioner cannot be linked to this branch (see the errors above)")
                continue
            provider, branch = practice
            priced = v["price_type"] != "on_request"
            if priced and v["professional_fee_minor"] is None:
                self.report.error(row.sheet, row.number, "professional_fee_minor", "is required unless price_type is on_request")
                continue
            if not priced and (v["professional_fee_minor"] is not None or v["facility_fee_minor"] is not None):
                self.report.error(row.sheet, row.number, "professional_fee_minor", "must be empty when price_type is on_request")
                continue
            existing = self.offerings.get(ref)
            if existing is not None and (existing.provider_id, existing.branch_id) != (provider.id, branch.id):
                self.report.error(row.sheet, row.number, "external_ref", "an offering cannot move to another practitioner or branch; retire it and use a new external_ref")
                continue
            fields = {
                "provider_id": provider.id,
                "facility_id": branch.facility_id,
                "branch_id": branch.id,
                "category": service["category"],
                "name": service["name"],
                "description": _localized(existing.description if existing else None, service["description_en"], service["description_ar"]),
                "duration_minutes": v["duration_minutes"] or service["duration_minutes"],
                "buffer_minutes": v["buffer_minutes"] or 0,
                "mode": service["mode"],
                "price_type": v["price_type"],
                "professional_fee_minor": v["professional_fee_minor"] if priced else None,
                "facility_fee_minor": (v["facility_fee_minor"] or 0) if priced else None,
                "currency": "AED",
                "status": v["status"],
            }
            if existing is None:
                offering = ServiceOffering(id=str(ULID()), tenant_id=self.tenant, external_ref=ref, **fields)
                self.db.add(offering)
                self.offerings[ref] = offering
                self._outcome(row, True, fields)
                self._audit("offering", offering.id, ref, "created", _jsonable({**fields, "service_ref": v["service_ref"]}))
            else:
                changes = self._assign(existing, fields)
                if changes:
                    existing.updated_at = _now()
                    self._audit("offering", existing.id, ref, "updated", _jsonable(changes))
                self._outcome(row, False, changes)

    # ── Availability ────────────────────────────────────────────────────────────────────────

    async def _availability(self) -> None:
        today = _today()
        groups: dict[tuple[str, str], list[Row]] = defaultdict(list)
        for row in self.rows["availability"]:
            groups[(row.values["practitioner_ref"], row.values["branch_ref"])].append(row)
        planned: dict[str, list[PlannedRule]] = defaultdict(list)
        replace: dict[tuple[str, str], tuple[list[PlannedRule], list[Row]]] = {}
        for rows in groups.values():
            practice = self._practice(rows[0])
            if practice is None:
                for row in rows:
                    if not self.report.has_error(row.sheet, row.number):
                        self.report.error(row.sheet, row.number, "practitioner_ref", "the practitioner cannot be linked to this branch (see the errors above)")
                continue
            provider, branch = practice
            existing_pair = [r for r in self.rules.get(provider.id, []) if r.branch_id == branch.id]
            windows = self.windows.get(branch.id, [])
            bad = False
            new_rules: list[PlannedRule] = []
            for row in rows:
                v = row.values
                weekday, start, end, until = v["weekday"], v["start"], v["end"], v["effective_until"]
                if start >= end:
                    self.report.error(row.sheet, row.number, "end", "must be after start")
                    bad = True
                    continue
                effective_from = v["effective_from"]
                if effective_from is None:
                    # Keep the date of an identical existing rule so a re-import changes nothing.
                    same = next(
                        (r for r in existing_pair if (r.weekday, r.start_minute, r.end_minute, r.effective_until) == (weekday, start, end, until)),
                        None,
                    )
                    effective_from = same.effective_from if same else today
                if until and until < effective_from:
                    self.report.error(row.sheet, row.number, "effective_until", "must not be before effective_from")
                    bad = True
                    continue
                if not any(w[0] == weekday and w[1] <= start and end <= w[2] for w in windows):
                    hint = "" if windows else " (the branch has no opening hours: add opening_hours rows)"
                    self.report.error(row.sheet, row.number, "start", f"must fall within the branch's opening hours for that weekday{hint}")
                    bad = True
                    continue
                rule = PlannedRule(branch.id, weekday, start, end, effective_from, until, row)
                new_rules.append(rule)
                planned[provider.id].append(rule)
            if not bad:
                replace[(provider.id, branch.id)] = (new_rules, rows)

        # A practitioner cannot be in two places at once: check rows of this file against each other
        # and against existing rules at branches this file does not replace.
        replaced_pairs = set(replace) | {
            (p.id, b.id)
            for p_ref, b_ref in groups
            if (p := self.providers.get(p_ref)) is not None and (b := self.branches.get(b_ref)) is not None
        }
        for provider_id, items in planned.items():
            kept = [
                PlannedRule(r.branch_id, r.weekday, r.start_minute, r.end_minute, r.effective_from, r.effective_until, None)
                for r in self.rules.get(provider_id, [])
                if (provider_id, r.branch_id) not in replaced_pairs
            ]
            for index, rule in enumerate(items):
                clash = next((f"row {other.row.number}" for other in items[:index] if rule.overlaps(other)), None)
                if clash is None and any(rule.overlaps(other) for other in kept):
                    clash = "an existing rule at another branch"
                if clash is not None:
                    self.report.error(rule.row.sheet, rule.row.number, "start", f"overlaps {clash} for this practitioner")
                    replace.pop((provider_id, rule.branch_id), None)

        for (provider_id, branch_id), (new_rules, rows) in replace.items():
            existing_pair = [r for r in self.rules.get(provider_id, []) if r.branch_id == branch_id]
            current = sorted((r.weekday, r.start_minute, r.end_minute, r.effective_from, r.effective_until) for r in existing_pair)
            wanted = sorted(r.key for r in new_rules)
            if wanted == current:
                self.report.count("availability", "unchanged", len(rows))
                continue
            for rule in existing_pair:
                await self.db.delete(rule)
            for weekday, start, end, effective_from, effective_until in wanted:
                self.db.add(
                    AvailabilityRule(
                        id=str(ULID()),
                        tenant_id=self.tenant,
                        provider_id=provider_id,
                        branch_id=branch_id,
                        weekday=weekday,
                        start_minute=start,
                        end_minute=end,
                        effective_from=effective_from,
                        effective_until=effective_until,
                    )
                )
            self.report.count("availability", "updated" if existing_pair else "created", len(rows))
            self._audit("provider", provider_id, None, "rules_replaced", {"branch_id": branch_id, "rules": _jsonable(wanted)})
            await self._publish(
                "catalog.availability_changed",
                {"provider_id": provider_id, "branch_id": branch_id, "change": "rule_added", "changed_at": _now().isoformat()},
            )
            self.signalled.add((provider_id, branch_id))


@dataclass
class PlannedRule:
    branch_id: str
    weekday: int
    start: int
    end: int
    effective_from: date
    effective_until: date | None
    row: Row | None

    @property
    def key(self) -> tuple[int, int, int, date, date | None]:
        return (self.weekday, self.start, self.end, self.effective_from, self.effective_until)

    def overlaps(self, other: PlannedRule) -> bool:
        return (
            self.weekday == other.weekday
            and self.start < other.end
            and other.start < self.end
            and _dates_overlap(self.effective_from, self.effective_until, other.effective_from, other.effective_until)
        )


def _jsonable(value: Any) -> Any:
    if isinstance(value, dict):
        return {k: _jsonable(v) for k, v in value.items()}
    if isinstance(value, list | tuple):
        return [_jsonable(v) for v in value]
    if isinstance(value, date | datetime):
        return value.isoformat()
    return value


__all__ = ["CatalogImporter", "Report"]
