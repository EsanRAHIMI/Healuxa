"""Commission agreements between a doctor (provider) and a business (facility).

The patient pays the listed service price. Healuxa keeps a fixed commission (payment-service setting,
10% by default) and the rest is split between the business and the doctor by the agreed
``business_share_bps`` (basis points of that remainder). Either side proposes a share; only the other
side can accept or decline it, and the proposer can withdraw it while it is pending. A new proposal
replaces a pending one (``superseded``). Every proposal and decision stays in the history, visible to
both sides and to Healuxa staff. Without an accepted agreement payment-service splits the remainder in
proportion to the service's professional and facility fees.
"""

from __future__ import annotations

from typing import Literal

from healuxa_py_common.middleware.auth import Principal
from pydantic import BaseModel, Field
from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession
from ulid import ULID

from provider_service.domain.access import conflict, facility_role, forbidden, is_facility_staff, not_found, unprocessable
from provider_service.domain.providers import utcnow
from provider_service.clients.services import get_services
from provider_service.infra.models import Affiliation, CommissionProposal, Facility, FacilityStaff, PlatformFeeChange, Provider

Side = Literal["facility", "provider"]
FACILITY_ROLES = ("facility_admin", "billing")
#: only the super admin holds it (identity-service ADMIN_PERMISSIONS)
FEE_PERMISSION = "commission:manage"
MAX_PLATFORM_FEE_BPS = 5000


class ProposalInput(BaseModel):
    model_config = {"extra": "forbid"}

    facility_id: str = Field(min_length=10, max_length=36)
    provider_id: str = Field(min_length=10, max_length=36)
    business_share_bps: int = Field(ge=0, le=10000)
    note: str | None = Field(default=None, max_length=1000)
    #: which side the caller proposes for, when they act for both
    as_side: Side | None = None


class Decision(BaseModel):
    model_config = {"extra": "forbid"}

    note: str | None = Field(default=None, max_length=1000)


class Proposal(BaseModel):
    id: str
    facility_id: str
    provider_id: str
    business_share_bps: int
    proposed_by_side: Side
    proposed_by: str
    note: str | None
    status: Literal["pending", "accepted", "declined", "withdrawn", "superseded"]
    decided_by: str | None
    decided_at: str | None
    decision_note: str | None
    created_at: str


class Agreement(BaseModel):
    """One doctor–business pair: the agreed share, any pending proposal and the full history."""

    facility_id: str
    facility_name: str
    provider_id: str
    provider_name: str
    business_share_bps: int | None
    agreed_at: str | None
    pending: Proposal | None
    history: list[Proposal]
    #: Healuxa's commission for this business set by the super admin; None = platform default
    platform_fee_bps: int | None = None
    #: sides the caller acts for in this pair
    my_sides: list[Side]


def _view(p: CommissionProposal) -> Proposal:
    return Proposal(
        id=p.id,
        facility_id=p.facility_id,
        provider_id=p.provider_id,
        business_share_bps=p.business_share_bps,
        proposed_by_side=p.proposed_by_side,
        proposed_by=p.proposed_by,
        note=p.note,
        status=p.status,
        decided_by=p.decided_by,
        decided_at=p.decided_at.isoformat() if p.decided_at else None,
        decision_note=p.decision_note,
        created_at=p.created_at.isoformat(),
    )


async def _sides(db: AsyncSession, principal: Principal, facility_id: str, provider: Provider) -> list[Side]:
    sides: list[Side] = []
    if await facility_role(db, principal, facility_id) in FACILITY_ROLES:
        sides.append("facility")
    if provider.user_id and provider.user_id == principal.user_id:
        sides.append("provider")
    return sides


async def _pair(db: AsyncSession, tenant_id: str, facility_id: str, provider_id: str) -> tuple[Facility, Provider]:
    facility = await db.get(Facility, facility_id)
    provider = await db.get(Provider, provider_id)
    if facility is None or provider is None or facility.tenant_id != tenant_id or provider.tenant_id != tenant_id:
        raise not_found("Facility or provider")
    linked = await db.scalar(
        select(Affiliation.id).where(Affiliation.facility_id == facility_id, Affiliation.provider_id == provider_id).limit(1)
    )
    if linked is None:
        raise unprocessable("The doctor is not affiliated with this business", "provider_id")
    return facility, provider


async def _agreement(db: AsyncSession, principal: Principal, facility: Facility, provider: Provider) -> Agreement:
    rows = list(
        await db.scalars(
            select(CommissionProposal)
            .where(CommissionProposal.facility_id == facility.id, CommissionProposal.provider_id == provider.id)
            .order_by(CommissionProposal.created_at.desc(), CommissionProposal.id.desc())
        )
    )
    accepted = next((r for r in rows if r.status == "accepted"), None)
    pending = next((r for r in rows if r.status == "pending"), None)
    return Agreement(
        facility_id=facility.id,
        facility_name=facility.name,
        provider_id=provider.id,
        provider_name=provider.display_name,
        business_share_bps=accepted.business_share_bps if accepted else None,
        agreed_at=accepted.decided_at.isoformat() if accepted and accepted.decided_at else None,
        pending=_view(pending) if pending else None,
        history=[_view(r) for r in rows],
        platform_fee_bps=facility.platform_fee_bps,
        my_sides=await _sides(db, principal, facility.id, provider),
    )


async def list_agreements(
    db: AsyncSession, principal: Principal, *, facility_id: str | None, provider_id: str | None
) -> list[Agreement]:
    """Pairs of a business (its admins/billing) or of a doctor (its owner); Healuxa staff see any."""
    if not facility_id and not provider_id:
        raise unprocessable("facility_id or provider_id is required", "facility_id")
    staff = is_facility_staff(principal)
    if facility_id and not staff and await facility_role(db, principal, facility_id) not in FACILITY_ROLES:
        raise forbidden("Only the business's admins or billing staff can see its commissions")
    if provider_id and not facility_id and not staff:
        provider = await db.get(Provider, provider_id)
        if provider is None or provider.user_id != principal.user_id:
            raise forbidden("Only the doctor can see their commissions")
    query = select(Affiliation.facility_id, Affiliation.provider_id).where(Affiliation.tenant_id == principal.tenant_id).distinct()
    if facility_id:
        query = query.where(Affiliation.facility_id == facility_id)
    if provider_id:
        query = query.where(Affiliation.provider_id == provider_id)
    out: list[Agreement] = []
    for fid, pid in (await db.execute(query)).all():
        facility, provider = await db.get(Facility, fid), await db.get(Provider, pid)
        if facility and provider:
            out.append(await _agreement(db, principal, facility, provider))
    out.sort(key=lambda a: (a.facility_name, a.provider_name))
    return out


async def propose(db: AsyncSession, principal: Principal, body: ProposalInput) -> Agreement:
    facility, provider = await _pair(db, principal.tenant_id, body.facility_id, body.provider_id)
    sides = await _sides(db, principal, facility.id, provider)
    if not sides:
        raise forbidden("Only the business's admins or billing staff, or the doctor, can propose")
    side: Side = body.as_side or sides[0]
    if side not in sides:
        raise forbidden(f"You do not act for the {side} side")
    if len(sides) == 2:
        raise conflict("You act for both sides; ask the other party to agree instead")
    pending = await db.scalar(
        select(CommissionProposal)
        .where(CommissionProposal.facility_id == facility.id, CommissionProposal.provider_id == provider.id, CommissionProposal.status == "pending")
        .with_for_update()
    )
    if pending is not None:
        pending.status = "superseded"
        pending.decided_by, pending.decided_at = principal.user_id, utcnow()
        await db.flush()
    proposal = CommissionProposal(
        id=str(ULID()),
        tenant_id=principal.tenant_id,
        facility_id=facility.id,
        provider_id=provider.id,
        business_share_bps=body.business_share_bps,
        proposed_by_side=side,
        proposed_by=principal.user_id,
        note=(body.note or "").strip() or None,
    )
    db.add(proposal)
    await db.commit()
    await _notify(db, proposal, facility, provider, to_side="provider" if side == "facility" else "facility", template="commission.proposed")
    return await _agreement(db, principal, facility, provider)


async def decide(db: AsyncSession, principal: Principal, proposal_id: str, action: Literal["accept", "decline", "withdraw"], body: Decision) -> Agreement:
    proposal = await db.scalar(select(CommissionProposal).where(CommissionProposal.id == proposal_id).with_for_update())
    if proposal is None or proposal.tenant_id != principal.tenant_id:
        raise not_found("Proposal")
    facility, provider = await db.get(Facility, proposal.facility_id), await db.get(Provider, proposal.provider_id)
    if proposal.status != "pending":
        raise conflict(f"This proposal is already {proposal.status}")
    sides = await _sides(db, principal, facility.id, provider)
    other: Side = "provider" if proposal.proposed_by_side == "facility" else "facility"
    if action == "withdraw":
        if proposal.proposed_by_side not in sides:
            raise forbidden("Only the proposing side can withdraw")
        proposal.status = "withdrawn"
    else:
        if other not in sides:
            raise forbidden("Only the other side can accept or decline")
        proposal.status = "accepted" if action == "accept" else "declined"
    proposal.decided_by, proposal.decided_at = principal.user_id, utcnow()
    proposal.decision_note = (body.note or "").strip() or None
    await db.commit()
    if proposal.status in ("accepted", "declined"):
        await _notify(db, proposal, facility, provider, to_side=proposal.proposed_by_side, template="commission.answered")
    return await _agreement(db, principal, facility, provider)


async def agreed_share(db: AsyncSession, tenant_id: str, facility_id: str, provider_id: str) -> tuple[int | None, str | None]:
    """The accepted business share for the pair (for payment-service), or (None, None)."""
    row = await db.scalar(
        select(CommissionProposal)
        .where(
            and_(
                CommissionProposal.tenant_id == tenant_id,
                CommissionProposal.facility_id == facility_id,
                CommissionProposal.provider_id == provider_id,
                CommissionProposal.status == "accepted",
            )
        )
        .order_by(CommissionProposal.decided_at.desc())
        .limit(1)
    )
    return (row.business_share_bps, row.id) if row else (None, None)


async def business_platform_fee(db: AsyncSession, tenant_id: str, facility_id: str) -> int | None:
    """The business's own Healuxa commission rate (for payment-service), or None for the platform default."""
    return await db.scalar(select(Facility.platform_fee_bps).where(Facility.id == facility_id, Facility.tenant_id == tenant_id))


class PlatformFeeInput(BaseModel):
    model_config = {"extra": "forbid"}

    #: basis points (1000 = 10%); null returns the business to the platform default
    platform_fee_bps: int | None = Field(ge=0, le=MAX_PLATFORM_FEE_BPS)
    note: str | None = Field(default=None, max_length=1000)


class PlatformFeeChangeView(BaseModel):
    id: str
    old_bps: int | None
    new_bps: int | None
    changed_by: str
    note: str | None
    created_at: str


class BusinessPlatformFee(BaseModel):
    facility_id: str
    facility_name: str
    type: str
    city: str | None
    verification_status: str
    is_test: bool
    platform_fee_bps: int | None
    history: list[PlatformFeeChangeView]


async def _fee_view(db: AsyncSession, facility: Facility, *, with_history: bool) -> BusinessPlatformFee:
    history: list[PlatformFeeChangeView] = []
    if with_history:
        rows = await db.scalars(
            select(PlatformFeeChange)
            .where(PlatformFeeChange.facility_id == facility.id)
            .order_by(PlatformFeeChange.created_at.desc(), PlatformFeeChange.id.desc())
        )
        history = [
            PlatformFeeChangeView(
                id=r.id, old_bps=r.old_bps, new_bps=r.new_bps, changed_by=r.changed_by, note=r.note, created_at=r.created_at.isoformat()
            )
            for r in rows
        ]
    return BusinessPlatformFee(
        facility_id=facility.id,
        facility_name=facility.name,
        type=facility.type,
        city=facility.city,
        verification_status=facility.verification_status,
        is_test=bool(facility.is_test),
        platform_fee_bps=facility.platform_fee_bps,
        history=history,
    )


async def list_platform_fees(db: AsyncSession, principal: Principal, *, q: str | None, limit: int, offset: int) -> tuple[list[BusinessPlatformFee], bool]:
    stmt = select(Facility).where(Facility.tenant_id == principal.tenant_id)
    if q:
        stmt = stmt.where(Facility.name.ilike(f"%{q.replace('%', '').replace('_', '')}%"))
    rows = list(await db.scalars(stmt.order_by(Facility.name, Facility.id).offset(offset).limit(limit + 1)))
    return [await _fee_view(db, f, with_history=False) for f in rows[:limit]], len(rows) > limit


async def get_platform_fee(db: AsyncSession, principal: Principal, facility_id: str) -> BusinessPlatformFee:
    facility = await db.get(Facility, facility_id)
    if facility is None or facility.tenant_id != principal.tenant_id:
        raise not_found("Facility")
    return await _fee_view(db, facility, with_history=True)


async def set_platform_fee(db: AsyncSession, principal: Principal, facility_id: str, body: PlatformFeeInput) -> BusinessPlatformFee:
    """Super admin only: set (or clear) the business's Healuxa commission. Applies to new quotes only."""
    facility = await db.scalar(select(Facility).where(Facility.id == facility_id).with_for_update())
    if facility is None or facility.tenant_id != principal.tenant_id:
        raise not_found("Facility")
    if facility.platform_fee_bps != body.platform_fee_bps:
        db.add(
            PlatformFeeChange(
                id=str(ULID()),
                tenant_id=facility.tenant_id,
                facility_id=facility.id,
                old_bps=facility.platform_fee_bps,
                new_bps=body.platform_fee_bps,
                changed_by=principal.user_id,
                note=(body.note or "").strip() or None,
            )
        )
        facility.platform_fee_bps = body.platform_fee_bps
        await db.commit()
    return await _fee_view(db, facility, with_history=True)


async def _notify(db: AsyncSession, proposal: CommissionProposal, facility: Facility, provider: Provider, *, to_side: Side, template: str) -> None:
    """Tell the other side (best effort; the history in the portal is the record). Test businesses send nothing."""
    if facility.is_test:
        return
    if to_side == "provider":
        recipients = [provider.user_id] if provider.user_id else []
    else:
        recipients = list(
            await db.scalars(select(FacilityStaff.user_id).where(FacilityStaff.facility_id == facility.id, FacilityStaff.role.in_(FACILITY_ROLES)))
        )
    data = {"facility": facility.name[:120], "provider": provider.display_name[:120], "share": f"{proposal.business_share_bps / 100:g}%"}
    if template == "commission.answered":
        data["outcome"] = proposal.status
    await get_services().notify_users(
        tenant_id=proposal.tenant_id, user_ids=recipients, template=template, data=data, key=f"commission-{proposal.id}-{proposal.status}"
    )
