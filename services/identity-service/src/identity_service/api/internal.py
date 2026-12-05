"""Service-to-service endpoints. The production gateway refuses ``/v1/internal/*`` from the internet
(infrastructure/production/gateway/nginx.conf); callers present a service token."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Query
from healuxa_py_common.errors import ApiError
from healuxa_py_common.middleware.auth import Principal
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from identity_service.api.deps import get_db, require_service_token
from identity_service.domain.password_reset import is_email
from identity_service.domain.schemas import ContactResponse
from identity_service.infra.models import User

router = APIRouter(prefix="/v1/internal", tags=["internal"])


def _phone(identifier: str) -> str | None:
    """E.164 form of a phone identifier (``+971 50 123 4567`` → ``+971501234567``), else None."""
    compact = "".join(ch for ch in identifier if ch not in " ()-")
    digits = compact.removeprefix("+")
    if compact.startswith("+") and digits.isdigit() and 7 <= len(digits) <= 15:
        return compact
    return None


@router.get("/users/{user_id}/contact", response_model=ContactResponse, operation_id="getUserContact")
async def get_user_contact(
    user_id: str,
    channel: Literal["email", "sms"] = Query(...),
    db: AsyncSession = Depends(get_db),
    principal: Principal = Depends(require_service_token),
) -> ContactResponse:
    """The one address for ``channel`` (e-mail or phone), read at send time. 404 when there is none."""
    user = await db.scalar(
        select(User).where(User.id == user_id, User.tenant_id == principal.tenant_id, User.status == "active")
    )
    address = None
    if user is not None:
        if channel == "email" and is_email(user.identifier):
            address = user.identifier
        elif channel == "sms":
            address = _phone(user.identifier)
    if address is None:
        raise ApiError(status=404, code="not_found", title="Not found", detail="No contact for this channel")
    return ContactResponse(channel=channel, address=address)


class _ProfilesQuery(BaseModel):
    model_config = {"extra": "forbid"}

    user_ids: list[str] = Field(min_length=1, max_length=200)


class MemberProfile(BaseModel):
    user_id: str
    full_name: str | None
    username: str | None
    email: str | None
    #: whether ``email`` has been proven (verification link or password reset)
    email_verified: bool = False


@router.post("/users/profiles", operation_id="getUserProfiles")
async def get_user_profiles(
    body: _ProfilesQuery,
    db: AsyncSession = Depends(get_db),
    principal: Principal = Depends(require_service_token),
) -> dict:
    """Names and sign-in e-mails of several accounts, e.g. for a business's staff list. Unknown,
    deleted or other-tenant ids are simply left out."""
    ids = list(dict.fromkeys(i for i in body.user_ids if 0 < len(i) <= 36))
    rows = await db.scalars(
        select(User).where(User.id.in_(ids), User.tenant_id == principal.tenant_id, User.status != "deleted")
    )
    return {
        "data": [
            MemberProfile(
                user_id=u.id,
                full_name=u.full_name,
                username=u.username,
                email=u.identifier if is_email(u.identifier) else None,
                email_verified=u.email_verified_at is not None and is_email(u.identifier),
            ).model_dump()
            for u in rows
        ]
    }


class _AccountTypeBody(BaseModel):
    model_config = {"extra": "forbid"}

    user_ids: list[str] = Field(min_length=1, max_length=200)
    account_type: Literal["doctor", "clinic", "lab", "hospital"]


@router.post("/users/account-type", operation_id="markUserAccountType")
async def mark_account_type(
    body: _AccountTypeBody,
    db: AsyncSession = Depends(get_db),
    principal: Principal = Depends(require_service_token),
) -> dict:
    """Records that these accounts own a professional profile (e.g. a doctor's). Only plain ``user``
    accounts change, so a type chosen at sign-up is never overwritten; repeating the call is harmless.
    The account number keeps the letter it was issued with."""
    ids = list(dict.fromkeys(i for i in body.user_ids if 0 < len(i) <= 36))
    rows = list(
        await db.scalars(
            select(User).where(
                User.id.in_(ids), User.tenant_id == principal.tenant_id, User.status != "deleted", User.account_type == "user"
            )
        )
    )
    for user in rows:
        user.account_type = body.account_type
    await db.commit()
    return {"updated": [u.id for u in rows]}
