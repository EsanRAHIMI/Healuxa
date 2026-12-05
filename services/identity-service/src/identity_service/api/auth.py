from __future__ import annotations

import secrets

from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Header, Query, Request, Response, status
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from healuxa_py_common.errors import ApiError
from identity_service.api.deps import (
    extract_bearer_token,
    get_client_ip,
    get_current_principal,
    get_db,
    get_redis_client,
    require_service_auth,
)
from identity_service.domain import email_verification, password_reset
from identity_service.domain.auth_service import auth_service
from identity_service.domain.idempotency import validate_idempotency_key
from identity_service.domain.schemas import (
    AccountResponse,
    AccountUpdate,
    DeleteAccountRequest,
    EmailVerificationConfirm,
    EmailVerificationRequest,
    EmailVerificationResult,
    IntrospectRequest,
    IntrospectionResponse,
    LoginRequest,
    PasswordResetConfirm,
    PasswordResetRequest,
    RefreshRequest,
    RegisterRequest,
    TokenResponse,
    UsernameCheck,
)
from identity_service.domain.username import is_taken as username_taken
from identity_service.domain.username import normalise as normalise_username
from identity_service.domain.username import problem as username_problem
from identity_service.infra.models import User, UserAvatar
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

router = APIRouter(prefix="/v1/auth", tags=["auth"])
bearer_scheme = HTTPBearer(auto_error=False)


@router.post("/register", status_code=status.HTTP_201_CREATED, response_model=TokenResponse)
async def auth_register(
    body: RegisterRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    redis=Depends(get_redis_client),
    idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
) -> JSONResponse:
    validate_idempotency_key(idempotency_key)
    tokens, location = await auth_service.register(
        db,
        redis,
        body,
        ip=get_client_ip(request),
        idempotency_key=idempotency_key,
        # Set by Cloudflare when the edge sits behind it; the request body's country wins.
        country_hint=request.headers.get("cf-ipcountry"),
    )
    return JSONResponse(
        status_code=status.HTTP_201_CREATED,
        content=tokens.model_dump(),
        headers={"Location": location},
    )


@router.post("/login", response_model=TokenResponse)
async def auth_login(
    body: LoginRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    redis=Depends(get_redis_client),
) -> TokenResponse:
    return await auth_service.login(db, redis, body, ip=get_client_ip(request))


@router.post("/refresh", response_model=TokenResponse)
async def auth_refresh(
    body: RefreshRequest,
    db: AsyncSession = Depends(get_db),
    redis=Depends(get_redis_client),
) -> TokenResponse:
    return await auth_service.refresh(db, redis, body.refresh_token)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def auth_logout(
    request: Request,
    db: AsyncSession = Depends(get_db),
    redis=Depends(get_redis_client),
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> Response:
    token = extract_bearer_token(request, credentials)
    if not token:
        raise ApiError(status=401, code="unauthorized", title="Unauthorized", detail="Missing token")
    await auth_service.logout(db, redis, access_token=token)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/introspect", response_model=IntrospectionResponse)
async def auth_introspect(
    body: IntrospectRequest,
    db: AsyncSession = Depends(get_db),
    redis=Depends(get_redis_client),
    _: str = Depends(require_service_auth),
) -> IntrospectionResponse:
    return await auth_service.introspect(db, redis, body.token)


@router.post("/service-token", response_model=TokenResponse)
async def issue_service_token(
    db: AsyncSession = Depends(get_db),
    client_id: str = Depends(require_service_auth),
) -> TokenResponse:
    """Client-credentials grant for the internal mesh; the token's subject is the authenticated client."""
    return await auth_service.issue_service_token_for(db, client_id)


@router.post("/delete-account", status_code=status.HTTP_204_NO_CONTENT)
async def auth_delete_account(
    body: DeleteAccountRequest,
    db: AsyncSession = Depends(get_db),
    redis=Depends(get_redis_client),
    principal=Depends(get_current_principal),
) -> Response:
    """Permanently deletes the caller's account (re-authenticated with the password)."""
    await auth_service.delete_account(db, redis, user_id=principal.user_id, password=body.password)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/password-reset", status_code=status.HTTP_202_ACCEPTED)
async def auth_password_reset(
    body: PasswordResetRequest,
    request: Request,
    background: BackgroundTasks,
    redis=Depends(get_redis_client),
) -> Response:
    """Always 202: the e-mail (if an account exists) is prepared after the response is sent."""
    identifier = password_reset.normalise_identifier(body.identifier)
    await password_reset.enforce_rate_limit(redis, identifier=identifier, ip=get_client_ip(request))
    background.add_task(password_reset.run_reset_request, identifier, body.locale)
    return Response(status_code=status.HTTP_202_ACCEPTED)


@router.post("/password-reset/confirm", status_code=status.HTTP_204_NO_CONTENT)
async def auth_password_reset_confirm(
    body: PasswordResetConfirm,
    db: AsyncSession = Depends(get_db),
    redis=Depends(get_redis_client),
) -> Response:
    """Sets a new password with a single-use reset token and signs out every session."""
    await password_reset.confirm_reset(db, redis, token=body.token, password=body.password)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/email-verification", response_model=EmailVerificationResult)
async def auth_email_verification(
    db: AsyncSession = Depends(get_db),
    redis=Depends(get_redis_client),
    principal=Depends(get_current_principal),
    body: EmailVerificationRequest | None = None,
) -> EmailVerificationResult:
    """E-mails a single-use verification link to the caller's own sign-in address."""
    result = await email_verification.request_verification(
        db, redis, user_id=principal.user_id, locale=body.locale if body else None
    )
    return EmailVerificationResult(status=result)  # type: ignore[arg-type]


@router.post("/email-verification/confirm", status_code=status.HTTP_204_NO_CONTENT)
async def auth_email_verification_confirm(body: EmailVerificationConfirm, db: AsyncSession = Depends(get_db)) -> Response:
    """Confirms the sign-in e-mail with the token from the link (works without being signed in)."""
    await email_verification.confirm_verification(db, token=body.token)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


PROVIDER_TYPES = {"doctor", "clinic", "lab", "hospital"}
AVATAR_TYPES = {"image/jpeg": b"\xff\xd8\xff", "image/png": b"\x89PNG\r\n\x1a\n", "image/webp": b"RIFF"}
AVATAR_MAX_BYTES = 2 * 1024 * 1024


def effective_visibility(user: User) -> str:
    """Public for provider account types unless they chose otherwise; private for members."""
    if user.profile_visibility:
        return user.profile_visibility
    return "public" if (user.account_type or "user") in PROVIDER_TYPES else "private"


async def avatar_key(db: AsyncSession, user_id: str) -> str | None:
    return await db.scalar(select(UserAvatar.key).where(UserAvatar.user_id == user_id))


async def _account(db: AsyncSession, user: User) -> AccountResponse:
    return AccountResponse(
        id=user.id,
        account_number=user.account_number,
        email=user.identifier if "@" in user.identifier else None,
        email_verified=user.email_verified_at is not None,
        full_name=user.full_name,
        phone=user.phone,
        country=user.country,
        account_type=user.account_type or "user",
        locale=user.locale,
        created_at=user.created_at.isoformat(),
        username=user.username,
        bio=user.bio,
        city=user.city,
        languages=list(user.languages or []),
        website=user.website,
        social_links=dict(user.social_links or {}),
        profile_visibility=effective_visibility(user),
        profile_visibility_chosen=user.profile_visibility is not None,
        avatar_key=await avatar_key(db, user.id),
        date_of_birth=user.date_of_birth.isoformat() if user.date_of_birth else None,
        gender=user.gender,
    )


async def _load_account(db: AsyncSession, user_id: str) -> User:
    user = await db.get(User, user_id)
    if user is None or user.status == "deleted":
        raise ApiError(status=404, code="not_found", title="Not found", detail="Account not found")
    return user


@router.get("/me", response_model=AccountResponse)
async def auth_me(db: AsyncSession = Depends(get_db), principal=Depends(get_current_principal)) -> AccountResponse:
    """The caller's own account details (name, e-mail, phone, account number, public profile)."""
    return await _account(db, await _load_account(db, principal.user_id))


@router.patch("/me", response_model=AccountResponse)
async def auth_update_me(
    body: AccountUpdate, db: AsyncSession = Depends(get_db), principal=Depends(get_current_principal)
) -> AccountResponse:
    user = await _load_account(db, principal.user_id)
    sent = body.model_fields_set
    if "username" in sent and body.username and body.username != user.username:
        if await username_taken(db, body.username, except_user_id=user.id):
            raise ApiError(status=409, code="conflict", title="Conflict", detail="That username is taken")
        user.username = body.username
    for field in ("full_name", "phone", "bio", "city", "website"):
        if field in sent:
            setattr(user, field, getattr(body, field) or None)
    if "languages" in sent and body.languages is not None:
        user.languages = body.languages
    if "social_links" in sent and body.social_links is not None:
        user.social_links = body.social_links
    if "profile_visibility" in sent and body.profile_visibility:
        if body.profile_visibility == "private" and effective_visibility(user) == "public":
            # A photo address seen while the page was public stops working once it is private.
            avatar = await db.get(UserAvatar, user.id)
            if avatar is not None:
                avatar.key = secrets.token_hex(16)
        user.profile_visibility = body.profile_visibility
    if "date_of_birth" in sent:
        user.date_of_birth = body.date_of_birth
    if "gender" in sent:
        user.gender = body.gender
    if "locale" in sent and body.locale:
        user.locale = body.locale
    try:
        await db.commit()
    except IntegrityError:  # two members claimed the same username at once
        await db.rollback()
        raise ApiError(status=409, code="conflict", title="Conflict", detail="That username is taken")
    await db.refresh(user)
    return await _account(db, user)


@router.get("/username-check", response_model=UsernameCheck)
async def auth_username_check(
    username: Annotated[str, Query(max_length=64)],
    db: AsyncSession = Depends(get_db),
    principal=Depends(get_current_principal),
) -> UsernameCheck:
    """Whether a username is free for the caller (their own current username counts as free)."""
    name = normalise_username(username)
    reason = username_problem(name)
    if reason is None and await username_taken(db, name, except_user_id=principal.user_id):
        reason = "taken"
    return UsernameCheck(username=name, available=reason is None, reason=reason)


@router.put("/me/avatar", response_model=AccountResponse)
async def auth_put_avatar(
    request: Request, db: AsyncSession = Depends(get_db), principal=Depends(get_current_principal)
) -> AccountResponse:
    """Replace the profile photo: the request body is the JPEG, PNG or WebP image (at most 2 MB)."""
    content_type = (request.headers.get("content-type") or "").split(";")[0].strip().lower()
    magic = AVATAR_TYPES.get(content_type)
    if magic is None:
        raise ApiError(status=415, code="unprocessable", title="Unsupported media type",
                       detail="Upload a JPEG, PNG or WebP image")
    data = await request.body()
    if len(data) > AVATAR_MAX_BYTES:
        raise ApiError(status=413, code="unprocessable", title="Too large", detail="The photo must be at most 2 MB")
    if not data.startswith(magic) or (content_type == "image/webp" and data[8:12] != b"WEBP"):
        raise ApiError(status=422, code="unprocessable", title="Invalid image", detail="The file is not a valid image")
    user = await _load_account(db, principal.user_id)
    avatar = await db.get(UserAvatar, user.id)
    key = secrets.token_hex(16)
    if avatar is None:
        db.add(UserAvatar(user_id=user.id, key=key, content_type=content_type, data=data))
    else:
        avatar.key, avatar.content_type, avatar.data = key, content_type, data
    await db.commit()
    return await _account(db, user)


@router.delete("/me/avatar", response_model=AccountResponse)
async def auth_delete_avatar(db: AsyncSession = Depends(get_db), principal=Depends(get_current_principal)) -> AccountResponse:
    user = await _load_account(db, principal.user_id)
    avatar = await db.get(UserAvatar, user.id)
    if avatar is not None:
        await db.delete(avatar)
        await db.commit()
    return await _account(db, user)
