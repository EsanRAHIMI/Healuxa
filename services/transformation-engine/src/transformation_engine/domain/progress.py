"""Journey progression shared by the API and the event consumers.

Every function stages its changes and events in the caller's transaction and never commits.
"""

from __future__ import annotations

from datetime import datetime

from healuxa_py_common.events.envelope import EventActor
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from transformation_engine.domain import referral_rules as rules
from transformation_engine.domain.plan_templates import STEP_INTAKE
from transformation_engine.domain.security import utcnow
from transformation_engine.events.publisher import event_publisher
from transformation_engine.infra.models import Journey, Milestone, Phase, Referral


async def ordered_phases(db: AsyncSession, journey_id: str) -> list[Phase]:
    result = await db.execute(
        select(Phase).where(Phase.journey_id == journey_id).order_by(Phase.sequence.asc(), Phase.id.asc())
    )
    return list(result.scalars())


async def ordered_milestones(db: AsyncSession, journey_id: str) -> list[Milestone]:
    result = await db.execute(
        select(Milestone)
        .where(Milestone.journey_id == journey_id)
        .order_by(Milestone.sequence.asc(), Milestone.created_at.asc(), Milestone.id.asc())
    )
    return list(result.scalars())


async def complete_milestone(
    db: AsyncSession,
    journey: Journey,
    milestone: Milestone,
    *,
    now: datetime,
    actor: EventActor,
    appointment_id: str | None = None,
    provider_id: str | None = None,
) -> bool:
    """Complete a step once. Returns False (and stages nothing) when it was already completed."""
    if milestone.status == "completed":
        return False

    milestone.status = "completed"
    milestone.completed_at = now
    if appointment_id:
        milestone.appointment_id = appointment_id

    payload = {
        "journey_id": journey.id,
        "user_id": journey.user_id,
        "milestone_id": milestone.id,
        "completed_at": now.isoformat(),
    }
    if milestone.phase_id:
        payload["phase_id"] = milestone.phase_id
    if appointment_id:
        payload["appointment_id"] = appointment_id
    if provider_id:
        payload["provider_id"] = provider_id
    await event_publisher.publish(
        db=db,
        event_type="journey.milestone_completed",
        tenant_id=journey.tenant_id,
        payload=payload,
        actor=actor,
    )

    if milestone.code == STEP_INTAKE and journey.status == "onboarding":
        journey.status = "active"

    await db.flush()
    await sync_referral(db, milestone, rules.COMPLETED_ACTION, now=now, actor=actor)
    await unlock_dependents(db, journey, milestone, now=now, actor=actor)
    await advance_phases(db, journey, now=now, actor=actor)
    return True


async def sync_referral(db: AsyncSession, milestone: Milestone, action: str, *, now: datetime, actor: EventActor) -> None:
    """Project a booking change of a referred step onto its referral (no-op when not allowed).

    Audit entries carry the time the platform recorded the change (not the appointment's own
    timestamps), so the trail always reads in the order things were learned.
    """
    if not milestone.referral_id:
        return
    referral = await db.get(Referral, milestone.referral_id, with_for_update=True)
    if referral is None:
        return
    from transformation_engine.domain.referrals import transition  # circular at import time

    recorded_at = utcnow()
    if action == rules.COMPLETED_ACTION and referral.status in (rules.PENDING, rules.ACCEPTED) and milestone.appointment_id:
        # The completion arrived before (or without) its booking event: record the booking first.
        referral.appointment_id = milestone.appointment_id
        await transition(db, referral, rules.BOOKED_ACTION, actor_type="system", actor=actor, now=recorded_at)
    if action not in rules.allowed_actions(referral.status, referral.recipient_status):
        return
    if action == rules.BOOKED_ACTION:
        if referral.status == rules.BOOKED and referral.appointment_id == milestone.appointment_id:
            return  # the same booking moving through its lifecycle
        referral.appointment_id = milestone.appointment_id
    elif action == rules.BOOKING_RELEASED:
        referral.appointment_id = None
    await transition(db, referral, action, actor_type="system", actor=actor, now=recorded_at)


async def unlock_dependents(db: AsyncSession, journey: Journey, milestone: Milestone, *, now: datetime, actor: EventActor) -> None:
    """Steps waiting for ``milestone`` become bookable once it is completed."""
    result = await db.execute(
        select(Milestone)
        .where(Milestone.depends_on_milestone_id == milestone.id, Milestone.status == "blocked")
        .with_for_update()
    )
    for step in result.scalars():
        step.status = "pending"
        step.unlocked_at = now
        payload = {
            "journey_id": journey.id,
            "user_id": journey.user_id,
            "milestone_id": step.id,
            "depends_on_milestone_id": milestone.id,
            "unlocked_at": now.isoformat(),
        }
        if step.referral_id:
            referral = await db.get(Referral, step.referral_id)
            if referral is not None:
                payload.update(
                    {
                        "referral_id": referral.id,
                        "recipient_type": referral.recipient_type,
                        "recipient_id": referral.recipient_id,
                        "service_category": referral.service_category,
                    }
                )
        await event_publisher.publish(
            db=db, event_type="journey.milestone_unlocked", tenant_id=journey.tenant_id, payload=payload, actor=actor
        )
    await db.flush()


async def advance_phases(db: AsyncSession, journey: Journey, *, now: datetime, actor: EventActor) -> None:
    """A phase is complete when all its steps are; the first incomplete phase is the current one."""
    phases = await ordered_phases(db, journey.id)
    if not phases:
        return
    by_phase: dict[str, list[Milestone]] = {phase.id: [] for phase in phases}
    for milestone in await ordered_milestones(db, journey.id):
        if milestone.phase_id in by_phase:
            by_phase[milestone.phase_id].append(milestone)

    current_assigned = False
    for phase in phases:
        steps = by_phase[phase.id]
        # Cancelled steps (declined or withdrawn referrals) no longer hold a stage open.
        done = bool(steps) and all(step.status in rules.FINISHED_STEP_STATUSES for step in steps)
        if done and not current_assigned:
            if phase.status != "completed":
                phase.status = "completed"
                phase.started_at = phase.started_at or now
                phase.completed_at = now
                await event_publisher.publish(
                    db=db,
                    event_type="journey.phase_completed",
                    tenant_id=journey.tenant_id,
                    payload={
                        "journey_id": journey.id,
                        "user_id": journey.user_id,
                        "phase_id": phase.id,
                        "completed_at": now.isoformat(),
                    },
                    actor=actor,
                )
        elif not current_assigned:
            current_assigned = True
            if phase.status != "in_progress":
                phase.status = "in_progress"
                phase.started_at = phase.started_at or now
    await db.flush()
