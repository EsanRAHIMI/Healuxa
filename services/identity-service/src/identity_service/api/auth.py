from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Header, Request, Response, status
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
from identity_service.domain import password_reset
from identity_service.domain.auth_service import auth_service
from identity_service.domain.idempotency import validate_idempotency_key
from identity_service.domain.schemas import (
    AccountResponse,
    AccountUpdate,
    DeleteAccountRequest,
    IntrospectRequest,
    IntrospectionResponse,
    LoginRequest,
    PasswordResetConfirm,
    PasswordResetRequest,
    RefreshRequest,
    RegisterRequest,
    TokenResponse,
)
from identity_service.infra.models import User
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


def _account(user: User) -> AccountResponse:
    return AccountResponse(
        id=user.id,
        account_number=user.account_number,
        email=user.identifier if "@" in user.identifier else None,
        full_name=user.full_name,
        phone=user.phone,
        country=user.country,
        account_type=user.account_type or "user",
        locale=user.locale,
        created_at=user.created_at.isoformat(),
    )


async def _load_account(db: AsyncSession, user_id: str) -> User:
    user = await db.get(User, user_id)
    if user is None or user.status == "deleted":
        raise ApiError(status=404, code="not_found", title="Not found", detail="Account not found")
    return user


@router.get("/me", response_model=AccountResponse)
async def auth_me(db: AsyncSession = Depends(get_db), principal=Depends(get_current_principal)) -> AccountResponse:
    """The caller's own account details (name, e-mail, phone, account number)."""
    return _account(await _load_account(db, principal.user_id))


@router.patch("/me", response_model=AccountResponse)
async def auth_update_me(
    body: AccountUpdate, db: AsyncSession = Depends(get_db), principal=Depends(get_current_principal)
) -> AccountResponse:
    user = await _load_account(db, principal.user_id)
    sent = body.model_fields_set
    if "full_name" in sent:
        user.full_name = body.full_name or None
    if "phone" in sent:
        user.phone = body.phone or None
    if "locale" in sent and body.locale:
        user.locale = body.locale
    await db.commit()
    await db.refresh(user)
    return _account(user)
