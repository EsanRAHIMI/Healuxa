"""Access history and invitation checks shared by doctor-profile and facility invitations.

* :func:`record` appends to ``access_audit_log`` in the caller's transaction, so the history commits or
  rolls back together with the change it describes. Entries hold ids and enum values only.
* :func:`require_invited_account` is the server-side e-mail check for accepting any invitation: the
  signed-in account's sign-in e-mail must equal the invited address *and* be verified in identity-service.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from healuxa_py_common.errors import ApiError
from healuxa_py_common.middleware.auth import Principal
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from ulid import ULID

from provider_service.clients.services import get_services
from provider_service.domain.access import conflict, forbidden
from provider_service.infra.models import AccessAuditEntry

EntityType = Literal["provider", "facility"]

#: every action that can appear in the history (documented in provider.openapi.yaml AccessAuditEntry)
ACTIONS = (
    "invitation_created",
    "invitation_revoked",
    "invitation_accepted",
    "ownership_claimed",
    "ownership_transferred",
    "member_added",
    "member_updated",
    "member_removed",
)


async def record(
    db: AsyncSession,
    *,
    tenant_id: str,
    entity_type: EntityType,
    entity_id: str,
    action: str,
    actor_id: str,
    subject_user_id: str | None = None,
    invitation_id: str | None = None,
    detail: dict[str, Any] | None = None,
) -> None:
    assert action in ACTIONS, action
    db.add(
        AccessAuditEntry(
            id=str(ULID()),
            tenant_id=tenant_id,
            entity_type=entity_type,
            entity_id=entity_id,
            action=action,
            actor_id=actor_id,
            subject_user_id=subject_user_id,
            invitation_id=invitation_id,
            detail=detail or {},
        )
    )


class AccessAuditView(BaseModel):
    id: str
    action: str
    actor_id: str
    actor_name: str | None = None
    subject_user_id: str | None = None
    subject_name: str | None = None
    invitation_id: str | None = None
    detail: dict[str, Any]
    created_at: datetime


async def history(db: AsyncSession, tenant_id: str, entity_type: EntityType, entity_id: str, *, limit: int = 100) -> list[AccessAuditView]:
    rows = list(
        await db.scalars(
            select(AccessAuditEntry)
            .where(
                AccessAuditEntry.tenant_id == tenant_id,
                AccessAuditEntry.entity_type == entity_type,
                AccessAuditEntry.entity_id == entity_id,
            )
            .order_by(AccessAuditEntry.created_at.desc(), AccessAuditEntry.id.desc())
            .limit(limit)
        )
    )
    people = await get_services().profiles(tenant_id, list({u for r in rows for u in (r.actor_id, r.subject_user_id) if u}))

    def name(uid: str | None) -> str | None:
        p = people.get(uid or "") or {}
        return p.get("full_name") or p.get("username") or p.get("email")

    return [
        AccessAuditView(
            id=r.id,
            action=r.action,
            actor_id=r.actor_id,
            actor_name=name(r.actor_id),
            subject_user_id=r.subject_user_id,
            subject_name=name(r.subject_user_id),
            invitation_id=r.invitation_id,
            detail=dict(r.detail or {}),
            created_at=r.created_at,
        )
        for r in rows
    ]


def _email_problem(detail: str, reason: str) -> ApiError:
    # 403 with a machine-readable reason so clients can offer the right next step.
    return ApiError(
        status=403, code="forbidden", title="Forbidden", detail=detail, errors=[{"field": "email", "code": reason, "message": detail}]
    )


async def require_invited_account(principal: Principal, invited_email: str) -> None:
    """The signed-in account must sign in with ``invited_email`` and must have verified it."""
    me = (await get_services().profiles(principal.tenant_id, [principal.user_id])).get(principal.user_id)
    if me is None:
        raise conflict("Your account could not be checked right now; please try again in a minute")
    if (me.get("email") or "").strip().lower() != invited_email:
        raise _email_problem("Sign in with the e-mail address this invitation was sent to", "email_mismatch")
    if not me.get("email_verified"):
        raise _email_problem("Verify your e-mail address first, then open the invitation again", "email_unverified")


__all__ = ["record", "history", "require_invited_account", "AccessAuditView", "forbidden"]
