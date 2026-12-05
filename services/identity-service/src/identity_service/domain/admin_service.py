"""Admin console: super admin bootstrap, platform statistics, user management and its audit trail.

* ``superadmin`` holds every permission of the other roles plus ``ADMIN_PERMISSIONS``. Its permission
  list is refreshed and its members follow SUPERADMIN_EMAILS at start-up; the API never grants it.
* Suspending an account revokes all its sessions; a suspended account cannot sign in or refresh.
* Every change made here is written to ``admin_audit_log`` (actor, action, target, small detail).
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import Date, String, cast, delete, func, literal_column, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from ulid import ULID

from healuxa_py_common.errors import ApiError
from identity_service.config import settings
from identity_service.infra.models import AdminAuditLog, LoginHistory, Role, Session, User, UserRole

log = logging.getLogger(__name__)

SUPERADMIN = "superadmin"
ADMIN_PERMISSIONS = (
    "admin:dashboard",
    "users:read",
    "users:manage",
    "iam:read",
    "iam:write",
    "sessions:revoke",
    "audit:read",
    # Healuxa's commission per business (provider-service /v1/admin/platform-fees)
    "commission:manage",
    # Outgoing mail server settings (/v1/iam/email-settings)
    "email_settings:manage",
)
STATUSES = ("active", "suspended")


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _emails(raw: str | None) -> set[str]:
    return {e.strip().lower() for e in (raw or "").split(",") if e.strip()}


async def sync_superadmins(db: AsyncSession, raw_emails: str | None, *, tenant_id: str | None = None) -> None:
    """Refresh the superadmin role's permissions; when ``raw_emails`` lists e-mails, make its members exactly those
    accounts. Unset or empty leaves memberships unchanged (so a missing setting never locks everyone out)."""
    tenant = tenant_id or settings.tenant_default
    # Workers of this service start together: serialise them so only one changes the rows at a time.
    await db.execute(text("SELECT pg_advisory_xact_lock(hashtext('identity:superadmin-sync'))"))
    role = await db.scalar(select(Role).where(Role.tenant_id == tenant, Role.name == SUPERADMIN))
    if role is None:
        role = Role(id=str(ULID()), name=SUPERADMIN, tenant_id=tenant, permissions=[])
        db.add(role)
        await db.flush()
    others = await db.scalars(select(Role.permissions).where(Role.tenant_id == tenant, Role.name != SUPERADMIN))
    perms: set[str] = set(ADMIN_PERMISSIONS)
    for p in others:
        perms.update(p or [])
    role.permissions = sorted(perms)
    if raw_emails is not None and raw_emails.strip():
        wanted = _emails(raw_emails)
        ids = set(
            await db.scalars(
                select(User.id).where(User.tenant_id == tenant, User.status == "active", func.lower(User.identifier).in_(wanted))
            )
        )
        current = set(await db.scalars(select(UserRole.user_id).where(UserRole.role_id == role.id)))
        for user_id in ids - current:
            db.add(UserRole(user_id=user_id, role_id=role.id))
        if current - ids:
            await db.execute(delete(UserRole).where(UserRole.role_id == role.id, UserRole.user_id.in_(current - ids)))
        missing = len(wanted) - len(ids)
        if missing:
            log.warning("superadmin bootstrap: %d configured e-mail(s) have no active account yet", missing)
        log.info("superadmin bootstrap: %d super admin account(s)", len(ids))
    await db.commit()


async def audit(db: AsyncSession, *, tenant_id: str, actor: str | None, action: str, target: str | None, detail: dict[str, Any] | None = None) -> None:
    db.add(AdminAuditLog(id=str(ULID()), tenant_id=tenant_id, actor_user_id=actor, action=action, target_user_id=target, detail=detail or {}))


async def stats(db: AsyncSession, tenant_id: str) -> dict[str, Any]:
    now = _utcnow()
    base = select(func.count()).select_from(User).where(User.tenant_id == tenant_id, User.status != "deleted")

    async def count(*where) -> int:
        return int(await db.scalar(base.where(*where)) or 0)

    by_type = dict((await db.execute(
        select(User.account_type, func.count()).where(User.tenant_id == tenant_id, User.status != "deleted").group_by(User.account_type)
    )).all())
    country = func.coalesce(User.country, literal_column("'XX'"))
    by_country = (await db.execute(
        select(country, func.count())
        .where(User.tenant_id == tenant_id, User.status != "deleted")
        .group_by(country)
        .order_by(func.count().desc())
        .limit(8)
    )).all()
    since = (now - timedelta(days=29)).replace(hour=0, minute=0, second=0, microsecond=0)
    day = cast(func.timezone(literal_column("'Asia/Dubai'"), User.created_at), Date)
    daily_rows = dict((await db.execute(
        select(day, func.count()).where(User.tenant_id == tenant_id, User.created_at >= since).group_by(day)
    )).all())
    daily = []
    for i in range(30):
        d = (since + timedelta(days=i)).date()
        daily.append({"date": d.isoformat(), "count": int(daily_rows.get(d, 0))})
    active_sessions = int(await db.scalar(
        select(func.count(func.distinct(Session.user_id))).where(Session.revoked_at.is_(None), Session.last_seen_at >= now - timedelta(days=30))
    ) or 0)
    failed_logins = int(await db.scalar(
        select(func.count()).select_from(LoginHistory).where(LoginHistory.success.is_(False), LoginHistory.created_at >= now - timedelta(days=1))
    ) or 0)
    return {
        "users_total": await count(),
        "users_active": await count(User.status == "active"),
        "users_suspended": await count(User.status == "suspended"),
        "new_today": await count(User.created_at >= now.replace(hour=0, minute=0, second=0, microsecond=0)),
        "new_7d": await count(User.created_at >= now - timedelta(days=7)),
        "new_30d": await count(User.created_at >= now - timedelta(days=30)),
        "public_profiles": await count(or_(User.profile_visibility == "public", (User.profile_visibility.is_(None)) & (User.account_type != "user"))),
        "active_users_30d": active_sessions,
        "failed_logins_24h": failed_logins,
        "by_account_type": {k or "user": int(v) for k, v in by_type.items()},
        "top_countries": [{"country": c, "count": int(n)} for c, n in by_country],
        "signups_daily": daily,
    }


async def _roles_by_user(db: AsyncSession, user_ids: list[str]) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {u: [] for u in user_ids}
    if not user_ids:
        return out
    rows = await db.execute(select(UserRole.user_id, Role.name).join(Role, Role.id == UserRole.role_id).where(UserRole.user_id.in_(user_ids)))
    for user_id, name in rows.all():
        out[user_id].append(name)
    for names in out.values():
        names.sort()
    return out


def _summary(user: User, roles: list[str]) -> dict[str, Any]:
    return {
        "id": user.id,
        "account_number": user.account_number,
        "email": user.identifier if "@" in user.identifier else None,
        "full_name": user.full_name,
        "username": user.username,
        "phone": user.phone,
        "country": user.country,
        "account_type": user.account_type or "user",
        "status": user.status,
        "roles": roles,
        "created_at": user.created_at.isoformat(),
    }


async def list_users(
    db: AsyncSession,
    tenant_id: str,
    *,
    q: str | None,
    status: str | None,
    account_type: str | None,
    role: str | None,
    limit: int,
    cursor: str | None,
) -> dict[str, Any]:
    query = select(User).where(User.tenant_id == tenant_id)
    query = query.where(User.status == status) if status else query.where(User.status != "deleted")
    if account_type:
        query = query.where(User.account_type == account_type)
    if role:
        query = query.where(User.id.in_(select(UserRole.user_id).join(Role, Role.id == UserRole.role_id).where(Role.name == role)))
    if q:
        term = f"%{q.strip().lower().lstrip('@')}%"
        query = query.where(
            or_(
                func.lower(User.identifier).like(term),
                func.lower(func.coalesce(User.full_name, "")).like(term),
                func.lower(func.coalesce(User.username, "")).like(term),
                func.lower(func.coalesce(User.account_number, "")).like(term),
                func.coalesce(User.phone, "").like(term),
                User.id == q.strip(),
            )
        )
    if cursor:
        query = query.where(User.id < cursor)
    rows = list(await db.scalars(query.order_by(User.id.desc()).limit(limit + 1)))
    has_more = len(rows) > limit
    rows = rows[:limit]
    roles = await _roles_by_user(db, [u.id for u in rows])
    return {
        "data": [_summary(u, roles[u.id]) for u in rows],
        "page": {"next_cursor": rows[-1].id if has_more else None, "limit": limit, "has_more": has_more},
    }


async def _get_user(db: AsyncSession, tenant_id: str, user_id: str) -> User:
    user = await db.get(User, user_id)
    if user is None or user.tenant_id != tenant_id or user.status == "deleted":
        raise ApiError(status=404, code="not_found", title="Not found", detail="User not found")
    return user


async def user_detail(db: AsyncSession, tenant_id: str, user_id: str) -> dict[str, Any]:
    user = await _get_user(db, tenant_id, user_id)
    roles = (await _roles_by_user(db, [user.id]))[user.id]
    sessions = int(await db.scalar(select(func.count()).select_from(Session).where(Session.user_id == user.id, Session.revoked_at.is_(None))) or 0)
    last_login = await db.scalar(
        select(LoginHistory.created_at).where(LoginHistory.user_id == user.id, LoginHistory.success.is_(True)).order_by(LoginHistory.created_at.desc()).limit(1)
    )
    failed = int(await db.scalar(
        select(func.count()).select_from(LoginHistory).where(LoginHistory.user_id == user.id, LoginHistory.success.is_(False), LoginHistory.created_at >= _utcnow() - timedelta(days=30))
    ) or 0)
    history = (await db.execute(
        select(AdminAuditLog).where(AdminAuditLog.target_user_id == user.id).order_by(AdminAuditLog.created_at.desc()).limit(20)
    )).scalars().all()
    return {
        **_summary(user, roles),
        "locale": user.locale,
        "city": user.city,
        "profile_visibility": user.profile_visibility or ("public" if (user.account_type or "user") != "user" else "private"),
        "active_sessions": sessions,
        "last_login_at": last_login.isoformat() if last_login else None,
        "failed_logins_30d": failed,
        "locked_until": user.locked_until.isoformat() if user.locked_until and user.locked_until > _utcnow() else None,
        "admin_history": [_audit_view(a) for a in history],
    }


def _audit_view(a: AdminAuditLog) -> dict[str, Any]:
    return {
        "id": a.id,
        "actor_user_id": a.actor_user_id,
        "action": a.action,
        "target_user_id": a.target_user_id,
        "detail": a.detail or {},
        "created_at": a.created_at.isoformat() if a.created_at else _utcnow().isoformat(),
    }


async def _is_superadmin(db: AsyncSession, user_id: str) -> bool:
    return SUPERADMIN in (await _roles_by_user(db, [user_id]))[user_id]


async def set_status(db: AsyncSession, redis, *, tenant_id: str, actor: str, user_id: str, status: str, reason: str | None) -> dict[str, Any]:
    from identity_service.domain.auth_service import auth_service

    user = await _get_user(db, tenant_id, user_id)
    if user.id == actor:
        raise ApiError(status=409, code="conflict", title="Conflict", detail="You cannot change your own account status")
    if await _is_superadmin(db, user.id):
        raise ApiError(status=409, code="conflict", title="Conflict", detail="Super admins are managed through SUPERADMIN_EMAILS")
    previous = user.status
    if previous != status:
        user.status = status
        if status == "active":
            user.failed_login_attempts = 0
            user.locked_until = None
        await audit(db, tenant_id=tenant_id, actor=actor, action=f"user.{'suspend' if status == 'suspended' else 'reactivate'}",
                    target=user.id, detail={"from": previous, "to": status, **({"reason": reason} if reason else {})})
        if status == "suspended":
            await auth_service._revoke_all_user_sessions(db, redis, user.id, reason="admin_suspended")
        else:
            await db.commit()
    return await user_detail(db, tenant_id, user.id)


async def set_roles(db: AsyncSession, *, tenant_id: str, actor: str, user_id: str, roles: list[str]) -> dict[str, Any]:
    user = await _get_user(db, tenant_id, user_id)
    wanted = sorted(set(roles) | {"user"})
    if SUPERADMIN in wanted:
        raise ApiError(status=422, code="unprocessable", title="Unprocessable", detail="superadmin is granted only through SUPERADMIN_EMAILS")
    found = {r.name: r for r in await db.scalars(select(Role).where(Role.tenant_id == tenant_id, Role.name.in_(wanted)))}
    unknown = [r for r in wanted if r not in found]
    if unknown:
        raise ApiError(status=422, code="unprocessable", title="Unprocessable", detail=f"Unknown role(s): {', '.join(unknown)}")
    current = (await _roles_by_user(db, [user.id]))[user.id]
    keep_super = SUPERADMIN in current
    if user.id == actor and not keep_super and "admin" in current and "admin" not in wanted:
        raise ApiError(status=409, code="conflict", title="Conflict", detail="You cannot remove your own admin role")
    managed = [r for r in current if r != SUPERADMIN]
    if sorted(managed) != wanted:
        await db.execute(
            delete(UserRole).where(
                UserRole.user_id == user.id,
                UserRole.role_id.in_(select(Role.id).where(Role.tenant_id == tenant_id, Role.name != SUPERADMIN)),
            )
        )
        for name in wanted:
            db.add(UserRole(user_id=user.id, role_id=found[name].id))
        await audit(db, tenant_id=tenant_id, actor=actor, action="user.roles", target=user.id, detail={"from": sorted(managed), "to": wanted})
        await db.commit()
    return await user_detail(db, tenant_id, user.id)


async def revoke_sessions(db: AsyncSession, redis, *, tenant_id: str, actor: str, user_id: str) -> dict[str, Any]:
    from identity_service.domain.auth_service import auth_service

    user = await _get_user(db, tenant_id, user_id)
    await audit(db, tenant_id=tenant_id, actor=actor, action="user.sessions_revoked", target=user.id)
    await auth_service._revoke_all_user_sessions(db, redis, user.id, reason="admin_revoked")
    return await user_detail(db, tenant_id, user.id)


async def audit_log(db: AsyncSession, tenant_id: str, *, target: str | None, action: str | None, limit: int, cursor: str | None) -> dict[str, Any]:
    query = select(AdminAuditLog).where(AdminAuditLog.tenant_id == tenant_id)
    if target:
        query = query.where(AdminAuditLog.target_user_id == target)
    if action:
        query = query.where(cast(AdminAuditLog.action, String).like(f"{action}%"))
    if cursor:
        query = query.where(AdminAuditLog.id < cursor)
    rows = list(await db.scalars(query.order_by(AdminAuditLog.id.desc()).limit(limit + 1)))
    has_more = len(rows) > limit
    rows = rows[:limit]
    return {
        "data": [_audit_view(a) for a in rows],
        "page": {"next_cursor": rows[-1].id if has_more else None, "limit": limit, "has_more": has_more},
    }
