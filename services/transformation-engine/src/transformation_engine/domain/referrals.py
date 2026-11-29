"""Referrals between the independent providers and facilities of one customer journey.

Who may do what (ABAC on top of the ``referrals:*`` permissions; parties are derived, never claimed):

- customer — the journey's owner: sees their referrals, accepts or declines, links shared records;
- referrer — staff of the practice that delivered a step of the journey (its booking named that
  provider or facility), or concierge coordinators (``concierge:coordinate``): create and cancel;
- recipient — staff of the receiving provider or facility: see the referral, accept or decline it.

Practice membership comes from provider-service on every request, so a member removed from a clinic
loses access at once. Anyone else gets 404, so a referral's existence never leaks. Coordinators see
logistics only: the free-text note is hidden from them.

Every change is persisted with an audit entry and an outbox event in the same transaction.
"""

from __future__ import annotations

import base64
import hashlib
import json
from dataclasses import dataclass, field
from datetime import datetime

from healuxa_py_common.errors import ApiError
from healuxa_py_common.events.envelope import EventActor
from healuxa_py_common.middleware.auth import Principal
from sqlalchemy import and_, func, or_, select, tuple_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from ulid import ULID

from transformation_engine.clients.organisations import (
    DirectoryUnavailable,
    Organisation,
    OrganisationDirectory,
)
from transformation_engine.clients.records import GrantDirectory, RecordsUnavailable
from transformation_engine.config import settings
from transformation_engine.domain import progress
from transformation_engine.domain import referral_rules as rules
from transformation_engine.domain.idempotency import hash_request_body, read_idempotent_response, store_idempotent_response
from transformation_engine.domain.plan_templates import STEP_FOLLOW_UP, STEP_REFERRAL
from transformation_engine.domain.schemas import (
    CustomerDecision,
    OrgRef,
    PageMeta,
    RecipientDecision,
    Referral as ReferralOut,
    ReferralCancel,
    ReferralCreate,
    ReferralHistoryEntry,
    ReferralList,
    ReferralShare,
    ReferralStep,
    ReferralSummary,
)
from transformation_engine.domain.security import utcnow
from transformation_engine.events.publisher import event_publisher
from transformation_engine.infra.models import (
    TERMINAL_JOURNEY_STATUSES,
    Journey,
    Milestone,
    Phase,
    Referral,
    ReferralEvent,
)

COORDINATE_PERMISSION = "concierge:coordinate"
SUPERVISE_PERMISSION = "concierge:supervise"
MAX_OPEN_REFERRALS_PER_JOURNEY = 20
MAX_SHARED_GRANTS = 20

CATEGORY_TITLES = {
    "lab": "Laboratory tests",
    "imaging": "Imaging",
    "specialist": "Specialist visit",
    "treatment": "Treatment",
    "follow_up": "Follow-up visit",
}

# Caller-facing action names (``allowed_actions``).
ACT_CUSTOMER = "customer_decision"
ACT_RECIPIENT = "recipient_decision"
ACT_CANCEL = "cancel"
ACT_SHARE = "share"

Org = tuple[str, str]  # (type, id)


def not_found() -> ApiError:
    return ApiError(status=404, code="not_found", title="Not found", detail="Referral not found")


def forbidden(detail: str) -> ApiError:
    return ApiError(status=403, code="forbidden", title="Forbidden", detail=detail)


def conflict(detail: str) -> ApiError:
    return ApiError(status=409, code="conflict", title="Conflict", detail=detail)


def unprocessable(detail: str, field_name: str, code: str = "invalid") -> ApiError:
    return ApiError(
        status=422,
        code="validation_error",
        title="Validation failed",
        detail=detail,
        errors=[{"field": field_name, "code": code, "message": detail}],
    )


def unavailable() -> ApiError:
    return ApiError(
        status=503,
        code="service_unavailable",
        title="Service unavailable",
        detail="Practice membership could not be verified; try again shortly",
    )


def _facility_roles() -> frozenset[str]:
    return frozenset(r.strip() for r in settings.referral_facility_roles.split(",") if r.strip())


@dataclass(frozen=True)
class Access:
    """The caller's relationship to referrals: their own user id, the practices they act for now, and
    whether they coordinate for the platform."""

    principal: Principal
    orgs: frozenset[Org] = field(default_factory=frozenset)
    org_names: dict[Org, str] = field(default_factory=dict)

    @property
    def is_coordinator(self) -> bool:
        perms = self.principal.permissions
        return COORDINATE_PERMISSION in perms or SUPERVISE_PERMISSION in perms

    def is_customer(self, referral: Referral) -> bool:
        return referral.user_id == self.principal.user_id

    def is_recipient(self, referral: Referral) -> bool:
        return (referral.recipient_type, referral.recipient_id) in self.orgs

    def is_referrer(self, referral: Referral) -> bool:
        return referral.referrer_type != "concierge" and (referral.referrer_type, referral.referrer_id) in self.orgs

    def is_party(self, referral: Referral) -> bool:
        return self.is_customer(referral) or self.is_recipient(referral) or self.is_referrer(referral)

    def can_view(self, referral: Referral) -> bool:
        if referral.tenant_id != self.principal.tenant_id:
            return False
        return self.is_party(referral) or self.is_coordinator

    def actor(self) -> EventActor:
        return EventActor(type="user", id=self.principal.user_id)


async def load_access(directory: OrganisationDirectory, principal: Principal) -> Access:
    """Resolve the practices the caller acts for (fails closed with 503)."""
    try:
        actor = await directory.actor(principal.tenant_id, principal.user_id)
    except DirectoryUnavailable as exc:
        raise unavailable() from exc
    orgs: set[Org] = set()
    for provider in actor.providers:
        if provider.status == "active":
            orgs.add(("provider", provider.id))
    roles = _facility_roles()
    for facility in actor.facilities:
        if facility.status == "active" and facility.role in roles:
            orgs.add(("facility", facility.id))
    return Access(principal=principal, orgs=frozenset(orgs))


def _iso(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


def _allowed_actions(access: Access, referral: Referral) -> list[str]:
    possible = rules.allowed_actions(referral.status, referral.recipient_status)
    actions: list[str] = []
    if access.is_customer(referral):
        if rules.CUSTOMER_ACCEPTED in possible:
            actions.append(ACT_CUSTOMER)
        if rules.RECORDS_SHARED in possible:
            actions.append(ACT_SHARE)
    if access.is_recipient(referral) and rules.RECIPIENT_ACCEPTED in possible:
        actions.append(ACT_RECIPIENT)
    if (access.is_referrer(referral) or access.is_coordinator) and rules.CANCELLED_ACTION in possible:
        actions.append(ACT_CANCEL)
    return actions


def _to_schema(
    access: Access,
    referral: Referral,
    step: Milestone | None,
    history: list[ReferralEvent] | None = None,
) -> ReferralOut:
    # Coordinators see logistics; the note and the shared-record links are for the parties.
    party = access.is_party(referral)
    return ReferralOut(
        id=referral.id,
        journey_id=referral.journey_id,
        user_id=referral.user_id,
        source_milestone_id=referral.source_milestone_id,
        referrer=OrgRef(type=referral.referrer_type, id=referral.referrer_id, name=referral.referrer_name),  # type: ignore[arg-type]
        recipient=OrgRef(type=referral.recipient_type, id=referral.recipient_id, name=referral.recipient_name),  # type: ignore[arg-type]
        service_category=referral.service_category,  # type: ignore[arg-type]
        note=referral.note if party else None,
        status=referral.status,  # type: ignore[arg-type]
        recipient_status=referral.recipient_status,  # type: ignore[arg-type]
        appointment_id=referral.appointment_id,
        shared_grant_ids=list(referral.shared_grant_ids or []) if (access.is_customer(referral) or access.is_recipient(referral)) else [],
        step=(
            ReferralStep(
                milestone_id=step.id,
                status=step.status,  # type: ignore[arg-type]
                care_state=rules.care_state(step.status, referral.status),  # type: ignore[arg-type]
                scheduled_at=_iso(step.scheduled_at),
                completed_at=_iso(step.completed_at),
                depends_on_milestone_id=step.depends_on_milestone_id,
            )
            if step is not None
            else None
        ),
        allowed_actions=_allowed_actions(access, referral),
        created_at=referral.created_at.isoformat(),
        updated_at=referral.updated_at.isoformat(),
        history=(
            [
                ReferralHistoryEntry(
                    action=e.action,  # type: ignore[arg-type]
                    actor_type=e.actor_type,  # type: ignore[arg-type]
                    status=e.to_status,  # type: ignore[arg-type]
                    recipient_status=e.recipient_status,  # type: ignore[arg-type]
                    reason=e.reason,
                    at=e.at.isoformat(),
                )
                for e in history
            ]
            if history is not None
            else None
        ),
    )


def _event_payload(referral: Referral) -> dict:
    payload: dict = {
        "referral_id": referral.id,
        "journey_id": referral.journey_id,
        "user_id": referral.user_id,
        "referrer_type": referral.referrer_type,
        "referred_by": referral.referred_by,
        "recipient_type": referral.recipient_type,
        "recipient_id": referral.recipient_id,
        "service_category": referral.service_category,
        "status": referral.status,
        "recipient_status": referral.recipient_status,
    }
    if referral.referrer_id:
        payload["referrer_id"] = referral.referrer_id
    if referral.milestone_id:
        payload["milestone_id"] = referral.milestone_id
    if referral.appointment_id:
        payload["appointment_id"] = referral.appointment_id
    return payload


async def record_change(
    db: AsyncSession,
    referral: Referral,
    *,
    action: str,
    actor_type: str,
    actor: EventActor,
    now: datetime,
    from_status: str | None,
    reason: str | None = None,
) -> None:
    """Append the audit entry and stage the domain event for a change already applied to ``referral``."""
    referral.updated_at = now
    db.add(
        ReferralEvent(
            id=str(ULID()),
            referral_id=referral.id,
            tenant_id=referral.tenant_id,
            action=action,
            actor_type=actor_type,
            actor_id=actor.id,
            from_status=from_status,
            to_status=referral.status,
            recipient_status=referral.recipient_status,
            reason=reason,
            at=now,
        )
    )
    if action == rules.CREATED:
        payload = {**_event_payload(referral), "created_at": now.isoformat()}
        if referral.source_milestone_id:
            payload["source_milestone_id"] = referral.source_milestone_id
        await event_publisher.publish(
            db=db, event_type="journey.referral_created", tenant_id=referral.tenant_id, payload=payload, actor=actor
        )
        return
    payload = {**_event_payload(referral), "action": action, "actor_type": actor_type, "changed_at": now.isoformat()}
    if reason:
        payload["reason"] = reason
    await event_publisher.publish(
        db=db, event_type="journey.referral_status_changed", tenant_id=referral.tenant_id, payload=payload, actor=actor
    )


async def transition(
    db: AsyncSession,
    referral: Referral,
    action: str,
    *,
    actor_type: str,
    actor: EventActor,
    now: datetime,
    reason: str | None = None,
) -> None:
    """Apply a state-machine action (raises ``TransitionError``) and record it."""
    before = referral.status
    result = rules.apply(referral.status, referral.recipient_status, action)
    referral.status = result.status
    referral.recipient_status = result.recipient_status
    await record_change(db, referral, action=action, actor_type=actor_type, actor=actor, now=now, from_status=before, reason=reason)


def _target_phase(phases: list[Phase], source: Milestone) -> Phase | None:
    """The source step's stage while it is still open, else the current stage, else the last one.
    A new step never reopens a finished stage."""
    by_id = {p.id: p for p in phases}
    source_phase = by_id.get(source.phase_id or "")
    if source_phase is not None and source_phase.status != "completed":
        return source_phase
    current = next((p for p in phases if p.status == "in_progress"), None)
    return current or (phases[-1] if phases else None)


def _scoped_key(principal: Principal, operation: str, key: str) -> str:
    """Idempotency keys are per caller and per operation, so two users' keys never collide."""
    digest = hashlib.sha256(f"{principal.tenant_id}|{principal.user_id}|{operation}|{key}".encode()).hexdigest()
    return f"ref:{digest}"


def _encode_cursor(created_at: datetime, rid: str) -> str:
    raw = json.dumps({"c": created_at.isoformat(), "i": rid}).encode()
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def _decode_cursor(cursor: str) -> tuple[datetime, str]:
    try:
        data = json.loads(base64.urlsafe_b64decode(cursor + "=" * (-len(cursor) % 4)))
        return datetime.fromisoformat(data["c"]), str(data["i"])
    except (ValueError, KeyError, TypeError) as exc:
        raise unprocessable("Invalid cursor", "cursor") from exc


class ReferralService:
    def __init__(self, directory: OrganisationDirectory, grants: GrantDirectory | None = None) -> None:
        self._directory = directory
        self._grants = grants

    # ── helpers ──────────────────────────────────────────────────────────────────────────────────

    async def _access(self, principal: Principal) -> Access:
        return await load_access(self._directory, principal)

    async def _access_for(self, principal: Principal, referral: Referral) -> Access:
        """Customers acting on their own referral need no remote lookup."""
        if referral.user_id == principal.user_id:
            return Access(principal=principal)
        return await self._access(principal)

    async def _get_visible(self, db: AsyncSession, principal: Principal, referral_id: str, *, lock: bool = False) -> tuple[Referral, Access]:
        """The referral if the caller is a party (else 404). With ``lock``, membership is resolved first
        (no row lock is held during the provider-service call), then the step and the referral are
        locked in that order, the same order the appointment-event projection uses."""
        referral = await db.get(Referral, referral_id) if len(referral_id) == 26 else None
        if referral is None or referral.tenant_id != principal.tenant_id:
            raise not_found()
        access = await self._access_for(principal, referral)
        if not access.can_view(referral):
            raise not_found()
        if lock:
            if referral.milestone_id:
                await db.get(Milestone, referral.milestone_id, with_for_update=True, populate_existing=True)
            referral = await db.get(Referral, referral_id, with_for_update=True, populate_existing=True)
            if referral is None:
                raise not_found()
        return referral, access

    async def _organisation(self, principal: Principal, org_type: str, org_id: str) -> Organisation | None:
        try:
            return await self._directory.organisation(principal.tenant_id, org_type, org_id)  # type: ignore[arg-type]
        except DirectoryUnavailable as exc:
            raise unavailable() from exc

    async def _replay(self, db: AsyncSession, principal: Principal, op: str, key: str | None, body: dict) -> tuple[str | None, str, dict | None]:
        request_hash = hash_request_body(body)
        if not key:
            return None, request_hash, None
        scoped = _scoped_key(principal, op, key)
        return scoped, request_hash, await read_idempotent_response(db, scoped, request_hash=request_hash)

    async def _finish(self, db: AsyncSession, scoped: str | None, request_hash: str, status_code: int, out: ReferralOut) -> ReferralOut:
        if not scoped:
            await db.commit()
            return out
        try:
            await store_idempotent_response(
                db, scoped, request_hash=request_hash, status_code=status_code, response_body=out.model_dump(mode="json")
            )
        except IntegrityError:
            # A concurrent request with the same key won: undo ours and answer with its response.
            await db.rollback()
            cached = await read_idempotent_response(db, scoped, request_hash=request_hash)
            if cached is None:
                raise conflict("A request with this Idempotency-Key is still in progress") from None
            return ReferralOut(**cached)
        return out

    async def _history(self, db: AsyncSession, referral_id: str) -> list[ReferralEvent]:
        rows = await db.scalars(
            select(ReferralEvent).where(ReferralEvent.referral_id == referral_id).order_by(ReferralEvent.at.asc(), ReferralEvent.id.asc())
        )
        return list(rows)

    async def _step(self, db: AsyncSession, referral: Referral) -> Milestone | None:
        return await db.get(Milestone, referral.milestone_id) if referral.milestone_id else None

    async def _close_step(self, db: AsyncSession, referral: Referral, *, now: datetime, actor: EventActor) -> None:
        """A referral that will not happen cancels its step (a phase no longer waits for it), and the
        steps waiting for that step with it: they can no longer unlock. Their referrals are withdrawn
        (audited, notified) so the referring practice can refer again."""
        step = await self._step(db, referral)
        if step is None or step.status in ("completed", "scheduled", "in_progress"):
            return
        step.status = "cancelled"
        step.cancelled_at = now
        await self._cancel_dependents(db, step, now=now, actor=actor)
        await db.flush()
        journey = await db.get(Journey, referral.journey_id)
        if journey is not None:
            await progress.advance_phases(db, journey, now=now, actor=actor)

    async def _cancel_dependents(self, db: AsyncSession, step: Milestone, *, now: datetime, actor: EventActor, depth: int = 0) -> None:
        if depth > MAX_OPEN_REFERRALS_PER_JOURNEY:
            return  # a dependency chain cannot be longer than the journey's referrals
        waiting = (
            await db.scalars(
                select(Milestone)
                .where(Milestone.depends_on_milestone_id == step.id, Milestone.status.in_(("blocked", "pending")))
                .with_for_update()
            )
        ).all()
        for dependent in waiting:
            dependent.status = "cancelled"
            dependent.cancelled_at = now
            if dependent.referral_id:
                other = await db.get(Referral, dependent.referral_id, with_for_update=True)
                if other is not None and rules.CANCELLED_ACTION in rules.allowed_actions(other.status, other.recipient_status):
                    await transition(db, other, rules.CANCELLED_ACTION, actor_type="system", actor=actor, now=now)
            await self._cancel_dependents(db, dependent, now=now, actor=actor, depth=depth + 1)

    # ── create ───────────────────────────────────────────────────────────────────────────────────

    async def create(self, db: AsyncSession, principal: Principal, body: ReferralCreate, *, idempotency_key: str | None) -> ReferralOut:
        scoped, request_hash, cached = await self._replay(db, principal, "create", idempotency_key, body.model_dump(mode="json"))
        if cached:
            # A replay never outlives the caller's access: re-check it before answering.
            await self._get_visible(db, principal, str(cached.get("id", "")))
            return ReferralOut(**cached)

        source = await db.get(Milestone, body.source_milestone_id)
        journey = await db.get(Journey, source.journey_id) if source else None
        if source is None or journey is None or journey.tenant_id != principal.tenant_id:
            raise not_found()
        access = await self._access(principal)

        # Who refers: a practice that delivered the source step, or a platform coordinator.
        involved: set[Org] = set()
        if source.provider_id:
            involved.add(("provider", source.provider_id))
        if source.facility_id:
            involved.add(("facility", source.facility_id))
        candidates = sorted(involved & access.orgs)
        referrer: Org | None
        if body.referrer_type and body.referrer_id:
            referrer = (body.referrer_type, body.referrer_id)
            if referrer not in candidates:
                if not candidates and not access.is_coordinator:
                    raise not_found()
                raise forbidden("You can only refer on behalf of a practice that delivered this step")
        elif candidates:
            # Acting for both the practitioner and the clinic of the step: the practitioner refers.
            referrer = next((c for c in candidates if c[0] == "provider"), candidates[0])
        elif access.is_coordinator:
            referrer = None
        else:
            # Not involved in this journey: indistinguishable from a step that does not exist.
            raise not_found()

        if journey.status in TERMINAL_JOURNEY_STATUSES:
            raise conflict("This journey has ended")
        if referrer is not None and source.status not in ("scheduled", "in_progress", "completed"):
            raise conflict("Refer from a step that has been booked or completed")
        if body.recipient_type == (referrer[0] if referrer else None) and body.recipient_id == (referrer[1] if referrer else None):
            raise unprocessable("A practice cannot refer to itself", "recipient_id", "self_referral")

        dependency: Milestone | None = None
        if body.depends_on_milestone_id:
            dependency = await db.get(Milestone, body.depends_on_milestone_id)
            if dependency is None or dependency.journey_id != journey.id:
                raise unprocessable("The step this one waits for must be in the same journey", "depends_on_milestone_id", "unknown_milestone")
            if dependency.status == "cancelled":
                raise unprocessable("The step this one waits for was cancelled", "depends_on_milestone_id", "cancelled_milestone")

        open_count = await db.scalar(
            select(func.count()).select_from(Referral).where(Referral.journey_id == journey.id, Referral.status.in_(rules.OPEN))
        )
        if (open_count or 0) >= MAX_OPEN_REFERRALS_PER_JOURNEY:
            raise conflict("This journey has too many open referrals")

        recipient = await self._organisation(principal, body.recipient_type, body.recipient_id)
        if recipient is None or not recipient.can_receive:
            raise unprocessable("This provider or facility cannot receive referrals", "recipient_id", "unknown_recipient")
        referrer_name: str | None = None
        if referrer is not None:
            org = await self._organisation(principal, referrer[0], referrer[1])
            referrer_name = org.name if org else None

        now = utcnow()
        phases = await progress.ordered_phases(db, journey.id)
        phase = _target_phase(phases, source)
        steps = await progress.ordered_milestones(db, journey.id)
        referral_id = str(ULID())
        step = Milestone(
            id=str(ULID()),
            journey_id=journey.id,
            phase_id=phase.id if phase else None,
            title=f"{CATEGORY_TITLES[body.service_category]} — {recipient.name}"[:512],
            code=STEP_REFERRAL,
            goal=source.goal,
            service_category=body.service_category,
            # Directly after the source step (or its dependency) in the plan order.
            sequence=max([source.sequence or 0, dependency.sequence if dependency else 0]) + 1,
            status=rules.step_status_for_new_referral(dependency.status if dependency else None),
            provider_id=recipient.id if recipient.type == "provider" else None,
            facility_id=recipient.id if recipient.type == "facility" else None,
            party_name=recipient.name[:160],
            depends_on_milestone_id=dependency.id if dependency else None,
            referral_id=referral_id,
        )
        # Keep the plan order stable: later steps move down one place.
        for later in steps:
            if (later.sequence or 0) >= step.sequence:
                later.sequence = (later.sequence or 0) + 1
        db.add(step)
        await db.flush()
        referral = Referral(
            id=referral_id,
            tenant_id=journey.tenant_id,
            journey_id=journey.id,
            user_id=journey.user_id,
            source_milestone_id=source.id,
            milestone_id=step.id,
            referrer_type=referrer[0] if referrer else "concierge",
            referrer_id=referrer[1] if referrer else None,
            referrer_name=referrer_name,
            referred_by=principal.user_id,
            recipient_type=recipient.type,
            recipient_id=recipient.id,
            recipient_name=recipient.name[:160],
            service_category=body.service_category,
            note=(body.note or "").strip() or None,
            status=rules.PENDING,
            recipient_status=rules.PENDING,
            shared_grant_ids=[],
            created_at=now,
            updated_at=now,
        )
        db.add(referral)
        await db.flush()
        await record_change(
            db,
            referral,
            action=rules.CREATED,
            actor_type="concierge" if referrer is None else referrer[0],
            actor=access.actor(),
            now=now,
            from_status=None,
        )
        await event_publisher.publish(
            db=db,
            event_type="journey.roadmap_updated",
            tenant_id=journey.tenant_id,
            payload={"journey_id": journey.id, "user_id": journey.user_id, "milestone_count": len(steps) + 1, "reason": "referral"},
            actor=access.actor(),
        )
        await progress.advance_phases(db, journey, now=now, actor=access.actor())
        out = _to_schema(access, referral, step)
        return await self._finish(db, scoped, request_hash, 201, out)

    # ── reads ────────────────────────────────────────────────────────────────────────────────────

    async def get(self, db: AsyncSession, principal: Principal, referral_id: str) -> ReferralOut:
        referral, access = await self._get_visible(db, principal, referral_id)
        return _to_schema(access, referral, await self._step(db, referral), await self._history(db, referral.id))

    async def _scope(self, principal: Principal, provider_id: str | None, facility_id: str | None) -> tuple[Access, frozenset[Org]]:
        access = await self._access(principal)
        if provider_id or facility_id:
            wanted: Org = ("provider", provider_id) if provider_id else ("facility", facility_id)  # type: ignore[assignment]
            if wanted not in access.orgs:
                raise forbidden("You do not act for this practice")
            return access, frozenset({wanted})
        return access, access.orgs

    async def list(
        self,
        db: AsyncSession,
        principal: Principal,
        *,
        view: str,
        open_only: bool,
        provider_id: str | None,
        facility_id: str | None,
        journey_id: str | None,
        limit: int,
        cursor: str | None,
    ) -> ReferralList:
        limit = max(1, min(limit, 100))
        query = select(Referral).where(Referral.tenant_id == principal.tenant_id)
        if view == "customer":
            access = Access(principal=principal)
            query = query.where(Referral.user_id == principal.user_id)
        elif view in ("incoming", "outgoing"):
            access, orgs = await self._scope(principal, provider_id, facility_id)
            if not orgs:
                return ReferralList(data=[], page=PageMeta(limit=limit, has_more=False))
            pairs = [(t, i) for t, i in orgs]
            column = (
                tuple_(Referral.recipient_type, Referral.recipient_id)
                if view == "incoming"
                else tuple_(Referral.referrer_type, Referral.referrer_id)
            )
            query = query.where(column.in_(pairs))
        else:  # all: platform coordinators
            access = await self._access(principal)
            if not access.is_coordinator:
                raise forbidden("Requires concierge:coordinate")
        if journey_id:
            query = query.where(Referral.journey_id == journey_id)
        if open_only:
            query = query.where(Referral.status.in_(rules.OPEN))
        if cursor:
            c_at, c_id = _decode_cursor(cursor)
            query = query.where(or_(Referral.created_at < c_at, and_(Referral.created_at == c_at, Referral.id < c_id)))
        rows = list((await db.scalars(query.order_by(Referral.created_at.desc(), Referral.id.desc()).limit(limit + 1))).all())
        has_more = len(rows) > limit
        rows = rows[:limit]
        steps = {}
        ids = [r.milestone_id for r in rows if r.milestone_id]
        if ids:
            steps = {m.id: m for m in (await db.scalars(select(Milestone).where(Milestone.id.in_(ids)))).all()}
        return ReferralList(
            data=[_to_schema(access, r, steps.get(r.milestone_id or "")) for r in rows],
            page=PageMeta(
                limit=limit,
                has_more=has_more,
                next_cursor=_encode_cursor(rows[-1].created_at, rows[-1].id) if has_more and rows else None,
            ),
        )

    async def summary(self, db: AsyncSession, principal: Principal, *, provider_id: str | None, facility_id: str | None) -> ReferralSummary:
        _, orgs = await self._scope(principal, provider_id, facility_id)
        if not orgs:
            return ReferralSummary(incoming_needs_action=0, incoming_open=0, outgoing_awaiting_customer=0, outgoing_open=0, follow_ups_due=0)
        pairs = [(t, i) for t, i in orgs]
        base = select(func.count()).select_from(Referral).where(Referral.tenant_id == principal.tenant_id)
        incoming = base.where(tuple_(Referral.recipient_type, Referral.recipient_id).in_(pairs), Referral.status.in_(rules.OPEN))
        outgoing = base.where(tuple_(Referral.referrer_type, Referral.referrer_id).in_(pairs), Referral.status.in_(rules.OPEN))
        provider_ids = [i for t, i in orgs if t == "provider"]
        facility_ids = [i for t, i in orgs if t == "facility"]
        # Follow-ups due: follow-up steps not yet booked, in active journeys this practice delivered a step of.
        delivered = select(Milestone.journey_id).where(
            Milestone.status == "completed",
            or_(Milestone.provider_id.in_(provider_ids or [""]), Milestone.facility_id.in_(facility_ids or [""])),
        )
        follow_ups = (
            select(func.count())
            .select_from(Milestone)
            .join(Journey, Journey.id == Milestone.journey_id)
            .where(
                Journey.tenant_id == principal.tenant_id,
                Journey.status.notin_(TERMINAL_JOURNEY_STATUSES),
                Milestone.journey_id.in_(delivered),
                or_(Milestone.code == STEP_FOLLOW_UP, and_(Milestone.code == STEP_REFERRAL, Milestone.service_category == "follow_up")),
                Milestone.status == "pending",
            )
        )
        return ReferralSummary(
            incoming_needs_action=await db.scalar(incoming.where(Referral.recipient_status == rules.PENDING)) or 0,
            incoming_open=await db.scalar(incoming) or 0,
            outgoing_awaiting_customer=await db.scalar(outgoing.where(Referral.status == rules.PENDING)) or 0,
            outgoing_open=await db.scalar(outgoing) or 0,
            follow_ups_due=await db.scalar(follow_ups) or 0,
        )

    # ── decisions ────────────────────────────────────────────────────────────────────────────────

    async def _act(
        self,
        db: AsyncSession,
        principal: Principal,
        referral_id: str,
        op: str,
        body: dict,
        idempotency_key: str | None,
        apply,
    ) -> ReferralOut:
        scoped, request_hash, cached = await self._replay(db, principal, f"{op}:{referral_id}", idempotency_key, body)
        if cached:
            await self._get_visible(db, principal, referral_id)  # access is re-checked on every replay
            return ReferralOut(**cached)
        referral, access = await self._get_visible(db, principal, referral_id, lock=True)
        try:
            await apply(referral, access, utcnow())
        except rules.TransitionError as exc:
            raise conflict(str(exc)) from exc
        out = _to_schema(access, referral, await self._step(db, referral))
        return await self._finish(db, scoped, request_hash, 200, out)

    async def customer_decision(self, db: AsyncSession, principal: Principal, referral_id: str, body: CustomerDecision, *, idempotency_key: str | None) -> ReferralOut:
        async def apply(referral: Referral, access: Access, now: datetime) -> None:
            if not access.is_customer(referral):
                raise forbidden("Only the customer can accept or decline this referral")
            action = rules.CUSTOMER_ACCEPTED if body.decision == "accept" else rules.CUSTOMER_DECLINED
            await transition(db, referral, action, actor_type="customer", actor=access.actor(), now=now)
            if referral.status == rules.DECLINED:
                await self._close_step(db, referral, now=now, actor=access.actor())

        return await self._act(db, principal, referral_id, "customer", body.model_dump(), idempotency_key, apply)

    async def recipient_decision(self, db: AsyncSession, principal: Principal, referral_id: str, body: RecipientDecision, *, idempotency_key: str | None) -> ReferralOut:
        async def apply(referral: Referral, access: Access, now: datetime) -> None:
            if not access.is_recipient(referral):
                raise forbidden("Only the receiving practice can accept or decline this referral")
            action = rules.RECIPIENT_ACCEPTED if body.decision == "accept" else rules.RECIPIENT_DECLINED
            await transition(db, referral, action, actor_type=referral.recipient_type, actor=access.actor(), now=now, reason=body.reason)
            if referral.status == rules.REJECTED:
                await self._close_step(db, referral, now=now, actor=access.actor())

        return await self._act(db, principal, referral_id, "recipient", body.model_dump(), idempotency_key, apply)

    async def cancel(self, db: AsyncSession, principal: Principal, referral_id: str, body: ReferralCancel, *, idempotency_key: str | None) -> ReferralOut:
        async def apply(referral: Referral, access: Access, now: datetime) -> None:
            if access.is_referrer(referral):
                actor_type = referral.referrer_type
            elif access.is_coordinator:
                actor_type = "concierge"
            else:
                raise forbidden("Only the referring practice or a coordinator can cancel this referral")
            await transition(db, referral, rules.CANCELLED_ACTION, actor_type=actor_type, actor=access.actor(), now=now, reason=body.reason)
            await self._close_step(db, referral, now=now, actor=access.actor())

        return await self._act(db, principal, referral_id, "cancel", body.model_dump(), idempotency_key, apply)

    async def link_share(self, db: AsyncSession, principal: Principal, referral_id: str, body: ReferralShare, *, idempotency_key: str | None) -> ReferralOut:
        """Record that the customer shared records with the recipient. The grant lives in profile-service,
        which alone enforces it and its revocation; it is verified there first (owned by this customer,
        naming this referral's recipient, active). Only the customer's explicit action calls this."""
        referral, access = await self._get_visible(db, principal, referral_id)
        if not access.is_customer(referral):
            raise forbidden("Only the customer can share records")
        if body.grant_id not in (referral.shared_grant_ids or []):
            await self._verify_grant(principal, referral, body.grant_id)

        async def apply(referral: Referral, access: Access, now: datetime) -> None:
            if not access.is_customer(referral):
                raise forbidden("Only the customer can share records")
            grants = list(referral.shared_grant_ids or [])
            if body.grant_id in grants:
                return
            if len(grants) >= MAX_SHARED_GRANTS:
                raise conflict("Too many shares on this referral")
            before = referral.status
            rules.apply(referral.status, referral.recipient_status, rules.RECORDS_SHARED)  # validates state
            referral.shared_grant_ids = [*grants, body.grant_id]
            await record_change(
                db, referral, action=rules.RECORDS_SHARED, actor_type="customer", actor=access.actor(), now=now, from_status=before
            )

        return await self._act(db, principal, referral_id, "share", body.model_dump(), idempotency_key, apply)

    async def _verify_grant(self, principal: Principal, referral: Referral, grant_id: str) -> None:
        if self._grants is None:
            raise unavailable()
        try:
            facts = await self._grants.grant(principal.tenant_id, grant_id)
        except RecordsUnavailable as exc:
            raise ApiError(
                status=503, code="service_unavailable", title="Service unavailable", detail="The records service is unavailable; try again shortly"
            ) from exc
        if (
            facts is None
            or facts.user_id != referral.user_id
            or (facts.grantee_type, facts.grantee_id) != (referral.recipient_type, referral.recipient_id)
            or facts.status != "active"
        ):
            raise unprocessable("This grant does not share records with this referral's practice", "grant_id", "grant_mismatch")


async def referral_statuses(db: AsyncSession, journey_id: str) -> dict[str, str]:
    rows = await db.execute(select(Referral.id, Referral.status).where(Referral.journey_id == journey_id))
    return {rid: status for rid, status in rows.all()}
