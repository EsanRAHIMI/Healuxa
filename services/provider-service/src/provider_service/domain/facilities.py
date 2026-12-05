"""Facilities (clinics, hospitals), branches, opening hours and facility staff roles."""

from __future__ import annotations

import hashlib
import secrets
from datetime import timedelta

from healuxa_py_common.errors import ApiError
from healuxa_py_common.middleware.auth import Principal
from sqlalchemy import and_, delete, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from ulid import ULID

from provider_service.clients.services import get_services
from provider_service.config import settings
from provider_service.domain import schemas
from provider_service.domain import access_audit
from provider_service.domain.access import (
    actor_of,
    can_view_finance,
    conflict,
    facility_role,
    forbidden,
    is_facility_staff,
    not_found,
    require_facility_role,
    unprocessable,
)
from provider_service.domain.pagination import decode_cursor, encode_cursor
from provider_service.domain.providers import utcnow
from provider_service.domain.schemas import from_minutes, to_minutes
from provider_service.events.publisher import event_publisher
from provider_service.infra.models import Affiliation, Branch, Facility, FacilityInvitation, FacilityStaff, OperatingHoursWindow

ADMIN = ("facility_admin",)


def is_public(facility: Facility) -> bool:
    # Public only with the owner's content publication licence on record (Content Rights); test
    # facilities are never public.
    return (
        facility.status == "active"
        and facility.verification_status == "verified"
        and facility.content_license_accepted_at is not None
        and not facility.is_test
    )


EDITABLE_STATES = ("unverified", "draft", "changes_requested", "rejected")
INVITATION_DAYS = 14


def facility_schema(facility: Facility, *, private: bool, role: str | None = None, finance: bool = False) -> schemas.Facility:
    return schemas.Facility(
        id=facility.id,
        type=facility.type,
        name=facility.name,
        description=facility.description or {},
        license_authority=facility.license_authority if private else None,
        license_number=facility.license_number if private else None,
        website=facility.website,
        phone=facility.phone,
        public_email=facility.public_email,
        city=facility.city,
        status=facility.status,
        verification_status=facility.verification_status,
        booking_enabled=bool(facility.booking_enabled) and not facility.is_test,
        content_license_version=facility.content_license_version if private else None,
        content_license_accepted_at=facility.content_license_accepted_at if private else None,
        created_at=facility.created_at,
        contact_email=facility.contact_email if private else None,
        is_test=bool(facility.is_test) if private else False,
        submitted_at=facility.submitted_at if private else None,
        review_note=facility.review_note if private else None,
        review_fields=list(facility.review_fields or []) if private else [],
        platform_fee_bps=facility.platform_fee_bps if private else None,
        private_view=private,
        my_role=role,
        my_finance_access=bool(private and finance),
    )


def branch_schema(branch: Branch) -> schemas.Branch:
    return schemas.Branch(
        id=branch.id,
        facility_id=branch.facility_id,
        name=branch.name,
        address_line=branch.address_line,
        city=branch.city,
        emirate=branch.emirate,
        country=branch.country,
        timezone=branch.timezone,
        latitude=branch.latitude,
        longitude=branch.longitude,
        phone=branch.phone,
        status=branch.status,
    )


async def get_facility(db: AsyncSession, tenant_id: str, facility_id: str, *, for_update: bool = False) -> Facility:
    stmt = select(Facility).where(Facility.id == facility_id, Facility.tenant_id == tenant_id)
    if for_update:
        stmt = stmt.with_for_update()
    facility = await db.scalar(stmt)
    if facility is None:
        raise not_found("Facility")
    return facility


async def get_branch(db: AsyncSession, tenant_id: str, branch_id: str) -> Branch:
    branch = await db.scalar(select(Branch).where(Branch.id == branch_id, Branch.tenant_id == tenant_id))
    if branch is None:
        raise not_found("Branch")
    return branch


async def _visible_facility(db: AsyncSession, principal: Principal | None, tenant_id: str, facility_id: str) -> tuple[Facility, bool]:
    facility, private, _ = await _visible_facility_role(db, principal, tenant_id, facility_id)
    return facility, private


async def _visible_facility_role(
    db: AsyncSession, principal: Principal | None, tenant_id: str, facility_id: str
) -> tuple[Facility, bool, str | None]:
    facility = await get_facility(db, tenant_id, facility_id)
    role = await facility_role(db, principal, facility.id)
    private = is_facility_staff(principal) or role is not None
    if not private and not is_public(facility):
        raise not_found("Facility")
    return facility, private, role


async def _stage_facility_event(db: AsyncSession, facility: Facility, principal: Principal) -> None:
    if facility.is_test:  # test facilities never reach notifications, search indexes or bookings
        return
    await event_publisher.publish(
        db=db,
        event_type="catalog.facility_status_changed",
        tenant_id=facility.tenant_id,
        payload={
            "facility_id": facility.id,
            "status": facility.status,
            "verification_status": facility.verification_status,
            "changed_at": utcnow().isoformat(),
        },
        actor=actor_of(principal),
    )


async def _stage_staff_event(db: AsyncSession, facility: Facility, principal: Principal, *, user_id: str, role: str | None, change: str) -> None:
    """Membership change signal: keeps notification recipients for this facility current."""
    if facility.is_test:
        return
    await event_publisher.publish(
        db=db,
        event_type="catalog.facility_staff_changed",
        tenant_id=facility.tenant_id,
        payload={"facility_id": facility.id, "user_id": user_id, "role": role, "change": change, "changed_at": utcnow().isoformat()},
        actor=actor_of(principal),
    )


def _record_license(entity: Facility, principal: Principal) -> None:
    """Records acceptance of the current content publication licence (version, time, who)."""
    entity.content_license_version = settings.content_license_version
    entity.content_license_accepted_at = utcnow()
    entity.content_license_accepted_by = principal.user_id


class FacilityService:
    async def create(
        self, db: AsyncSession, principal: Principal, body: schemas.FacilityInput, *, idempotency_key: str | None
    ) -> tuple[schemas.Facility, bool]:
        if idempotency_key:
            existing = await db.scalar(
                select(Facility).where(
                    Facility.tenant_id == principal.tenant_id,
                    Facility.created_by == principal.user_id,
                    Facility.creation_key == idempotency_key,
                )
            )
            if existing is not None:
                return facility_schema(existing, private=True), False
        # The older one-step form (licence + content licence together) submits at once; otherwise a draft.
        submit_now = bool(body.accept_content_license and body.license_authority and body.license_number)
        facility = Facility(
            id=str(ULID()),
            tenant_id=principal.tenant_id,
            type=body.type,
            name=body.name.strip(),
            city=body.city.strip() if body.city else None,
            contact_email=body.contact_email.strip().lower() if body.contact_email else None,
            public_email=body.public_email.strip().lower() if body.public_email else None,
            is_test=body.is_test,
            description=body.description or {},
            license_authority=body.license_authority.strip().upper() if body.license_authority else None,
            license_number=body.license_number.strip() if body.license_number else None,
            website=body.website,
            phone=body.phone,
            status="pending",
            verification_status="under_review" if submit_now else "draft",
            submitted_at=utcnow() if submit_now else None,
            created_by=principal.user_id,
            creation_key=idempotency_key,
        )
        if body.accept_content_license:
            _record_license(facility, principal)
        db.add(facility)
        try:
            await db.flush()
        except IntegrityError as exc:
            await db.rollback()
            raise conflict("A facility with this license is already registered") from exc
        db.add(FacilityStaff(facility_id=facility.id, user_id=principal.user_id, role="facility_admin"))
        await _stage_facility_event(db, facility, principal)
        await _stage_staff_event(db, facility, principal, user_id=principal.user_id, role="facility_admin", change="added")
        await access_audit.record(
            db, tenant_id=facility.tenant_id, entity_type="facility", entity_id=facility.id, action="member_added",
            actor_id=principal.user_id, subject_user_id=principal.user_id, detail={"role": "facility_admin", "finance_access": False},
        )
        await db.commit()
        await db.refresh(facility)
        return facility_schema(facility, private=True, role="facility_admin", finance=True), True

    async def mine(self, db: AsyncSession, principal: Principal) -> list[schemas.Facility]:
        """Facilities where the caller holds any staff role (facility portal home), newest first."""
        rows = await db.execute(
            select(Facility, FacilityStaff.role, FacilityStaff.finance_access)
            .join(FacilityStaff, FacilityStaff.facility_id == Facility.id)
            .where(Facility.tenant_id == principal.tenant_id, FacilityStaff.user_id == principal.user_id)
            .order_by(Facility.created_at.desc())
            .limit(200)
        )
        return [facility_schema(f, private=True, role=r, finance=can_view_finance(r, fa)) for f, r, fa in rows.all()]

    async def get(self, db: AsyncSession, principal: Principal | None, tenant_id: str, facility_id: str) -> schemas.Facility:
        facility, private, role = await _visible_facility_role(db, principal, tenant_id, facility_id)
        finance = False
        if role is not None and principal is not None:
            member = await db.get(FacilityStaff, (facility.id, principal.user_id))
            finance = can_view_finance(role, member.finance_access if member else False)
        return facility_schema(facility, private=private, role=role, finance=finance)

    async def update(
        self, db: AsyncSession, principal: Principal, facility_id: str, body: schemas.FacilityPatch
    ) -> schemas.Facility:
        facility = await get_facility(db, principal.tenant_id, facility_id, for_update=True)
        await require_facility_role(db, principal, facility.id, ADMIN)
        changes = body.model_dump(exclude_unset=True)
        if changes.pop("accept_content_license", None):
            _record_license(facility, principal)
        if "booking_enabled" in changes:
            wanted = bool(changes.pop("booking_enabled"))
            if wanted and (facility.is_test or not is_public(facility)):
                raise unprocessable("Bookings can be turned on once the facility is verified and published", "booking_enabled")
            facility.booking_enabled = wanted
        for field in ("license_authority", "license_number"):
            if field in changes and facility.verification_status not in EDITABLE_STATES:
                raise conflict("The licence can only change before the facility is verified")
        if changes.get("license_authority"):
            changes["license_authority"] = changes["license_authority"].strip().upper()
        for field in ("contact_email", "public_email"):
            if changes.get(field):
                changes[field] = changes[field].strip().lower()
        for field, value in changes.items():
            setattr(facility, field, value if field != "description" else (value or {}))
        facility.updated_at = utcnow()
        await db.commit()
        await db.refresh(facility)
        return facility_schema(facility, private=True)

    async def submit(self, db: AsyncSession, principal: Principal, facility_id: str, body: schemas.FacilitySubmit) -> schemas.Facility:
        """Send a draft (or a facility with requested changes) to review; reports every missing field at once."""
        facility = await get_facility(db, principal.tenant_id, facility_id, for_update=True)
        await require_facility_role(db, principal, facility.id, ADMIN)
        if facility.verification_status not in EDITABLE_STATES:
            raise conflict(f"Facility is already {facility.verification_status}")
        if body.license_authority:
            facility.license_authority = body.license_authority.strip().upper()
        if body.license_number:
            facility.license_number = body.license_number.strip()
        missing: list[tuple[str, str]] = []
        if not facility.license_authority:
            missing.append(("license_authority", "The licensing authority is required"))
        if not facility.license_number:
            missing.append(("license_number", "The licence number is required"))
        if not facility.contact_email:
            missing.append(("contact_email", "The responsible person's e-mail is required"))
        if not any((v or "").strip() for v in (facility.description or {}).values()):
            missing.append(("description", "Add a short description in at least one language"))
        has_branch = await db.scalar(select(func.count()).select_from(Branch).where(Branch.facility_id == facility.id))
        if not has_branch:
            missing.append(("branches", "Add at least one branch with its address"))
        if missing:
            # Keep what was entered (the licence) so the next attempt starts from it.
            facility.updated_at = utcnow()
            try:
                await db.commit()
            except IntegrityError:
                await db.rollback()
            raise ApiError(
                status=422, code="unprocessable", title="Unprocessable", detail="Some details are still missing",
                errors=[{"field": f, "code": "required", "message": m} for f, m in missing],
            )
        _record_license(facility, principal)
        facility.verification_status = "under_review"
        facility.submitted_at = utcnow()
        facility.review_fields = []
        facility.updated_at = utcnow()
        try:
            await db.flush()
        except IntegrityError as exc:
            await db.rollback()
            raise conflict("A facility with this licence is already registered") from exc
        await _stage_facility_event(db, facility, principal)
        await db.commit()
        await db.refresh(facility)
        return facility_schema(facility, private=True)

    async def review(
        self, db: AsyncSession, principal: Principal, facility_id: str, body: schemas.FacilityReviewDecision
    ) -> schemas.Facility:
        if not is_facility_staff(principal):
            raise forbidden("Only platform staff can review facilities")
        facility = await get_facility(db, principal.tenant_id, facility_id, for_update=True)
        if facility.verification_status != "under_review":
            raise conflict(f"Facility is {facility.verification_status}, not waiting for review")
        if body.decision == "verify":
            facility.verification_status = "verified"
            facility.status = "active"
            facility.review_fields = []
        elif body.decision == "request_changes":
            facility.verification_status = "changes_requested"
            facility.review_fields = list(dict.fromkeys(body.fields))
        else:
            facility.verification_status = "rejected"
        facility.review_note = body.note
        facility.updated_at = utcnow()
        await _stage_facility_event(db, facility, principal)
        await db.commit()
        await db.refresh(facility)
        return facility_schema(facility, private=True)

    async def search(
        self, db: AsyncSession, tenant_id: str, *, type_: str | None, city: str | None, limit: int, cursor: str | None
    ) -> tuple[list[schemas.Facility], str | None, bool]:
        stmt = select(Facility).where(
            Facility.tenant_id == tenant_id,
            Facility.status == "active",
            Facility.verification_status == "verified",
            Facility.content_license_accepted_at.is_not(None),
            Facility.is_test.is_(False),
        )
        if type_:
            stmt = stmt.where(Facility.type == type_)
        if city:
            stmt = stmt.where(
                select(Branch.id)
                .where(Branch.facility_id == Facility.id, func.lower(Branch.city) == city.strip().lower())
                .exists()
            )
        if cursor:
            created_at, last_id = decode_cursor(cursor)
            stmt = stmt.where(
                or_(Facility.created_at > created_at, and_(Facility.created_at == created_at, Facility.id > last_id))
            )
        rows = list((await db.scalars(stmt.order_by(Facility.created_at, Facility.id).limit(limit + 1))).all())
        has_more = len(rows) > limit
        rows = rows[:limit]
        next_cursor = encode_cursor(created_at=rows[-1].created_at, resource_id=rows[-1].id) if has_more else None
        return [facility_schema(f, private=False) for f in rows], next_cursor, has_more

    # ── Branches & hours ────────────────────────────────────────────────────────────────────

    async def list_branches(self, db: AsyncSession, principal: Principal | None, tenant_id: str, facility_id: str) -> list[schemas.Branch]:
        facility, _ = await _visible_facility(db, principal, tenant_id, facility_id)
        rows = await db.scalars(select(Branch).where(Branch.facility_id == facility.id).order_by(Branch.created_at))
        return [branch_schema(b) for b in rows]

    async def create_branch(
        self, db: AsyncSession, principal: Principal, facility_id: str, body: schemas.BranchInput
    ) -> schemas.Branch:
        facility = await get_facility(db, principal.tenant_id, facility_id)
        await require_facility_role(db, principal, facility.id, ADMIN)
        branch = Branch(id=str(ULID()), tenant_id=facility.tenant_id, facility_id=facility.id, **body.model_dump())
        db.add(branch)
        await db.commit()
        await db.refresh(branch)
        return branch_schema(branch)

    async def get_hours(self, db: AsyncSession, principal: Principal | None, tenant_id: str, branch_id: str) -> schemas.OperatingHours:
        branch = await get_branch(db, tenant_id, branch_id)
        await _visible_facility(db, principal, tenant_id, branch.facility_id)
        return await self._hours(db, branch)

    async def _hours(self, db: AsyncSession, branch: Branch) -> schemas.OperatingHours:
        rows = await db.scalars(
            select(OperatingHoursWindow)
            .where(OperatingHoursWindow.branch_id == branch.id)
            .order_by(OperatingHoursWindow.weekday, OperatingHoursWindow.start_minute)
        )
        return schemas.OperatingHours(
            branch_id=branch.id,
            timezone=branch.timezone,
            windows=[
                schemas.TimeWindow(weekday=w.weekday, start=from_minutes(w.start_minute), end=from_minutes(w.end_minute))
                for w in rows
            ],
        )

    async def replace_hours(
        self, db: AsyncSession, principal: Principal, branch_id: str, body: schemas.OperatingHoursInput
    ) -> schemas.OperatingHours:
        branch = await get_branch(db, principal.tenant_id, branch_id)
        await require_facility_role(db, principal, branch.facility_id, ADMIN)
        await db.execute(delete(OperatingHoursWindow).where(OperatingHoursWindow.branch_id == branch.id))
        for window in body.windows:
            db.add(
                OperatingHoursWindow(
                    id=str(ULID()),
                    branch_id=branch.id,
                    weekday=window.weekday,
                    start_minute=to_minutes(window.start),
                    end_minute=to_minutes(window.end),
                )
            )
        # Provider rules are validated against these hours; dependants re-derive slots on this signal.
        provider_ids = (
            await db.scalars(
                select(Affiliation.provider_id).where(Affiliation.branch_id == branch.id, Affiliation.status == "active")
            )
        ).all()
        for provider_id in sorted(set(provider_ids)):
            await event_publisher.publish(
                db=db,
                event_type="catalog.availability_changed",
                tenant_id=branch.tenant_id,
                payload={
                    "provider_id": provider_id,
                    "branch_id": branch.id,
                    "change": "operating_hours_replaced",
                    "changed_at": utcnow().isoformat(),
                },
                actor=actor_of(principal),
            )
        await db.commit()
        return await self._hours(db, branch)

    # ── Staff ───────────────────────────────────────────────────────────────────────────────

    async def list_staff(self, db: AsyncSession, principal: Principal, facility_id: str) -> list[schemas.StaffMember]:
        facility = await get_facility(db, principal.tenant_id, facility_id)
        await require_facility_role(db, principal, facility.id, ADMIN)
        rows = list(await db.scalars(select(FacilityStaff).where(FacilityStaff.facility_id == facility.id).order_by(FacilityStaff.created_at)))
        names = await get_services().profiles(principal.tenant_id, [s.user_id for s in rows])
        return [_member_schema(s, names.get(s.user_id)) for s in rows]

    async def add_staff(
        self, db: AsyncSession, principal: Principal, facility_id: str, body: schemas.StaffMemberInput
    ) -> schemas.StaffMember:
        facility = await get_facility(db, principal.tenant_id, facility_id)
        await require_facility_role(db, principal, facility.id, ADMIN)
        member = FacilityStaff(facility_id=facility.id, user_id=body.user_id, role=body.role)
        db.add(member)
        try:
            await db.flush()
            await _stage_staff_event(db, facility, principal, user_id=body.user_id, role=body.role, change="added")
            await access_audit.record(
                db, tenant_id=facility.tenant_id, entity_type="facility", entity_id=facility.id, action="member_added",
                actor_id=principal.user_id, subject_user_id=body.user_id, detail={"role": body.role, "finance_access": False},
            )
            await db.commit()
        except IntegrityError as exc:
            await db.rollback()
            raise conflict("User already has a role at this facility") from exc
        await db.refresh(member)
        return _member_schema(member)

    async def update_staff(
        self, db: AsyncSession, principal: Principal, facility_id: str, user_id: str, body: schemas.StaffMemberPatch
    ) -> schemas.StaffMember:
        """Change a member's role and/or finance access. The facility always keeps a facility_admin."""
        facility = await get_facility(db, principal.tenant_id, facility_id, for_update=True)  # serialises admin changes
        await require_facility_role(db, principal, facility.id, ADMIN)
        member = await db.scalar(
            select(FacilityStaff).where(FacilityStaff.facility_id == facility.id, FacilityStaff.user_id == user_id).with_for_update()
        )
        if member is None:
            raise not_found("Staff member")
        changes = body.model_dump(exclude_unset=True, exclude_none=True)
        before = {"role": member.role, "finance_access": bool(member.finance_access)}
        new_role = changes.get("role", member.role)
        if member.role == "facility_admin" and new_role != "facility_admin":
            await _guard_last_admin(db, facility.id)
        member.role = new_role
        if "finance_access" in changes:
            member.finance_access = bool(changes["finance_access"])
        after = {"role": member.role, "finance_access": bool(member.finance_access)}
        if after != before:
            member.updated_at = utcnow()
            if after["role"] != before["role"]:
                # "added" with the new role: consumers upsert the member's role (no separate change kind).
                await _stage_staff_event(db, facility, principal, user_id=user_id, role=member.role, change="added")
            await access_audit.record(
                db, tenant_id=facility.tenant_id, entity_type="facility", entity_id=facility.id, action="member_updated",
                actor_id=principal.user_id, subject_user_id=user_id, detail={"from": before, "to": after},
            )
        await db.commit()
        await db.refresh(member)
        names = await get_services().profiles(principal.tenant_id, [member.user_id])
        return _member_schema(member, names.get(member.user_id))

    async def remove_staff(self, db: AsyncSession, principal: Principal, facility_id: str, user_id: str) -> None:
        facility = await get_facility(db, principal.tenant_id, facility_id, for_update=True)
        await require_facility_role(db, principal, facility.id, ADMIN)
        member = await db.get(FacilityStaff, (facility.id, user_id))
        if member is None:
            raise not_found("Staff member")
        if member.role == "facility_admin":
            await _guard_last_admin(db, facility.id)
        await db.delete(member)
        await _stage_staff_event(db, facility, principal, user_id=user_id, role=member.role, change="removed")
        await access_audit.record(
            db, tenant_id=facility.tenant_id, entity_type="facility", entity_id=facility.id, action="member_removed",
            actor_id=principal.user_id, subject_user_id=user_id, detail={"role": member.role},
        )
        await db.commit()

    async def access_history(self, db: AsyncSession, principal: Principal, facility_id: str) -> list[access_audit.AccessAuditView]:
        facility = await get_facility(db, principal.tenant_id, facility_id)
        await require_facility_role(db, principal, facility.id, ADMIN)
        return await access_audit.history(db, facility.tenant_id, "facility", facility.id)

    async def finance_allowed(self, db: AsyncSession, tenant_id: str, facility_id: str, user_id: str) -> bool:
        member = await db.scalar(
            select(FacilityStaff)
            .join(Facility, Facility.id == FacilityStaff.facility_id)
            .where(FacilityStaff.facility_id == facility_id, FacilityStaff.user_id == user_id, Facility.tenant_id == tenant_id)
        )
        return member is not None and can_view_finance(member.role, member.finance_access)

    # ── Invitations ─────────────────────────────────────────────────────────────────────────

    async def invite(self, db: AsyncSession, principal: Principal, facility_id: str, body: schemas.InvitationInput) -> schemas.Invitation:
        facility = await get_facility(db, principal.tenant_id, facility_id)
        await require_facility_role(db, principal, facility.id, ADMIN)
        email = body.email.strip().lower()
        now = utcnow()
        # An expired invitation no longer blocks inviting the same address again.
        await db.execute(
            update(FacilityInvitation)
            .where(
                FacilityInvitation.facility_id == facility.id,
                FacilityInvitation.email == email,
                FacilityInvitation.status == "pending",
                FacilityInvitation.expires_at <= now,
            )
            .values(status="revoked", revoked_at=now)
        )
        token = secrets.token_urlsafe(32)
        inv = FacilityInvitation(
            id=str(ULID()),
            tenant_id=facility.tenant_id,
            facility_id=facility.id,
            email=email,
            role=body.role,
            finance_access=body.finance_access,
            token_hash=_token_hash(token),
            invited_by=principal.user_id,
            expires_at=now + timedelta(days=INVITATION_DAYS),
        )
        db.add(inv)
        try:
            await db.flush()
        except IntegrityError as exc:
            await db.rollback()
            raise conflict("This e-mail already has a pending invitation to this facility") from exc
        await access_audit.record(
            db, tenant_id=facility.tenant_id, entity_type="facility", entity_id=facility.id, action="invitation_created",
            actor_id=principal.user_id, invitation_id=inv.id, detail={"role": inv.role, "finance_access": inv.finance_access},
        )
        await db.commit()
        await db.refresh(inv)
        sent = False
        if not facility.is_test:  # test facilities send nothing
            sent = await get_services().send_invitation(
                tenant_id=facility.tenant_id, email=inv.email, facility_name=facility.name, role=inv.role,
                token=token, invitation_id=inv.id, locale=body.locale,
            )
        result = _invitation_schema(inv, token=token)
        result.email_sent = sent
        return result

    async def list_invitations(self, db: AsyncSession, principal: Principal, facility_id: str) -> list[schemas.Invitation]:
        facility = await get_facility(db, principal.tenant_id, facility_id)
        await require_facility_role(db, principal, facility.id, ADMIN)
        rows = await db.scalars(
            select(FacilityInvitation).where(FacilityInvitation.facility_id == facility.id).order_by(FacilityInvitation.created_at.desc()).limit(100)
        )
        return [_invitation_schema(i) for i in rows]

    async def revoke_invitation(self, db: AsyncSession, principal: Principal, facility_id: str, invitation_id: str) -> None:
        facility = await get_facility(db, principal.tenant_id, facility_id)
        await require_facility_role(db, principal, facility.id, ADMIN)
        inv = await db.scalar(select(FacilityInvitation).where(FacilityInvitation.id == invitation_id).with_for_update())
        if inv is None or inv.facility_id != facility.id:
            raise not_found("Invitation")
        if inv.status == "pending":
            inv.status, inv.revoked_by, inv.revoked_at = "revoked", principal.user_id, utcnow()
            await access_audit.record(
                db, tenant_id=facility.tenant_id, entity_type="facility", entity_id=facility.id, action="invitation_revoked",
                actor_id=principal.user_id, invitation_id=inv.id, detail={"role": inv.role},
            )
            await db.commit()

    async def _by_token(self, db: AsyncSession, tenant_id: str, token: str, *, for_update: bool = False) -> tuple[FacilityInvitation, Facility]:
        stmt = select(FacilityInvitation).where(FacilityInvitation.token_hash == _token_hash(token), FacilityInvitation.tenant_id == tenant_id)
        if for_update:
            stmt = stmt.with_for_update()
        inv = await db.scalar(stmt)
        facility = await db.get(Facility, inv.facility_id) if inv else None
        if inv is None or facility is None:
            raise not_found("Invitation")
        return inv, facility

    async def preview_invitation(self, db: AsyncSession, principal: Principal, token: str) -> schemas.InvitationPreview:
        inv, facility = await self._by_token(db, principal.tenant_id, token)
        status = "expired" if inv.status == "pending" and inv.expires_at < utcnow() else inv.status
        return schemas.InvitationPreview(
            facility_id=facility.id, facility_name=facility.name, facility_type=facility.type, email=inv.email, role=inv.role,
            finance_access=bool(inv.finance_access), status=status,
        )

    async def accept_invitation(self, db: AsyncSession, principal: Principal, token: str) -> schemas.StaffMember:
        """Join with the invited role and finance access. Single use; the account must sign in with the
        invited e-mail and have verified it. An existing member keeps their current access."""
        inv, facility = await self._by_token(db, principal.tenant_id, token, for_update=True)
        if inv.status != "pending" or inv.expires_at < utcnow():
            raise conflict("This invitation is no longer valid")
        await access_audit.require_invited_account(principal, inv.email)
        member = await db.get(FacilityStaff, (facility.id, principal.user_id))
        if member is None:
            member = FacilityStaff(facility_id=facility.id, user_id=principal.user_id, role=inv.role, finance_access=bool(inv.finance_access))
            db.add(member)
            await _stage_staff_event(db, facility, principal, user_id=principal.user_id, role=inv.role, change="added")
        inv.status, inv.accepted_by, inv.accepted_at = "accepted", principal.user_id, utcnow()
        await access_audit.record(
            db, tenant_id=facility.tenant_id, entity_type="facility", entity_id=facility.id, action="invitation_accepted",
            actor_id=principal.user_id, subject_user_id=principal.user_id, invitation_id=inv.id,
            detail={"role": member.role, "finance_access": bool(member.finance_access)},
        )
        await db.commit()
        await db.refresh(member)
        return _member_schema(member)


async def _guard_last_admin(db: AsyncSession, facility_id: str) -> None:
    admins = await db.scalar(
        select(func.count()).select_from(FacilityStaff).where(FacilityStaff.facility_id == facility_id, FacilityStaff.role == "facility_admin")
    )
    if (admins or 0) <= 1:
        raise conflict("A facility must keep at least one facility_admin")


def _member_schema(member: FacilityStaff, person: dict | None = None) -> schemas.StaffMember:
    person = person or {}
    return schemas.StaffMember(
        facility_id=member.facility_id,
        user_id=member.user_id,
        role=member.role,  # type: ignore[arg-type]
        created_at=member.created_at,
        finance_access=bool(member.finance_access),
        can_view_finance=can_view_finance(member.role, member.finance_access),
        updated_at=member.updated_at,
        full_name=person.get("full_name"),
        email=person.get("email"),
        username=person.get("username"),
    )


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _invitation_schema(inv: FacilityInvitation, *, token: str | None = None) -> schemas.Invitation:
    return schemas.Invitation(
        id=inv.id, facility_id=inv.facility_id, email=inv.email, role=inv.role, finance_access=bool(inv.finance_access),
        status=inv.status, created_at=inv.created_at, expires_at=inv.expires_at, accepted_at=inv.accepted_at,
        revoked_at=inv.revoked_at, token=token,
    )


facility_service = FacilityService()
