"""Admin hub: one place to see and act on doctors and businesses (provider.openapi.yaml v3.14).

* ``directory`` — compact rows (status, verification, licence, counts) for the admin dashboard.
* ``attention`` — what is waiting for a decision, with the reason, so it can be approved in place.
* ``approve_provider`` / ``reject_provider`` — one-step decision for a doctor: verifies the licences
  waiting for review (or records the licence the reviewer checked in the registry) and activates.
* ``decide_facility`` — approve, reject or ask for changes from any state before verification.
* ``facility_overview`` — everything about one business on one page: branches, staff, doctors,
  commission rate and its history.

Trust rules are unchanged: a doctor is active only with a verified, unexpired professional licence,
and every decision is recorded with the reviewer, a note and a domain event.
"""

from __future__ import annotations

from datetime import date
from typing import Literal

from healuxa_py_common.middleware.auth import Principal
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from ulid import ULID

from provider_service.clients.services import get_services
from provider_service.domain import schemas
from provider_service.domain.access import conflict, forbidden, is_facility_staff, is_provider_staff, unprocessable
from provider_service.domain.facilities import _stage_facility_event, facility_schema, get_facility
from provider_service.domain.provider_accounts import OwnerAccount, PendingClaim, owners, pending_claims, sync_account_type
from provider_service.domain.providers import LICENSE, _credential_valid_on, _stage_status_event, get_provider, today, utcnow
from provider_service.infra.models import (
    Affiliation,
    Branch,
    Credential,
    Facility,
    FacilityInvitation,
    FacilityStaff,
    PlatformFeeChange,
    Provider,
)

ProviderNeed = Literal["review_licence", "add_licence", "activate"]
FacilityNeed = Literal["review", "incomplete", "changes_requested"]


class ProviderRow(BaseModel):
    id: str
    display_name: str
    title: str | None
    type: str
    specialties: list[str]
    languages: list[str]
    status: str
    verification_status: str
    user_id: str | None
    licences_submitted: int
    licence_verified: bool
    businesses: list[str]
    created_at: str
    #: what blocks this doctor from being live, if anything
    needs: ProviderNeed | None
    #: the member account that manages this profile (None: unclaimed, e.g. imported)
    owner: OwnerAccount | None = None
    #: a pending invitation to claim (unowned) or take over (handover) the profile
    claim: PendingClaim | None = None


class FacilityRow(BaseModel):
    id: str
    name: str
    type: str
    city: str | None
    status: str
    verification_status: str
    is_test: bool
    booking_enabled: bool
    branches: int
    staff: int
    doctors: int
    platform_fee_bps: int | None
    submitted_at: str | None
    created_at: str
    needs: FacilityNeed | None


def _provider_need(p: Provider, submitted: int, verified: bool) -> ProviderNeed | None:
    if p.status in ("offboarded", "suspended"):
        return None
    if p.status == "active" and verified:
        return None
    if submitted:
        return "review_licence"
    if not verified:
        return "add_licence"
    return "activate"


def _facility_need(f: Facility) -> FacilityNeed | None:
    if f.verification_status == "under_review":
        return "review"
    if f.verification_status == "changes_requested":
        return "changes_requested"
    if f.verification_status in ("draft", "unverified"):
        return "incomplete"
    return None


async def _provider_rows(db: AsyncSession, providers: list[Provider]) -> list[ProviderRow]:
    if not providers:
        return []
    ids = [p.id for p in providers]
    creds = list(await db.scalars(select(Credential).where(Credential.provider_id.in_(ids), Credential.kind == LICENSE)))
    on = today()
    submitted: dict[str, int] = {}
    verified: dict[str, bool] = {}
    for c in creds:
        if c.status == "submitted":
            submitted[c.provider_id] = submitted.get(c.provider_id, 0) + 1
        if _credential_valid_on(c, on):
            verified[c.provider_id] = True
    names: dict[str, list[str]] = {}
    for pid, fname in (
        await db.execute(
            select(Affiliation.provider_id, Facility.name)
            .join(Facility, Facility.id == Affiliation.facility_id)
            .where(Affiliation.provider_id.in_(ids), Affiliation.status.in_(("active", "pending")))
            .distinct()
        )
    ).all():
        names.setdefault(pid, []).append(fname)
    accounts = await owners(providers[0].tenant_id, [p.user_id for p in providers if p.user_id])
    claims = await pending_claims(db, [p.id for p in providers])
    return [
        ProviderRow(
            id=p.id,
            display_name=p.display_name,
            title=p.title,
            type=p.type,
            specialties=list(p.specialties or []),
            languages=list(p.languages or []),
            status=p.status,
            verification_status=p.verification_status,
            user_id=p.user_id,
            licences_submitted=submitted.get(p.id, 0),
            licence_verified=verified.get(p.id, False),
            businesses=sorted(names.get(p.id, []))[:5],
            created_at=p.created_at.isoformat(),
            needs=_provider_need(p, submitted.get(p.id, 0), verified.get(p.id, False)),
            owner=(accounts.get(p.user_id) or OwnerAccount(user_id=p.user_id)) if p.user_id else None,
            claim=claims.get(p.id),
        )
        for p in providers
    ]


async def _count_by(db: AsyncSession, column, ids: list[str], *where) -> dict[str, int]:
    rows = await db.execute(select(column, func.count()).where(column.in_(ids), *where).group_by(column))
    return {k: int(v) for k, v in rows.all()}


async def _facility_rows(db: AsyncSession, facilities: list[Facility]) -> list[FacilityRow]:
    if not facilities:
        return []
    ids = [f.id for f in facilities]
    branches = await _count_by(db, Branch.facility_id, ids)
    staff = await _count_by(db, FacilityStaff.facility_id, ids)
    doctors = dict(
        (
            await db.execute(
                select(Affiliation.facility_id, func.count(func.distinct(Affiliation.provider_id)))
                .where(Affiliation.facility_id.in_(ids), Affiliation.status.in_(("active", "pending")))
                .group_by(Affiliation.facility_id)
            )
        ).all()
    )
    return [
        FacilityRow(
            id=f.id,
            name=f.name,
            type=f.type,
            city=f.city,
            status=f.status,
            verification_status=f.verification_status,
            is_test=bool(f.is_test),
            booking_enabled=bool(f.booking_enabled) and not f.is_test,
            branches=branches.get(f.id, 0),
            staff=staff.get(f.id, 0),
            doctors=int(doctors.get(f.id, 0)),
            platform_fee_bps=f.platform_fee_bps,
            submitted_at=f.submitted_at.isoformat() if f.submitted_at else None,
            created_at=f.created_at.isoformat(),
            needs=_facility_need(f),
        )
        for f in facilities
    ]


def _like(q: str) -> str:
    return "%" + q.replace("%", "").replace("_", "").strip() + "%"


Group = Literal["attention", "live", "inactive", "all"]


async def list_providers(db: AsyncSession, principal: Principal, *, q: str | None, group: Group, limit: int, offset: int) -> tuple[list[ProviderRow], bool]:
    if not is_provider_staff(principal):
        raise forbidden("Only platform staff can list doctors")
    stmt = select(Provider).where(Provider.tenant_id == principal.tenant_id)
    if q:
        stmt = stmt.where(or_(Provider.display_name.ilike(_like(q)), Provider.title.ilike(_like(q))))
    if group == "attention":
        stmt = stmt.where(Provider.status == "pending")
    elif group == "live":
        stmt = stmt.where(Provider.status == "active")
    elif group == "inactive":
        stmt = stmt.where(Provider.status.in_(("suspended", "offboarded")))
    order = (Provider.created_at.asc(), Provider.id) if group == "attention" else (Provider.created_at.desc(), Provider.id)
    rows = list(await db.scalars(stmt.order_by(*order).offset(offset).limit(limit + 1)))
    return await _provider_rows(db, rows[:limit]), len(rows) > limit


async def list_facilities(db: AsyncSession, principal: Principal, *, q: str | None, group: Group, limit: int, offset: int) -> tuple[list[FacilityRow], bool]:
    if not is_facility_staff(principal):
        raise forbidden("Only platform staff can list businesses")
    stmt = select(Facility).where(Facility.tenant_id == principal.tenant_id)
    if q:
        stmt = stmt.where(or_(Facility.name.ilike(_like(q)), Facility.city.ilike(_like(q))))
    if group == "attention":
        stmt = stmt.where(Facility.verification_status.in_(("under_review", "changes_requested", "draft", "unverified")))
    elif group == "live":
        stmt = stmt.where(Facility.verification_status == "verified", Facility.status == "active")
    elif group == "inactive":
        stmt = stmt.where(or_(Facility.verification_status == "rejected", Facility.status.in_(("suspended", "offboarded"))))
    if group == "attention":
        # Submitted ones first (oldest first), then unfinished drafts
        order = (
            (Facility.verification_status != "under_review"),
            func.coalesce(Facility.submitted_at, Facility.created_at).asc(),
            Facility.id,
        )
    else:
        order = (Facility.created_at.desc(), Facility.id)
    rows = list(await db.scalars(stmt.order_by(*order).offset(offset).limit(limit + 1)))
    return await _facility_rows(db, rows[:limit]), len(rows) > limit


# ---------------------------------------------------------------- doctor decisions


class LicenceInput(BaseModel):
    model_config = {"extra": "forbid"}

    issuing_authority: str = Field(min_length=2, max_length=64)
    number: str = Field(min_length=2, max_length=64)
    valid_until: date | None = None


class ProviderApproval(BaseModel):
    model_config = {"extra": "forbid"}

    note: str = Field(min_length=3, max_length=1000)
    #: the licence the reviewer checked in the official registry, when the doctor has not submitted one
    licence: LicenceInput | None = None


class ProviderRejection(BaseModel):
    model_config = {"extra": "forbid"}

    note: str = Field(min_length=3, max_length=1000)


async def _provider_row(db: AsyncSession, provider: Provider) -> ProviderRow:
    return (await _provider_rows(db, [provider]))[0]


async def provider_row(db: AsyncSession, principal: Principal, provider_id: str) -> ProviderRow:
    if not is_provider_staff(principal):
        raise forbidden("Only platform staff can view doctors")
    return await _provider_row(db, await get_provider(db, principal.tenant_id, provider_id))


async def approve_provider(db: AsyncSession, principal: Principal, provider_id: str, body: ProviderApproval) -> ProviderRow:
    """Verify the doctor's licence and make the profile live, in one step."""
    if not is_provider_staff(principal):
        raise forbidden("Only platform staff can approve doctors")
    provider = await get_provider(db, principal.tenant_id, provider_id, for_update=True)
    if provider.status == "offboarded":
        raise conflict("This doctor was offboarded")
    on = today()
    now = utcnow()
    licences = list(await db.scalars(select(Credential).where(Credential.provider_id == provider.id, Credential.kind == LICENSE)))
    for c in licences:
        if c.status == "submitted" and (c.valid_until is None or c.valid_until >= on):
            c.status, c.review_note, c.reviewed_by, c.reviewed_at = "verified", body.note, principal.user_id, now
    if not any(_credential_valid_on(c, on) for c in licences):
        if body.licence is None:
            raise unprocessable("No valid licence on file: enter the licence you checked in the registry", "licence")
        if body.licence.valid_until is not None and body.licence.valid_until < on:
            raise unprocessable("This licence has expired", "licence.valid_until")
        authority, number = body.licence.issuing_authority.strip().upper(), body.licence.number.strip()
        existing = next((c for c in licences if c.issuing_authority == authority and c.number == number), None)
        if existing is not None:
            existing.status, existing.valid_until = "verified", body.licence.valid_until or existing.valid_until
            existing.review_note, existing.reviewed_by, existing.reviewed_at = body.note, principal.user_id, now
        else:
            db.add(
                Credential(
                    id=str(ULID()),
                    tenant_id=provider.tenant_id,
                    provider_id=provider.id,
                    kind=LICENSE,
                    issuing_authority=authority,
                    number=number,
                    valid_until=body.licence.valid_until,
                    status="verified",
                    review_note=body.note,
                    reviewed_by=principal.user_id,
                    reviewed_at=now,
                )
            )
    previous = provider.status
    provider.verification_status = "verified"
    if provider.status in ("pending", "suspended"):
        provider.status = "active"
    provider.version += 1
    provider.updated_at = now
    await _stage_status_event(db, provider, principal, previous=previous, reason=body.note)
    await db.commit()
    await db.refresh(provider)
    await sync_account_type(provider)
    return await _provider_row(db, provider)


async def reject_provider(db: AsyncSession, principal: Principal, provider_id: str, body: ProviderRejection) -> ProviderRow:
    """Reject the doctor's waiting licences; the profile stays offline until a new licence is verified."""
    if not is_provider_staff(principal):
        raise forbidden("Only platform staff can reject doctors")
    provider = await get_provider(db, principal.tenant_id, provider_id, for_update=True)
    if provider.status == "active":
        raise conflict("Suspend an active doctor instead of rejecting")
    now = utcnow()
    for c in await db.scalars(select(Credential).where(Credential.provider_id == provider.id, Credential.status == "submitted")):
        c.status, c.review_note, c.reviewed_by, c.reviewed_at = "rejected", body.note, principal.user_id, now
    previous = provider.status
    if provider.verification_status != "verified":
        provider.verification_status = "rejected"
    provider.updated_at = now
    await _stage_status_event(db, provider, principal, previous=previous, reason=body.note)
    await db.commit()
    await db.refresh(provider)
    await sync_account_type(provider)
    return await _provider_row(db, provider)


# ---------------------------------------------------------------- business decisions


class FacilityDecision(BaseModel):
    model_config = {"extra": "forbid"}

    decision: Literal["approve", "reject", "request_changes"]
    note: str = Field(min_length=3, max_length=1000)
    fields: list[schemas.FacilityField] = Field(default_factory=list, max_length=12)

    @model_validator(mode="after")
    def _fields(self) -> FacilityDecision:
        if self.decision == "request_changes" and not self.fields:
            raise ValueError("name the fields to correct")
        return self


async def decide_facility(db: AsyncSession, principal: Principal, facility_id: str, body: FacilityDecision) -> FacilityRow:
    """Approve (verify and publish), reject or ask for changes — also before the business submitted."""
    if not is_facility_staff(principal):
        raise forbidden("Only platform staff can decide on businesses")
    facility = await get_facility(db, principal.tenant_id, facility_id, for_update=True)
    if facility.verification_status == "verified" and body.decision == "approve":
        raise conflict("This business is already verified")
    if body.decision == "approve":
        facility.verification_status, facility.status, facility.review_fields = "verified", "active", []
    elif body.decision == "request_changes":
        facility.verification_status, facility.review_fields = "changes_requested", list(dict.fromkeys(body.fields))
    else:
        facility.verification_status = "rejected"
    facility.review_note = body.note
    facility.updated_at = utcnow()
    await _stage_facility_event(db, facility, principal)
    await db.commit()
    await db.refresh(facility)
    return (await _facility_rows(db, [facility]))[0]


# ---------------------------------------------------------------- one business, one page


class StaffView(BaseModel):
    user_id: str
    role: str
    full_name: str | None
    email: str | None
    username: str | None
    created_at: str


class DoctorView(BaseModel):
    provider_id: str
    display_name: str
    title: str | None
    status: str
    verification_status: str
    branches: list[str]
    affiliation_status: str


class FeeChangeView(BaseModel):
    old_bps: int | None
    new_bps: int | None
    changed_by: str
    note: str | None
    created_at: str


class FacilityOverview(BaseModel):
    facility: schemas.Facility
    row: FacilityRow
    branches: list[schemas.Branch]
    staff: list[StaffView]
    doctors: list[DoctorView]
    pending_invitations: int
    fee_history: list[FeeChangeView]


async def facility_overview(db: AsyncSession, principal: Principal, facility_id: str) -> FacilityOverview:
    if not is_facility_staff(principal):
        raise forbidden("Only platform staff can open a business")
    from provider_service.domain.facilities import branch_schema

    facility = await get_facility(db, principal.tenant_id, facility_id)
    branches = list(await db.scalars(select(Branch).where(Branch.facility_id == facility.id).order_by(Branch.name)))
    branch_names = {b.id: b.name for b in branches}
    staff_rows = list(await db.scalars(select(FacilityStaff).where(FacilityStaff.facility_id == facility.id).order_by(FacilityStaff.created_at)))
    names = await get_services().profiles(principal.tenant_id, [s.user_id for s in staff_rows])
    doctors: dict[str, DoctorView] = {}
    for aff, prov in (
        await db.execute(
            select(Affiliation, Provider).join(Provider, Provider.id == Affiliation.provider_id).where(Affiliation.facility_id == facility.id)
        )
    ).all():
        view = doctors.get(prov.id)
        if view is None:
            view = doctors[prov.id] = DoctorView(
                provider_id=prov.id,
                display_name=prov.display_name,
                title=prov.title,
                status=prov.status,
                verification_status=prov.verification_status,
                branches=[],
                affiliation_status=aff.status,
            )
        if aff.status in ("active", "pending"):
            view.affiliation_status = aff.status if view.affiliation_status != "active" else "active"
        if aff.branch_id in branch_names and branch_names[aff.branch_id] not in view.branches:
            view.branches.append(branch_names[aff.branch_id])
    pending_inv = await db.scalar(
        select(func.count()).select_from(FacilityInvitation).where(FacilityInvitation.facility_id == facility.id, FacilityInvitation.status == "pending")
    )
    fees = list(
        await db.scalars(
            select(PlatformFeeChange).where(PlatformFeeChange.facility_id == facility.id).order_by(PlatformFeeChange.created_at.desc())
        )
    )
    return FacilityOverview(
        facility=facility_schema(facility, private=True),
        row=(await _facility_rows(db, [facility]))[0],
        branches=[branch_schema(b) for b in branches],
        staff=[
            StaffView(
                user_id=s.user_id,
                role=s.role,
                full_name=(names.get(s.user_id) or {}).get("full_name"),
                email=(names.get(s.user_id) or {}).get("email"),
                username=(names.get(s.user_id) or {}).get("username"),
                created_at=s.created_at.isoformat(),
            )
            for s in staff_rows
        ],
        doctors=sorted(doctors.values(), key=lambda d: d.display_name),
        pending_invitations=int(pending_inv or 0),
        fee_history=[
            FeeChangeView(old_bps=c.old_bps, new_bps=c.new_bps, changed_by=c.changed_by, note=c.note, created_at=c.created_at.isoformat())
            for c in fees
        ],
    )
