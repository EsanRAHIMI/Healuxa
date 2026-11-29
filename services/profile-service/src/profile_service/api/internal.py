"""Service-authenticated reads for other services (``serviceAuth``: a service token issued by
identity-service; introspection yields the ``service`` permission).

transformation-engine links a customer's records grant to a referral for its timeline and must not
trust the grant id it is given: it asks here who owns the grant, whom it names and whether it is
active. Only those facts are returned, never record contents or titles.
"""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Query
from healuxa_py_common.errors import ApiError
from healuxa_py_common.middleware.auth import Principal
from pydantic import BaseModel

from profile_service.api.deps import resolve_principal
from profile_service.domain.records import GRANTS, _col, _grant_status, utcnow

SERVICE_PERMISSION = "service"

router = APIRouter(prefix="/v1/internal", tags=["internal"])


def require_service(principal: Principal = Depends(resolve_principal)) -> Principal:
    if SERVICE_PERMISSION not in principal.permissions:
        raise ApiError(status=403, code="forbidden", title="Forbidden", detail="Service credentials required")
    return principal


class GrantFacts(BaseModel):
    id: str
    user_id: str
    grantee_type: Literal["provider", "facility"]
    grantee_id: str
    status: Literal["active", "expired", "revoked"]
    record_count: int


@router.get("/record-grants/{grant_id}", operation_id="getRecordGrantFacts")
async def get_grant_facts(
    grant_id: str,
    _: Principal = Depends(require_service),
    tenant_id: str = Query(min_length=2, max_length=64),
) -> GrantFacts:
    doc = await _col(GRANTS).find_one({"_id": grant_id, "tenant_id": tenant_id})
    if doc is None:
        raise ApiError(status=404, code="not_found", title="Not found", detail="Grant not found")
    return GrantFacts(
        id=doc["_id"],
        user_id=doc["user_id"],
        grantee_type=doc["grantee_type"],
        grantee_id=doc["grantee_id"],
        status=_grant_status(doc, utcnow()),
        record_count=len(doc.get("record_ids") or []),
    )
