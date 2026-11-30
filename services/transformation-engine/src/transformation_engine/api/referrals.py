"""Referrals between the providers and facilities of a journey (transformation.openapi.yaml)."""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Header, Query, status
from healuxa_py_common.middleware.auth import Principal
from sqlalchemy.ext.asyncio import AsyncSession

from transformation_engine.api.deps import get_db, require_journey_permission
from transformation_engine.clients.organisations import OrganisationDirectory, get_directory
from transformation_engine.clients.records import GrantDirectory, get_grant_directory
from transformation_engine.domain.idempotency import validate_idempotency_key
from transformation_engine.domain.referrals import ReferralService
from transformation_engine.domain.schemas import (
    CustomerDecision,
    RecipientDecision,
    Referral,
    ReferralCancel,
    ReferralCreate,
    ReferralList,
    ReferralShare,
    ReferralSummary,
)

router = APIRouter(prefix="/v1/referrals", tags=["referrals"])

READ = "referrals:read"
WRITE = "referrals:write"
IdempotencyKey = Annotated[str | None, Header(alias="Idempotency-Key")]
Id = Annotated[str, Query(min_length=10, max_length=36, pattern=r"^[0-9A-Za-z-]+$")]


def get_referral_service(
    directory: OrganisationDirectory = Depends(get_directory),
    grants: GrantDirectory = Depends(get_grant_directory),
) -> ReferralService:
    return ReferralService(directory, grants)


Service = Annotated[ReferralService, Depends(get_referral_service)]
Db = Annotated[AsyncSession, Depends(get_db)]


@router.post("", status_code=status.HTTP_201_CREATED, response_model=Referral, operation_id="createReferral")
async def create_referral(
    body: ReferralCreate,
    db: Db,
    service: Service,
    idempotency_key: IdempotencyKey = None,
    principal: Principal = Depends(require_journey_permission(WRITE)),
) -> Referral:
    validate_idempotency_key(idempotency_key)
    return await service.create(db, principal, body, idempotency_key=idempotency_key)


@router.get("", response_model=ReferralList, operation_id="listReferrals")
async def list_referrals(
    db: Db,
    service: Service,
    principal: Principal = Depends(require_journey_permission(READ)),
    view: Literal["customer", "incoming", "outgoing", "all"] = "customer",
    state: Literal["open", "all"] = "all",
    provider_id: Id | None = None,
    facility_id: Id | None = None,
    journey_id: Annotated[str | None, Query(min_length=26, max_length=26)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    cursor: Annotated[str | None, Query(max_length=512)] = None,
) -> ReferralList:
    return await service.list(
        db,
        principal,
        view=view,
        open_only=state == "open",
        provider_id=provider_id,
        facility_id=facility_id,
        journey_id=journey_id,
        limit=limit,
        cursor=cursor,
    )


@router.get("/summary", response_model=ReferralSummary, operation_id="getReferralSummary")
async def referral_summary(
    db: Db,
    service: Service,
    principal: Principal = Depends(require_journey_permission(READ)),
    provider_id: Id | None = None,
    facility_id: Id | None = None,
) -> ReferralSummary:
    return await service.summary(db, principal, provider_id=provider_id, facility_id=facility_id)


@router.get("/{referral_id}", response_model=Referral, operation_id="getReferral")
async def get_referral(
    referral_id: str, db: Db, service: Service, principal: Principal = Depends(require_journey_permission(READ))
) -> Referral:
    return await service.get(db, principal, referral_id)


@router.post("/{referral_id}/customer-decision", response_model=Referral, operation_id="decideReferralAsCustomer")
async def customer_decision(
    referral_id: str,
    body: CustomerDecision,
    db: Db,
    service: Service,
    idempotency_key: IdempotencyKey = None,
    principal: Principal = Depends(require_journey_permission(WRITE)),
) -> Referral:
    validate_idempotency_key(idempotency_key)
    return await service.customer_decision(db, principal, referral_id, body, idempotency_key=idempotency_key)


@router.post("/{referral_id}/recipient-decision", response_model=Referral, operation_id="decideReferralAsRecipient")
async def recipient_decision(
    referral_id: str,
    body: RecipientDecision,
    db: Db,
    service: Service,
    idempotency_key: IdempotencyKey = None,
    principal: Principal = Depends(require_journey_permission(WRITE)),
) -> Referral:
    validate_idempotency_key(idempotency_key)
    return await service.recipient_decision(db, principal, referral_id, body, idempotency_key=idempotency_key)


@router.post("/{referral_id}/cancel", response_model=Referral, operation_id="cancelReferral")
async def cancel_referral(
    referral_id: str,
    body: ReferralCancel,
    db: Db,
    service: Service,
    idempotency_key: IdempotencyKey = None,
    principal: Principal = Depends(require_journey_permission(WRITE)),
) -> Referral:
    validate_idempotency_key(idempotency_key)
    return await service.cancel(db, principal, referral_id, body, idempotency_key=idempotency_key)


@router.post("/{referral_id}/shares", response_model=Referral, operation_id="linkReferralShare")
async def link_share(
    referral_id: str,
    body: ReferralShare,
    db: Db,
    service: Service,
    idempotency_key: IdempotencyKey = None,
    principal: Principal = Depends(require_journey_permission(WRITE)),
) -> Referral:
    validate_idempotency_key(idempotency_key)
    return await service.link_share(db, principal, referral_id, body, idempotency_key=idempotency_key)
