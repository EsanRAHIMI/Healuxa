from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Header, Query, Response
from healuxa_py_common.middleware.auth import Principal
from pydantic import Field
from sqlalchemy.ext.asyncio import AsyncSession

from provider_service.api.deps import get_db, optional_principal, require_permission
from provider_service.api.internal import Service
from provider_service.config import settings
from provider_service.domain import schemas
from provider_service.domain.affiliations import affiliation_service
from provider_service.domain.facilities import facility_service

router = APIRouter(tags=["facilities"])

Db = Annotated[AsyncSession, Depends(get_db)]
Onboarder = Annotated[Principal, Depends(require_permission("facilities:onboard"))]
Verifier = Annotated[Principal, Depends(require_permission("facilities:verify"))]
MaybePrincipal = Annotated[Principal | None, Depends(optional_principal)]


def _tenant(principal: Principal | None) -> str:
    return principal.tenant_id if principal else settings.public_tenant


@router.get("/v1/facilities")
async def search_facilities(
    db: Db,
    principal: MaybePrincipal,
    type: schemas.FacilityType | None = None,
    city: str | None = Query(default=None, max_length=100),
    limit: int = Query(default=20, ge=1, le=100),
    cursor: str | None = None,
) -> dict:
    data, next_cursor, has_more = await facility_service.search(
        db, _tenant(principal), type_=type, city=city, limit=limit, cursor=cursor
    )
    return {
        "data": [f.model_dump(mode="json") for f in data],
        "page": {"next_cursor": next_cursor, "limit": limit, "has_more": has_more},
    }


@router.post("/v1/facilities", status_code=201)
async def create_facility(
    db: Db,
    principal: Onboarder,
    body: schemas.FacilityInput,
    response: Response,
    idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key", max_length=128)] = None,
) -> schemas.Facility:
    facility, _ = await facility_service.create(db, principal, body, idempotency_key=idempotency_key)
    response.headers["Location"] = f"/v1/facilities/{facility.id}"
    return facility


@router.get("/v1/facilities/mine")
async def list_my_facilities(db: Db, principal: Onboarder) -> dict:
    # Declared before /{facility_id} so "mine" is never parsed as an id.
    return {"data": await facility_service.mine(db, principal)}


@router.get("/v1/facilities/{facility_id}")
async def get_facility(db: Db, principal: MaybePrincipal, facility_id: str) -> schemas.Facility:
    return await facility_service.get(db, principal, _tenant(principal), facility_id)


@router.patch("/v1/facilities/{facility_id}")
async def update_facility(db: Db, principal: Onboarder, facility_id: str, body: schemas.FacilityPatch) -> schemas.Facility:
    return await facility_service.update(db, principal, facility_id, body)


@router.post("/v1/facilities/{facility_id}/submit")
async def submit_facility(db: Db, principal: Onboarder, facility_id: str, body: schemas.FacilitySubmit) -> schemas.Facility:
    """Send the draft for review; a 422 lists every missing field at once."""
    return await facility_service.submit(db, principal, facility_id, body)


@router.post("/v1/facilities/{facility_id}/review")
async def review_facility(db: Db, principal: Verifier, facility_id: str, body: schemas.FacilityReviewDecision) -> schemas.Facility:
    return await facility_service.review(db, principal, facility_id, body)


@router.get("/v1/facilities/{facility_id}/branches")
async def list_branches(db: Db, principal: MaybePrincipal, facility_id: str) -> dict:
    return {"data": await facility_service.list_branches(db, principal, _tenant(principal), facility_id)}


@router.post("/v1/facilities/{facility_id}/branches", status_code=201)
async def create_branch(db: Db, principal: Onboarder, facility_id: str, body: schemas.BranchInput) -> schemas.Branch:
    return await facility_service.create_branch(db, principal, facility_id, body)


@router.get("/v1/branches/{branch_id}/operating-hours")
async def get_operating_hours(db: Db, principal: MaybePrincipal, branch_id: str) -> schemas.OperatingHours:
    return await facility_service.get_hours(db, principal, _tenant(principal), branch_id)


@router.put("/v1/branches/{branch_id}/operating-hours")
async def replace_operating_hours(
    db: Db, principal: Onboarder, branch_id: str, body: schemas.OperatingHoursInput
) -> schemas.OperatingHours:
    return await facility_service.replace_hours(db, principal, branch_id, body)


@router.get("/v1/facilities/{facility_id}/staff")
async def list_facility_staff(db: Db, principal: Onboarder, facility_id: str) -> dict:
    return {"data": await facility_service.list_staff(db, principal, facility_id)}


@router.post("/v1/facilities/{facility_id}/staff", status_code=201)
async def add_facility_staff(
    db: Db, principal: Onboarder, facility_id: str, body: schemas.StaffMemberInput
) -> schemas.StaffMember:
    return await facility_service.add_staff(db, principal, facility_id, body)


@router.patch("/v1/facilities/{facility_id}/staff/{user_id}")
async def update_facility_staff(
    db: Db, principal: Onboarder, facility_id: str, user_id: str, body: schemas.StaffMemberPatch
) -> schemas.StaffMember:
    """Change a member's role or finance access (facility_admin; the last admin cannot be demoted)."""
    return await facility_service.update_staff(db, principal, facility_id, user_id, body)


@router.get("/v1/facilities/{facility_id}/access-log")
async def facility_access_log(db: Db, principal: Onboarder, facility_id: str) -> dict:
    """Who invited, accepted, revoked, changed or removed access to this facility (newest first)."""
    return {"data": await facility_service.access_history(db, principal, facility_id)}


@router.delete("/v1/facilities/{facility_id}/staff/{user_id}", status_code=204)
async def remove_facility_staff(db: Db, principal: Onboarder, facility_id: str, user_id: str) -> Response:
    await facility_service.remove_staff(db, principal, facility_id, user_id)
    return Response(status_code=204)


@router.get("/v1/facilities/{facility_id}/affiliations")
async def list_facility_affiliations(db: Db, principal: Onboarder, facility_id: str) -> dict:
    return {"data": await affiliation_service.for_facility(db, principal, facility_id)}


@router.get("/v1/facilities/{facility_id}/invitations")
async def list_facility_invitations(db: Db, principal: Onboarder, facility_id: str) -> dict:
    return {"data": await facility_service.list_invitations(db, principal, facility_id)}


@router.post("/v1/facilities/{facility_id}/invitations", status_code=201)
async def invite_to_facility(db: Db, principal: Onboarder, facility_id: str, body: schemas.InvitationInput) -> schemas.Invitation:
    """Invite an e-mail to a staff role. The response carries the acceptance token once."""
    return await facility_service.invite(db, principal, facility_id, body)


@router.delete("/v1/facilities/{facility_id}/invitations/{invitation_id}", status_code=204)
async def revoke_facility_invitation(db: Db, principal: Onboarder, facility_id: str, invitation_id: str) -> Response:
    await facility_service.revoke_invitation(db, principal, facility_id, invitation_id)
    return Response(status_code=204)


class InvitationToken(schemas.StrictModel):
    token: str = Field(min_length=20, max_length=128, pattern=r"^[A-Za-z0-9_-]+$")


@router.post("/v1/facility-invitations/preview")
async def preview_facility_invitation(db: Db, principal: Onboarder, body: InvitationToken) -> schemas.InvitationPreview:
    return await facility_service.preview_invitation(db, principal, body.token)


@router.post("/v1/facility-invitations/accept")
async def accept_facility_invitation(db: Db, principal: Onboarder, body: InvitationToken) -> schemas.StaffMember:
    """Join the facility with the invited role as the signed-in account."""
    return await facility_service.accept_invitation(db, principal, body.token)


# ---------------------------------------------------------------- finance access (v3.16, internal)


@router.get("/v1/internal/finance-access")
async def facility_finance_access(
    db: Db,
    _: Service,
    facility_id: Annotated[str, Query(min_length=10, max_length=36)],
    user_id: Annotated[str, Query(min_length=10, max_length=36)],
    tenant_id: Annotated[str, Query(min_length=2, max_length=64)],
) -> dict:
    """For payment-service: whether this user may see the facility's transactions right now (facility_admin,
    billing, or a member granted finance access). Read live, so a revoked grant stops working at once.
    Ids travel as query parameters so callers never build URL paths from user input."""
    return {"allowed": await facility_service.finance_allowed(db, tenant_id, facility_id, user_id)}
