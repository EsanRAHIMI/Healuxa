"""Staff-only verification queues (provider.openapi.yaml v3.5 `admin` tag).

Read-only, permission-gated, tenant-scoped and cursor-paginated (oldest first, so queues are FIFO).
Decisions still go through the existing review / status endpoints.
"""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Path, Query, Response
from healuxa_py_common.middleware.auth import Principal
from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from provider_service.api.deps import get_db, require_permission
from provider_service.domain import admin_hub, provider_accounts, schemas
from provider_service.domain.facilities import facility_schema
from provider_service.domain.pagination import decode_cursor, encode_cursor
from provider_service.domain.providers import credential_schema, to_schema
from provider_service.infra.models import Credential, Facility, Provider

router = APIRouter(prefix="/v1/admin", tags=["admin"])

Db = Annotated[AsyncSession, Depends(get_db)]
ProviderVerifier = Annotated[Principal, Depends(require_permission("providers:verify"))]
FacilityVerifier = Annotated[Principal, Depends(require_permission("facilities:verify"))]
Limit = Annotated[int, Query(ge=1, le=100)]


def _page(model, stmt, cursor: str | None, limit: int):
    if cursor:
        created_at, last_id = decode_cursor(cursor)
        stmt = stmt.where(or_(model.created_at > created_at, and_(model.created_at == created_at, model.id > last_id)))
    return stmt.order_by(model.created_at, model.id).limit(limit + 1)


def _split(rows: list, limit: int) -> tuple[list, str | None, bool]:
    has_more = len(rows) > limit
    rows = rows[:limit]
    next_cursor = encode_cursor(created_at=rows[-1].created_at, resource_id=rows[-1].id) if has_more else None
    return rows, next_cursor, has_more


@router.get("/providers")
async def list_admin_providers(
    db: Db,
    principal: ProviderVerifier,
    status: schemas.ProviderStatus | None = None,
    verification_status: schemas.VerificationStatus | None = None,
    limit: Limit = 20,
    cursor: str | None = None,
) -> dict:
    stmt = select(Provider).where(Provider.tenant_id == principal.tenant_id)
    if status:
        stmt = stmt.where(Provider.status == status)
    if verification_status:
        stmt = stmt.where(Provider.verification_status == verification_status)
    rows, next_cursor, has_more = _split(list((await db.scalars(_page(Provider, stmt, cursor, limit))).all()), limit)
    return {
        "data": [(await to_schema(db, p, private=True)).model_dump(mode="json") for p in rows],
        "page": {"next_cursor": next_cursor, "limit": limit, "has_more": has_more},
    }


@router.get("/credentials")
async def list_admin_credentials(
    db: Db,
    principal: ProviderVerifier,
    status: Literal["submitted", "verified", "rejected"] | None = "submitted",
    provider_id: str | None = Query(default=None, max_length=36),
    limit: Limit = 20,
    cursor: str | None = None,
) -> dict:
    stmt = select(Credential).where(Credential.tenant_id == principal.tenant_id)
    if status:
        stmt = stmt.where(Credential.status == status)
    if provider_id:
        stmt = stmt.where(Credential.provider_id == provider_id)
    rows, next_cursor, has_more = _split(list((await db.scalars(_page(Credential, stmt, cursor, limit))).all()), limit)
    return {
        "data": [
            {**credential_schema(c).model_dump(mode="json"), "submitted_at": c.created_at.isoformat()} for c in rows
        ],
        "page": {"next_cursor": next_cursor, "limit": limit, "has_more": has_more},
    }


@router.get("/facilities")
async def list_admin_facilities(
    db: Db,
    principal: FacilityVerifier,
    status: schemas.ProviderStatus | None = None,
    verification_status: schemas.VerificationStatus | None = None,
    limit: Limit = 20,
    cursor: str | None = None,
) -> dict:
    stmt = select(Facility).where(Facility.tenant_id == principal.tenant_id)
    if status:
        stmt = stmt.where(Facility.status == status)
    if verification_status:
        stmt = stmt.where(Facility.verification_status == verification_status)
    rows, next_cursor, has_more = _split(list((await db.scalars(_page(Facility, stmt, cursor, limit))).all()), limit)
    return {
        "data": [facility_schema(f, private=True).model_dump(mode="json") for f in rows],
        "page": {"next_cursor": next_cursor, "limit": limit, "has_more": has_more},
    }


# ---------------------------------------------------------------- admin hub (v3.14)

Group = Literal["attention", "live", "inactive", "all"]
Offset = Annotated[int, Query(ge=0, le=100000)]
HubId = Annotated[str, Path(pattern=r"^[A-Za-z0-9-]{10,36}$")]


@router.get("/hub/providers")
async def hub_providers(
    db: Db, principal: ProviderVerifier, q: Annotated[str | None, Query(max_length=100)] = None, group: Group = "all", limit: Limit = 25, offset: Offset = 0
) -> dict:
    """Doctors with a one-line summary and what (if anything) blocks them from being live."""
    rows, has_more = await admin_hub.list_providers(db, principal, q=q, group=group, limit=limit, offset=offset)
    return {"data": [r.model_dump() for r in rows], "has_more": has_more}


@router.get("/hub/providers/{provider_id}")
async def hub_provider(db: Db, principal: ProviderVerifier, provider_id: HubId) -> admin_hub.ProviderRow:
    """One doctor's row: status, licence, businesses, owner account and pending claim invitation."""
    return await admin_hub.provider_row(db, principal, provider_id)


@router.get("/hub/facilities")
async def hub_facilities(
    db: Db, principal: FacilityVerifier, q: Annotated[str | None, Query(max_length=100)] = None, group: Group = "all", limit: Limit = 25, offset: Offset = 0
) -> dict:
    """Businesses with counts (branches, staff, doctors), commission rate and what they wait for."""
    rows, has_more = await admin_hub.list_facilities(db, principal, q=q, group=group, limit=limit, offset=offset)
    return {"data": [r.model_dump() for r in rows], "has_more": has_more}


@router.post("/providers/{provider_id}/approve")
async def approve_provider(db: Db, principal: ProviderVerifier, provider_id: HubId, body: admin_hub.ProviderApproval) -> admin_hub.ProviderRow:
    """Verify the licence (waiting, or the one the reviewer checked) and make the doctor live."""
    return await admin_hub.approve_provider(db, principal, provider_id, body)


@router.post("/providers/{provider_id}/reject")
async def reject_provider(db: Db, principal: ProviderVerifier, provider_id: HubId, body: admin_hub.ProviderRejection) -> admin_hub.ProviderRow:
    return await admin_hub.reject_provider(db, principal, provider_id, body)


@router.post("/facilities/{facility_id}/decision")
async def decide_facility(db: Db, principal: FacilityVerifier, facility_id: HubId, body: admin_hub.FacilityDecision) -> admin_hub.FacilityRow:
    """Approve (verify and publish), reject or ask for changes — at any point before verification."""
    return await admin_hub.decide_facility(db, principal, facility_id, body)


@router.get("/facilities/{facility_id}/overview")
async def facility_overview(db: Db, principal: FacilityVerifier, facility_id: HubId) -> admin_hub.FacilityOverview:
    """One business on one page: profile, branches, staff with names, doctors, commission history."""
    return await admin_hub.facility_overview(db, principal, facility_id)


# ---------------------------------------------------------------- doctor accounts (v3.15)


@router.post("/providers/{provider_id}/claim-invitation", status_code=201)
async def invite_provider_owner(
    db: Db, principal: ProviderVerifier, provider_id: HubId, body: provider_accounts.ClaimInvitationInput
) -> provider_accounts.ClaimInvitation:
    """Invite the doctor's e-mail to own the profile: a claim when it has no owner, a handover otherwise
    (replaces a pending invitation)."""
    return await provider_accounts.invite(db, principal, provider_id, body)


@router.delete("/providers/{provider_id}/claim-invitation", status_code=204)
async def revoke_provider_owner_invitation(db: Db, principal: ProviderVerifier, provider_id: HubId) -> Response:
    await provider_accounts.revoke(db, principal, provider_id)
    return Response(status_code=204)
