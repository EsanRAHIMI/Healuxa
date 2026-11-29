from __future__ import annotations

from datetime import datetime
from decimal import Decimal

from sqlalchemy import DateTime, ForeignKey, Integer, Numeric, String, Text, func
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from healuxa_py_common.events.outbox_sql import outbox_table
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


TERMINAL_JOURNEY_STATUSES = ("completed", "churned")


class Journey(Base):
    __tablename__ = "journeys"

    id: Mapped[str] = mapped_column(String(26), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    user_id: Mapped[str] = mapped_column(String(26), nullable=False, index=True)
    primary_goals: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="onboarding")
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    target_completion: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    health_index: Mapped[Decimal] = mapped_column(Numeric(4, 3), nullable=False, default=Decimal("1.000"))
    ltv_projection: Mapped[dict | None] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class Goal(Base):
    __tablename__ = "goals"

    id: Mapped[str] = mapped_column(String(26), primary_key=True)
    journey_id: Mapped[str] = mapped_column(String(26), ForeignKey("journeys.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(512), nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="active")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Phase(Base):
    __tablename__ = "phases"

    id: Mapped[str] = mapped_column(String(26), primary_key=True)
    journey_id: Mapped[str] = mapped_column(String(26), ForeignKey("journeys.id", ondelete="CASCADE"), index=True)
    code: Mapped[str | None] = mapped_column(String(32))
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    sequence: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="pending")
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Milestone(Base):
    __tablename__ = "milestones"

    id: Mapped[str] = mapped_column(String(26), primary_key=True)
    journey_id: Mapped[str] = mapped_column(String(26), ForeignKey("journeys.id", ondelete="CASCADE"), index=True)
    phase_id: Mapped[str | None] = mapped_column(String(26), ForeignKey("phases.id", ondelete="SET NULL"))
    title: Mapped[str] = mapped_column(String(512), nullable=False)
    # Plan step: `code` is the step type, `goal` the goal it serves, `service_category` the
    # provider-catalog category a booking for this step should come from.
    code: Mapped[str | None] = mapped_column(String(32))
    goal: Mapped[str | None] = mapped_column(String(64))
    service_category: Mapped[str | None] = mapped_column(String(80))
    sequence: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    appointment_id: Mapped[str | None] = mapped_column(String(36))
    scheduled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="pending")
    due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # Multi-provider coordination: who delivers the step (from its booking or its referral), the step it
    # waits for (``blocked`` until that one completes) and the referral that created it.
    provider_id: Mapped[str | None] = mapped_column(String(36))
    facility_id: Mapped[str | None] = mapped_column(String(36))
    party_name: Mapped[str | None] = mapped_column(String(160))
    depends_on_milestone_id: Mapped[str | None] = mapped_column(
        String(26), ForeignKey("milestones.id", ondelete="SET NULL"), index=True
    )
    referral_id: Mapped[str | None] = mapped_column(String(26))
    unlocked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Referral(Base):
    """A referral from one party in a journey to another provider or facility for one step of care.

    ``status`` follows the customer's decision and the booking; ``recipient_status`` is the receiving
    organisation's answer. Every change is appended to ``referral_events`` (the audit trail).
    """

    __tablename__ = "referrals"

    id: Mapped[str] = mapped_column(String(26), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False)
    journey_id: Mapped[str] = mapped_column(String(26), ForeignKey("journeys.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str] = mapped_column(String(26), nullable=False)
    source_milestone_id: Mapped[str | None] = mapped_column(String(26), ForeignKey("milestones.id", ondelete="SET NULL"))
    milestone_id: Mapped[str | None] = mapped_column(String(26), ForeignKey("milestones.id", ondelete="SET NULL"))
    referrer_type: Mapped[str] = mapped_column(String(16), nullable=False)
    referrer_id: Mapped[str | None] = mapped_column(String(36))
    referrer_name: Mapped[str | None] = mapped_column(String(160))
    referred_by: Mapped[str] = mapped_column(String(36), nullable=False)
    recipient_type: Mapped[str] = mapped_column(String(16), nullable=False)
    recipient_id: Mapped[str] = mapped_column(String(36), nullable=False)
    recipient_name: Mapped[str] = mapped_column(String(160), nullable=False)
    service_category: Mapped[str] = mapped_column(String(32), nullable=False)
    note: Mapped[str | None] = mapped_column(String(500))
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="pending")
    recipient_status: Mapped[str] = mapped_column(String(16), nullable=False, default="pending")
    appointment_id: Mapped[str | None] = mapped_column(String(36))
    shared_grant_ids: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class ReferralEvent(Base):
    """Append-only audit trail of a referral: who did what, in which capacity, and the resulting state."""

    __tablename__ = "referral_events"

    id: Mapped[str] = mapped_column(String(26), primary_key=True)
    referral_id: Mapped[str] = mapped_column(String(26), ForeignKey("referrals.id", ondelete="CASCADE"), index=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False)
    action: Mapped[str] = mapped_column(String(32), nullable=False)
    actor_type: Mapped[str] = mapped_column(String(16), nullable=False)
    actor_id: Mapped[str | None] = mapped_column(String(64))
    from_status: Mapped[str | None] = mapped_column(String(16))
    to_status: Mapped[str] = mapped_column(String(16), nullable=False)
    recipient_status: Mapped[str] = mapped_column(String(16), nullable=False)
    reason: Mapped[str | None] = mapped_column(String(32))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class NextAction(Base):
    __tablename__ = "next_actions"

    id: Mapped[str] = mapped_column(String(26), primary_key=True)
    journey_id: Mapped[str] = mapped_column(String(26), ForeignKey("journeys.id", ondelete="CASCADE"), index=True)
    action_type: Mapped[str] = mapped_column(String(32), nullable=False)
    priority: Mapped[str] = mapped_column(String(16), nullable=False, default="medium")
    due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="pending")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class OutcomeRecord(Base):
    __tablename__ = "outcome_records"

    id: Mapped[str] = mapped_column(String(26), primary_key=True)
    journey_id: Mapped[str] = mapped_column(String(26), ForeignKey("journeys.id", ondelete="CASCADE"), index=True)
    milestone_id: Mapped[str | None] = mapped_column(String(26), ForeignKey("milestones.id", ondelete="SET NULL"))
    metric_key: Mapped[str] = mapped_column(String(128), nullable=False)
    value: Mapped[Decimal] = mapped_column(Numeric(12, 4), nullable=False)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ReassessmentTrigger(Base):
    __tablename__ = "reassessment_triggers"

    id: Mapped[str] = mapped_column(String(26), primary_key=True)
    journey_id: Mapped[str] = mapped_column(String(26), ForeignKey("journeys.id", ondelete="CASCADE"), index=True)
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    triggered_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="pending")
    reason: Mapped[str | None] = mapped_column(String(64))


class IdempotencyRecord(Base):
    __tablename__ = "idempotency_records"

    key: Mapped[str] = mapped_column(String(128), primary_key=True)
    request_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    status_code: Mapped[int] = mapped_column(Integer, nullable=False)
    response_body: Mapped[dict] = mapped_column(JSONB, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


# Domain events staged in the business transaction; relayed by the outbox relay (py-common).
OUTBOX = outbox_table(Base.metadata)
