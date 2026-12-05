"""Doctor accounts — provider.openapi.yaml v3.15.

A doctor is a member account (e-mail + username) that owns a provider profile and manages it from the
provider portal. Two things keep that true:

* **Account type.** When an account creates or claims a profile, identity-service is told the account
  is a ``doctor`` (or ``clinic``) account, so it is listed and counted as one. Best effort and
  idempotent; :func:`backfill_account_types` repeats it for every owned profile at start-up.
* **Claiming.** A profile loaded by a catalogue import has no owner. Platform staff invite the doctor's
  e-mail; the doctor opens the link, signs in or registers with that e-mail, and the profile becomes
  theirs. One pending invitation per profile; the token is stored only as a hash.
* **Handover (v3.16).** A profile someone else created for the doctor (an assistant, a clinic manager)
  can be handed to the doctor: platform staff or the current owner invite the doctor's e-mail. The
  current owner keeps full access until the invitation is accepted. Acceptance, by an account whose
  verified sign-in e-mail is the invited one, moves ownership in one transaction: the profile id and
  everything linked to it (credentials, affiliations, services, availability, appointments, history)
  stay as they are, and the previous owner's direct access ends at once because every ownership check
  reads ``providers.user_id``. The change is recorded in ``access_audit_log``.
"""

from __future__ import annotations

import hashlib
import logging
import secrets
from datetime import datetime, timedelta
from typing import Literal

from healuxa_py_common.middleware.auth import Principal
from pydantic import BaseModel, Field
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from ulid import ULID

from provider_service.clients.services import get_services
from provider_service.domain import access_audit, schemas
from provider_service.domain.access import conflict, forbidden, is_provider_staff, not_found, owns_provider
from provider_service.domain.providers import _stage_status_event, get_provider, utcnow
from provider_service.infra.models import Provider, ProviderInvitation

logger = logging.getLogger(__name__)

CLAIM_DAYS = 14

# Identity account types: individual professionals are "doctor" accounts, clinics "clinic" accounts.
_ACCOUNT_TYPES = {
    "doctor": "doctor",
    "therapist": "doctor",
    "trainer": "doctor",
    "nutritionist": "doctor",
    "home_visit": "doctor",
    "clinic": "clinic",
}


def account_type_for(provider_type: str) -> str | None:
    return _ACCOUNT_TYPES.get(provider_type)


async def sync_account_type(provider: Provider) -> None:
    """Best effort: mark the owning account as a doctor/clinic account."""
    kind = account_type_for(provider.type)
    if provider.user_id and kind:
        await get_services().mark_account_type(tenant_id=provider.tenant_id, user_ids=[provider.user_id], account_type=kind)


async def backfill_account_types(session_factory) -> int:
    """Marks the owners of every existing profile (start-up). Returns how many owners were sent."""
    sent = 0
    async with session_factory() as db:
        rows = (await db.execute(select(Provider.tenant_id, Provider.type, Provider.user_id).where(Provider.user_id.is_not(None)))).all()
    groups: dict[tuple[str, str], list[str]] = {}
    for tenant_id, ptype, user_id in rows:
        kind = account_type_for(ptype)
        if kind:
            groups.setdefault((tenant_id, kind), []).append(user_id)
    for (tenant_id, kind), ids in groups.items():
        for i in range(0, len(ids), 200):
            if await get_services().mark_account_type(tenant_id=tenant_id, user_ids=ids[i : i + 200], account_type=kind):
                sent += len(ids[i : i + 200])
    return sent


# ── Owner info for the admin hub ───────────────────────────────────────────────────────────────


class OwnerAccount(BaseModel):
    user_id: str
    full_name: str | None = None
    username: str | None = None
    email: str | None = None


class PendingClaim(BaseModel):
    id: str
    email: str
    #: ``claim`` (unowned profile) or ``transfer`` (handover from the current owner)
    kind: Literal["claim", "transfer"] = "claim"
    created_at: datetime
    expires_at: datetime


async def owners(tenant_id: str, user_ids: list[str]) -> dict[str, OwnerAccount]:
    found = await get_services().profiles(tenant_id, list(dict.fromkeys(u for u in user_ids if u)))
    return {
        uid: OwnerAccount(user_id=uid, full_name=p.get("full_name"), username=p.get("username"), email=p.get("email"))
        for uid, p in found.items()
    }


async def pending_claims(db: AsyncSession, provider_ids: list[str]) -> dict[str, PendingClaim]:
    if not provider_ids:
        return {}
    rows = await db.scalars(
        select(ProviderInvitation).where(
            ProviderInvitation.provider_id.in_(provider_ids),
            ProviderInvitation.status == "pending",
            ProviderInvitation.expires_at > utcnow(),
        )
    )
    return {
        i.provider_id: PendingClaim(id=i.id, email=i.email, kind=i.kind, created_at=i.created_at, expires_at=i.expires_at)  # type: ignore[arg-type]
        for i in rows
    }


# ── Claim and handover invitations ─────────────────────────────────────────────────────────────


class ClaimInvitationInput(schemas.StrictModel):
    email: str = Field(max_length=320, pattern=schemas._EMAIL)
    #: language of the invitation e-mail
    locale: Literal["en", "ar", "fa"] = "en"


class ClaimInvitation(BaseModel):
    id: str
    provider_id: str
    email: str
    #: ``claim`` (unowned profile) or ``transfer`` (handover from the current owner)
    kind: Literal["claim", "transfer"] = "claim"
    status: Literal["pending", "accepted", "revoked"]
    created_at: datetime
    expires_at: datetime
    accepted_at: datetime | None = None
    revoked_at: datetime | None = None
    #: only in the response that creates it: the secret for the link (shown once)
    token: str | None = None
    #: only in the response that creates it: whether the e-mail was queued
    email_sent: bool | None = None


class ClaimPreview(BaseModel):
    provider_id: str
    display_name: str
    title: str | None
    type: str
    specialties: list[str]
    email: str
    kind: Literal["claim", "transfer"] = "claim"
    status: Literal["pending", "accepted", "revoked", "expired"]


class ClaimResult(BaseModel):
    provider_id: str
    display_name: str


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _schema(inv: ProviderInvitation, *, token: str | None = None) -> ClaimInvitation:
    return ClaimInvitation(
        id=inv.id,
        provider_id=inv.provider_id,
        email=inv.email,
        kind=inv.kind,  # type: ignore[arg-type]
        status=inv.status,  # type: ignore[arg-type]
        created_at=inv.created_at,
        expires_at=inv.expires_at,
        accepted_at=inv.accepted_at,
        revoked_at=inv.revoked_at,
        token=token,
    )


def _may_manage_ownership(principal: Principal, provider: Provider) -> bool:
    """Platform staff for any profile; the current owner for their own (to hand it to the doctor)."""
    return is_provider_staff(principal) or owns_provider(principal, provider)


async def _revoke_pending(db: AsyncSession, principal: Principal, provider: Provider) -> list[str]:
    now = utcnow()
    ids = list(
        (
            await db.scalars(
                update(ProviderInvitation)
                .where(ProviderInvitation.provider_id == provider.id, ProviderInvitation.status == "pending")
                .values(status="revoked", revoked_by=principal.user_id, revoked_at=now)
                .returning(ProviderInvitation.id)
            )
        ).all()
    )
    for inv_id in ids:
        await access_audit.record(
            db, tenant_id=provider.tenant_id, entity_type="provider", entity_id=provider.id, action="invitation_revoked",
            actor_id=principal.user_id, invitation_id=inv_id,
        )
    return ids


async def invite(db: AsyncSession, principal: Principal, provider_id: str, body: ClaimInvitationInput) -> ClaimInvitation:
    """Invite an e-mail to own the profile: a claim when it has no owner, otherwise a handover from the
    current owner (who keeps access until acceptance). A new invitation replaces a pending one."""
    provider = await get_provider(db, principal.tenant_id, provider_id, for_update=True)
    if not _may_manage_ownership(principal, provider):
        raise forbidden("Only platform staff or the profile's owner can invite the doctor to own this profile")
    if provider.status == "offboarded":
        raise conflict("This doctor was offboarded")
    email = body.email.strip().lower()
    if provider.user_id:
        owner = (await get_services().profiles(provider.tenant_id, [provider.user_id])).get(provider.user_id) or {}
        if (owner.get("email") or "").strip().lower() == email:
            raise conflict("This e-mail already owns the profile")
    await _revoke_pending(db, principal, provider)
    token = secrets.token_urlsafe(32)
    inv = ProviderInvitation(
        id=str(ULID()),
        tenant_id=provider.tenant_id,
        provider_id=provider.id,
        email=email,
        kind="transfer" if provider.user_id else "claim",
        previous_user_id=provider.user_id,
        token_hash=_hash(token),
        invited_by=principal.user_id,
        expires_at=utcnow() + timedelta(days=CLAIM_DAYS),
    )
    db.add(inv)
    try:
        await db.flush()
    except IntegrityError as exc:  # a concurrent invite for the same profile
        await db.rollback()
        raise conflict("Another invitation was just sent for this profile") from exc
    await access_audit.record(
        db, tenant_id=provider.tenant_id, entity_type="provider", entity_id=provider.id, action="invitation_created",
        actor_id=principal.user_id, invitation_id=inv.id, detail={"kind": inv.kind},
    )
    await db.commit()
    await db.refresh(inv)
    sent = await get_services().send_claim_invitation(
        tenant_id=inv.tenant_id, email=inv.email, provider_name=provider.display_name, token=token, invitation_id=inv.id, locale=body.locale
    )
    result = _schema(inv, token=token)
    result.email_sent = sent
    return result


async def current(db: AsyncSession, principal: Principal, provider_id: str) -> ClaimInvitation | None:
    """The pending (unexpired) ownership invitation of a profile, for its owner or platform staff."""
    provider = await get_provider(db, principal.tenant_id, provider_id)
    if not _may_manage_ownership(principal, provider):
        raise forbidden("Only platform staff or the profile's owner can see this")
    inv = await db.scalar(
        select(ProviderInvitation).where(
            ProviderInvitation.provider_id == provider.id,
            ProviderInvitation.status == "pending",
            ProviderInvitation.expires_at > utcnow(),
        )
    )
    return _schema(inv) if inv else None


async def revoke(db: AsyncSession, principal: Principal, provider_id: str) -> None:
    provider = await get_provider(db, principal.tenant_id, provider_id, for_update=True)
    if not _may_manage_ownership(principal, provider):
        raise forbidden("Only platform staff or the profile's owner can withdraw an invitation")
    await _revoke_pending(db, principal, provider)
    await db.commit()


async def access_history(db: AsyncSession, principal: Principal, provider_id: str) -> list[access_audit.AccessAuditView]:
    provider = await get_provider(db, principal.tenant_id, provider_id)
    if not _may_manage_ownership(principal, provider):
        raise forbidden("Only platform staff or the profile's owner can see this")
    return await access_audit.history(db, provider.tenant_id, "provider", provider.id)


async def _by_token(db: AsyncSession, tenant_id: str, token: str, *, for_update: bool = False) -> tuple[ProviderInvitation, Provider]:
    stmt = select(ProviderInvitation).where(ProviderInvitation.token_hash == _hash(token), ProviderInvitation.tenant_id == tenant_id)
    if for_update:
        stmt = stmt.with_for_update()
    inv = await db.scalar(stmt)
    provider = await db.get(Provider, inv.provider_id, with_for_update=for_update) if inv else None
    if inv is None or provider is None:
        raise not_found("Invitation")
    return inv, provider


def _status(inv: ProviderInvitation) -> str:
    return "expired" if inv.status == "pending" and inv.expires_at < utcnow() else inv.status


async def preview(db: AsyncSession, principal: Principal, token: str) -> ClaimPreview:
    inv, provider = await _by_token(db, principal.tenant_id, token)
    return ClaimPreview(
        provider_id=provider.id,
        display_name=provider.display_name,
        title=provider.title,
        type=provider.type,
        specialties=list(provider.specialties or []),
        email=inv.email,
        kind=inv.kind,  # type: ignore[arg-type]
        status=_status(inv),  # type: ignore[arg-type]
    )


async def accept(db: AsyncSession, principal: Principal, token: str) -> ClaimResult:
    """The signed-in account becomes the profile's owner, atomically. It must sign in with the invited
    e-mail, have verified it, and not already own a profile. For a handover the profile must still belong
    to the owner who was in place when the invitation was sent."""
    inv, provider = await _by_token(db, principal.tenant_id, token, for_update=True)
    if _status(inv) != "pending":
        raise conflict("This invitation is no longer valid")
    await access_audit.require_invited_account(principal, inv.email)
    if provider.user_id == principal.user_id:
        raise conflict("This profile already belongs to your account")
    if inv.kind == "transfer":
        if provider.user_id != inv.previous_user_id:
            raise conflict("The profile's ownership changed after this invitation was sent; ask for a new invitation")
    elif provider.user_id:
        raise conflict("This profile already belongs to an account")
    if provider.status == "offboarded":
        raise conflict("This doctor was offboarded")
    owned = await db.scalar(select(Provider.id).where(Provider.tenant_id == principal.tenant_id, Provider.user_id == principal.user_id))
    if owned:
        raise conflict("This account already has a provider profile")
    now = utcnow()
    previous_owner = provider.user_id
    provider.user_id = principal.user_id
    provider.version += 1
    provider.updated_at = now
    inv.status, inv.accepted_by, inv.accepted_at = "accepted", principal.user_id, now
    transfer = previous_owner is not None
    await access_audit.record(
        db, tenant_id=provider.tenant_id, entity_type="provider", entity_id=provider.id,
        action="ownership_transferred" if transfer else "ownership_claimed",
        actor_id=principal.user_id, subject_user_id=principal.user_id, invitation_id=inv.id,
        detail={"previous_user_id": previous_owner} if transfer else {},
    )
    # Carries the new owner id: notification-service re-links this profile's notices to them.
    await _stage_status_event(
        db, provider, principal, previous=provider.status, reason="ownership_transferred" if transfer else "profile_claimed"
    )
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise conflict("This account already has a provider profile") from exc
    await sync_account_type(provider)
    return ClaimResult(provider_id=provider.id, display_name=provider.display_name)
