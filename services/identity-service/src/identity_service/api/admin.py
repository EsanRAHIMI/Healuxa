"""Admin console endpoints (identity.openapi.yaml v3.7): platform stats, users, roles, sessions, audit.

Every route checks a permission held by the ``superadmin`` role (domain/admin_service.py); changes are
written to the admin audit log.
"""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Path, Query
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from healuxa_py_common.errors import ApiError
from healuxa_py_common.middleware.auth import Principal
from identity_service.api.deps import get_current_principal, get_db, get_redis_client
from identity_service.domain import admin_service

router = APIRouter(prefix="/v1/iam", tags=["iam"])

UserId = Annotated[str, Path(pattern=r"^[0-9A-Za-z]{26}$")]


def need(permission: str):
    async def check(principal: Principal = Depends(get_current_principal)) -> Principal:
        if permission not in principal.permissions:
            raise ApiError(status=403, code="forbidden", title="Forbidden", detail=f"Missing permission: {permission}")
        return principal

    return check


class StatusChange(BaseModel):
    model_config = {"extra": "forbid"}

    status: Literal["active", "suspended"]
    reason: str | None = Field(default=None, max_length=300)


class RolesChange(BaseModel):
    model_config = {"extra": "forbid"}

    roles: list[Annotated[str, Field(min_length=1, max_length=64)]] = Field(max_length=20)


@router.get("/stats")
async def platform_stats(db: AsyncSession = Depends(get_db), principal: Principal = Depends(need("users:read"))) -> dict:
    """Account totals, sign-ups (today, 7 and 30 days, daily for 30 days), account types and countries."""
    return await admin_service.stats(db, principal.tenant_id)


@router.get("/users")
async def list_users(
    db: AsyncSession = Depends(get_db),
    principal: Principal = Depends(need("users:read")),
    q: Annotated[str | None, Query(max_length=120)] = None,
    status: Literal["active", "suspended"] | None = None,
    account_type: Literal["user", "doctor", "clinic", "lab", "hospital"] | None = None,
    role: Annotated[str | None, Query(max_length=64)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    cursor: Annotated[str | None, Query(max_length=26)] = None,
) -> dict:
    """Search by e-mail, name, username, account number, phone or id; newest first."""
    return await admin_service.list_users(
        db, principal.tenant_id, q=q, status=status, account_type=account_type, role=role, limit=limit, cursor=cursor
    )


@router.get("/users/{user_id}")
async def get_user(user_id: UserId, db: AsyncSession = Depends(get_db), principal: Principal = Depends(need("users:read"))) -> dict:
    return await admin_service.user_detail(db, principal.tenant_id, user_id)


@router.post("/users/{user_id}/status")
async def change_status(
    user_id: UserId,
    body: StatusChange,
    db: AsyncSession = Depends(get_db),
    redis=Depends(get_redis_client),
    principal: Principal = Depends(need("users:manage")),
) -> dict:
    """Suspend (signs the account out everywhere and blocks sign-in) or reactivate an account."""
    return await admin_service.set_status(
        db, redis, tenant_id=principal.tenant_id, actor=principal.user_id, user_id=user_id, status=body.status, reason=body.reason
    )


@router.put("/users/{user_id}/roles")
async def change_roles(
    user_id: UserId, body: RolesChange, db: AsyncSession = Depends(get_db), principal: Principal = Depends(need("iam:write"))
) -> dict:
    """Replace the account's roles (``user`` is always kept; ``superadmin`` comes only from configuration)."""
    return await admin_service.set_roles(db, tenant_id=principal.tenant_id, actor=principal.user_id, user_id=user_id, roles=body.roles)


@router.post("/users/{user_id}/revoke-sessions")
async def revoke_sessions(
    user_id: UserId,
    db: AsyncSession = Depends(get_db),
    redis=Depends(get_redis_client),
    principal: Principal = Depends(need("sessions:revoke")),
) -> dict:
    return await admin_service.revoke_sessions(db, redis, tenant_id=principal.tenant_id, actor=principal.user_id, user_id=user_id)


@router.get("/audit")
async def audit_log(
    db: AsyncSession = Depends(get_db),
    principal: Principal = Depends(need("audit:read")),
    target_user_id: Annotated[str | None, Query(max_length=26)] = None,
    action: Annotated[str | None, Query(max_length=64)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    cursor: Annotated[str | None, Query(max_length=26)] = None,
) -> dict:
    return await admin_service.audit_log(db, principal.tenant_id, target=target_user_id, action=action, limit=limit, cursor=cursor)
