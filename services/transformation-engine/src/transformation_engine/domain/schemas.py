from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from transformation_engine.domain.plan_templates import MAX_GOALS

GoalCode = Literal[
    "skin_health",
    "facial_aesthetics",
    "hair_restoration",
    "dental_smile",
    "weight_management",
    "fitness_recovery",
    "preventive_checkup",
    "longevity",
    "mental_wellbeing",
]

JourneyStatus = Literal[
    "draft",
    "onboarding",
    "active",
    "at_risk",
    "renewing",
    "completed",
    "churned",
]

MilestoneStatus = Literal["pending", "scheduled", "in_progress", "completed", "blocked", "cancelled"]

# Where a step stands across providers (derived): see domain/referral_rules.care_state.
CareState = Literal["planned", "locked", "referred", "booked", "done", "cancelled"]

PhaseStatus = Literal["pending", "in_progress", "completed"]

NextActionType = Literal["book", "assess", "renew", "upsell", "adherence", "follow_up", "contact", "review_referral"]

NextActionPriority = Literal["low", "medium", "high", "urgent"]


class Money(BaseModel):
    model_config = ConfigDict(extra="forbid")

    amount_minor: int
    currency: str = "AED"


class CreateJourney(BaseModel):
    model_config = ConfigDict(extra="forbid")

    user_id: str
    primary_goals: list[GoalCode] = Field(min_length=1, max_length=MAX_GOALS)
    target_completion: datetime | None = None

    @field_validator("primary_goals")
    @classmethod
    def _distinct_goals(cls, value: list[str]) -> list[str]:
        if len(set(value)) != len(value):
            raise ValueError("primary_goals must not repeat a goal")
        return value


class Journey(BaseModel):
    id: str
    user_id: str
    primary_goals: list[str]
    status: JourneyStatus
    health_index: float
    started_at: str
    ltv_projection: Money | None = None


class Milestone(BaseModel):
    id: str
    title: str
    status: MilestoneStatus
    due_at: str | None = None
    code: str | None = None
    goal: str | None = None
    phase_id: str | None = None
    sequence: int = 0
    service_category: str | None = None
    appointment_id: str | None = None
    scheduled_at: str | None = None
    completed_at: str | None = None
    care_state: CareState = "planned"
    provider_id: str | None = None
    facility_id: str | None = None
    party_name: str | None = None
    depends_on_milestone_id: str | None = None
    referral_id: str | None = None
    unlocked_at: str | None = None


class RoadmapPhase(BaseModel):
    id: str
    code: str | None = None
    name: str
    sequence: int
    status: PhaseStatus
    started_at: str | None = None
    completed_at: str | None = None
    milestones: list[Milestone] = Field(default_factory=list)


class Roadmap(BaseModel):
    journey_id: str
    phases: list[RoadmapPhase]


class NextAction(BaseModel):
    action_type: NextActionType
    priority: NextActionPriority
    due_at: str | None = None
    milestone_id: str | None = None
    milestone_code: str | None = None
    goal: str | None = None
    service_category: str | None = None
    referral_id: str | None = None
    party_name: str | None = None


class PageMeta(BaseModel):
    limit: int
    has_more: bool
    next_cursor: str | None = None


class MilestoneListResponse(BaseModel):
    data: list[Milestone]
    page: PageMeta


class JourneyHealth(BaseModel):
    health_index: float = Field(ge=0, le=1)
    status: JourneyStatus


# ── Referrals ────────────────────────────────────────────────────────────────────────────────────

OrgType = Literal["provider", "facility"]
ReferrerType = Literal["provider", "facility", "concierge"]
ReferralCategory = Literal["lab", "imaging", "specialist", "treatment", "follow_up"]
ReferralStatus = Literal["pending", "accepted", "declined", "rejected", "cancelled", "booked", "completed"]
RecipientStatus = Literal["pending", "accepted", "declined"]
ReferralAction = Literal[
    "created",
    "customer_accepted",
    "customer_declined",
    "recipient_accepted",
    "recipient_declined",
    "cancelled",
    "booked",
    "booking_released",
    "completed",
    "records_shared",
]
ReferralActorType = Literal["customer", "provider", "facility", "concierge", "system"]
ReferralView = Literal["customer", "incoming", "outgoing", "all"]
DeclineReason = Literal["no_capacity", "not_offered", "customer_preference", "other"]
_ID = r"^[0-9A-Za-z-]{10,36}$"


class ReferralCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source_milestone_id: str = Field(min_length=26, max_length=26)
    recipient_type: OrgType
    recipient_id: str = Field(pattern=_ID)
    service_category: ReferralCategory
    # Logistics only (what to bring, preparation the receiving practice asked for): never sent in
    # notifications and not shown to coordinators.
    note: str | None = Field(default=None, max_length=500)
    depends_on_milestone_id: str | None = Field(default=None, min_length=26, max_length=26)
    # The practice the caller refers on behalf of; required when they act for several.
    referrer_type: OrgType | None = None
    referrer_id: str | None = Field(default=None, pattern=_ID)


class OrgRef(BaseModel):
    type: ReferrerType
    id: str | None = None
    name: str | None = None


class ReferralStep(BaseModel):
    milestone_id: str
    status: MilestoneStatus
    care_state: CareState
    scheduled_at: str | None = None
    completed_at: str | None = None
    depends_on_milestone_id: str | None = None


class ReferralHistoryEntry(BaseModel):
    action: ReferralAction
    actor_type: ReferralActorType
    status: ReferralStatus
    recipient_status: RecipientStatus
    reason: str | None = None
    at: str


class Referral(BaseModel):
    id: str
    journey_id: str
    user_id: str
    source_milestone_id: str | None = None
    referrer: OrgRef
    recipient: OrgRef
    service_category: ReferralCategory
    note: str | None = None
    status: ReferralStatus
    recipient_status: RecipientStatus
    appointment_id: str | None = None
    shared_grant_ids: list[str] = Field(default_factory=list)
    step: ReferralStep | None = None
    # What the caller may do now (customer_decision, recipient_decision, cancel, share).
    allowed_actions: list[str] = Field(default_factory=list)
    created_at: str
    updated_at: str
    history: list[ReferralHistoryEntry] | None = None


class ReferralList(BaseModel):
    data: list[Referral]
    page: PageMeta


class CustomerDecision(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: Literal["accept", "decline"]


class RecipientDecision(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: Literal["accept", "decline"]
    reason: DeclineReason | None = None


class ReferralCancel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: DeclineReason | None = None


class ReferralShare(BaseModel):
    model_config = ConfigDict(extra="forbid")

    grant_id: str = Field(pattern=_ID)


class ReferralSummary(BaseModel):
    incoming_needs_action: int
    incoming_open: int
    outgoing_awaiting_customer: int
    outgoing_open: int
    follow_ups_due: int
