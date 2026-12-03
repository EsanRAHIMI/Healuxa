"""Commission agreements between doctors and businesses (provider.openapi.yaml v3.9)."""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Path, Query
from healuxa_py_common.middleware.auth import Principal
from sqlalchemy.ext.asyncio import AsyncSession

from provider_service.api.deps import get_db, require_permission
from provider_service.api.internal import require_service
from provider_service.domain import commissions

router = APIRouter(tags=["commissions"])

Db = Annotated[AsyncSession, Depends(get_db)]
Member = Annotated[Principal, Depends(require_permission("providers:onboard"))]
Service = Annotated[Principal, Depends(require_service)]
SuperAdmin = Annotated[Principal, Depends(require_permission(commissions.FEE_PERMISSION))]
Id = Annotated[str, Path(pattern=r"^[A-Za-z0-9-]{10,36}$")]


@router.get("/v1/commissions")
async def list_commissions(
    db: Db,
    principal: Member,
    facility_id: Annotated[str | None, Query(max_length=36)] = None,
    provider_id: Annotated[str | None, Query(max_length=36)] = None,
) -> dict:
    """Agreements of a business or a doctor: agreed share, pending proposal and full history."""
    data = await commissions.list_agreements(db, principal, facility_id=facility_id, provider_id=provider_id)
    return {"data": [a.model_dump() for a in data]}


@router.post("/v1/commissions/proposals", status_code=201)
async def propose_commission(db: Db, principal: Member, body: commissions.ProposalInput) -> commissions.Agreement:
    """Propose the business's share (basis points of what remains after Healuxa's commission)."""
    return await commissions.propose(db, principal, body)


@router.post("/v1/commissions/proposals/{proposal_id}/{action}")
async def decide_commission(
    db: Db, principal: Member, proposal_id: Id, action: Literal["accept", "decline", "withdraw"], body: commissions.Decision
) -> commissions.Agreement:
    """The other side accepts or declines; the proposing side may withdraw while it is pending."""
    return await commissions.decide(db, principal, proposal_id, action, body)


@router.get("/v1/internal/commissions/agreed")
async def agreed_commission(
    db: Db,
    principal: Service,
    tenant_id: Annotated[str, Query(max_length=64)],
    facility_id: Annotated[str, Query(max_length=36)],
    provider_id: Annotated[str, Query(max_length=36)],
) -> dict:
    """For payment-service: the accepted business share for a pair (or null) and the business's own
    Healuxa commission rate (or null for the platform default)."""
    share, proposal_id = await commissions.agreed_share(db, tenant_id, facility_id, provider_id)
    fee = await commissions.business_platform_fee(db, tenant_id, facility_id)
    return {"business_share_bps": share, "proposal_id": proposal_id, "platform_fee_bps": fee}


@router.get("/v1/admin/platform-fees")
async def list_platform_fees(
    db: Db,
    principal: SuperAdmin,
    q: Annotated[str | None, Query(max_length=100)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0, le=100000)] = 0,
) -> dict:
    """Super admin: every business with its Healuxa commission (null = platform default)."""
    data, has_more = await commissions.list_platform_fees(db, principal, q=q, limit=limit, offset=offset)
    return {"data": [d.model_dump() for d in data], "has_more": has_more}


@router.get("/v1/admin/facilities/{facility_id}/platform-fee")
async def get_platform_fee(db: Db, principal: SuperAdmin, facility_id: Id) -> commissions.BusinessPlatformFee:
    """Super admin: a business's Healuxa commission and every change to it."""
    return await commissions.get_platform_fee(db, principal, facility_id)


@router.put("/v1/admin/facilities/{facility_id}/platform-fee")
async def set_platform_fee(db: Db, principal: SuperAdmin, facility_id: Id, body: commissions.PlatformFeeInput) -> commissions.BusinessPlatformFee:
    """Super admin: set the business's Healuxa commission (basis points), or null for the default."""
    return await commissions.set_platform_fee(db, principal, facility_id, body)
