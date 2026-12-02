"""Public member profiles: ``healuxa.ae/@username`` (identity.openapi.yaml v3.6).

No sign-in needed. A profile that is private, deleted or unknown answers the same 404, so the page
never reveals whether someone has a Healuxa account. Private fields (e-mail, phone, account number,
date of birth, gender) are never part of the public profile.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from healuxa_py_common.errors import ApiError
from identity_service.api.auth import avatar_key, effective_visibility
from identity_service.api.deps import get_db
from identity_service.domain.schemas import PublicProfile
from identity_service.domain.username import normalise
from identity_service.infra.models import User, UserAvatar

router = APIRouter(prefix="/v1/people", tags=["people"])

_NOT_FOUND = ApiError(status=404, code="not_found", title="Not found", detail="Profile not found")


@router.get("/{username}", response_model=PublicProfile)
async def get_public_profile(
    username: Annotated[str, Path(max_length=40)], response: Response, db: AsyncSession = Depends(get_db)
) -> PublicProfile:
    user = await db.scalar(select(User).where(User.username == normalise(username)))
    if user is None or user.status != "active" or effective_visibility(user) != "public":
        raise _NOT_FOUND
    response.headers["Cache-Control"] = "public, max-age=60"
    return PublicProfile(
        user_id=user.id,
        username=user.username,
        display_name=user.full_name or user.username,
        account_type=user.account_type or "user",
        bio=user.bio,
        city=user.city,
        country=user.country if user.country and user.country != "XX" else None,
        languages=list(user.languages or []),
        website=user.website,
        social_links=dict(user.social_links or {}),
        avatar_key=await avatar_key(db, user.id),
        member_since=user.created_at.date().isoformat(),
    )


@router.get("/avatars/{key}")
async def get_avatar(key: Annotated[str, Path(pattern=r"^[0-9a-f]{32}$")], db: AsyncSession = Depends(get_db)) -> Response:
    """A profile photo by its random key (the key changes on every upload, so it is cached for a year)."""
    avatar = await db.scalar(select(UserAvatar).where(UserAvatar.key == key))
    if avatar is None:
        raise _NOT_FOUND
    return Response(
        content=avatar.data,
        media_type=avatar.content_type,
        headers={"Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff"},
    )
