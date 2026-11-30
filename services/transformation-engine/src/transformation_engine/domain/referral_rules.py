"""Referral state machine and the coordination state of a journey step. Pure functions, no I/O.

A referral has two independent answers:

- ``status`` — the customer's side and the booking: ``pending`` → ``accepted`` → ``booked`` →
  ``completed``; the customer may ``decline``; the referrer may ``cancel`` before a booking; the
  receiving organisation declining makes it ``rejected``. A released booking returns it to ``accepted``.
- ``recipient_status`` — the receiving provider or facility: ``pending`` → ``accepted`` | ``declined``.

Terminal statuses accept no further action (a new referral is made instead).
"""

from __future__ import annotations

from dataclasses import dataclass

PENDING = "pending"
ACCEPTED = "accepted"
DECLINED = "declined"
REJECTED = "rejected"
CANCELLED = "cancelled"
BOOKED = "booked"
COMPLETED = "completed"

STATUSES = (PENDING, ACCEPTED, DECLINED, REJECTED, CANCELLED, BOOKED, COMPLETED)
TERMINAL = frozenset({DECLINED, REJECTED, CANCELLED, COMPLETED})
OPEN = frozenset(STATUSES) - TERMINAL
RECIPIENT_STATUSES = (PENDING, ACCEPTED, DECLINED)

# The care categories a referral can be for (coordination vocabulary, not clinical orders).
SERVICE_CATEGORIES = ("lab", "imaging", "specialist", "treatment", "follow_up")

# Actions (also the audit-trail vocabulary).
CREATED = "created"
CUSTOMER_ACCEPTED = "customer_accepted"
CUSTOMER_DECLINED = "customer_declined"
RECIPIENT_ACCEPTED = "recipient_accepted"
RECIPIENT_DECLINED = "recipient_declined"
CANCELLED_ACTION = "cancelled"
BOOKED_ACTION = "booked"
BOOKING_RELEASED = "booking_released"
COMPLETED_ACTION = "completed"
RECORDS_SHARED = "records_shared"

ACTIONS = (
    CREATED,
    CUSTOMER_ACCEPTED,
    CUSTOMER_DECLINED,
    RECIPIENT_ACCEPTED,
    RECIPIENT_DECLINED,
    CANCELLED_ACTION,
    BOOKED_ACTION,
    BOOKING_RELEASED,
    COMPLETED_ACTION,
    RECORDS_SHARED,
)

# status → {action → next status}
_TRANSITIONS: dict[str, dict[str, str]] = {
    PENDING: {
        CUSTOMER_ACCEPTED: ACCEPTED,
        CUSTOMER_DECLINED: DECLINED,
        RECIPIENT_ACCEPTED: PENDING,
        RECIPIENT_DECLINED: REJECTED,
        CANCELLED_ACTION: CANCELLED,
        # A booking made for the referred step is the customer's acceptance.
        BOOKED_ACTION: BOOKED,
    },
    ACCEPTED: {
        RECIPIENT_ACCEPTED: ACCEPTED,
        RECIPIENT_DECLINED: REJECTED,
        CANCELLED_ACTION: CANCELLED,
        BOOKED_ACTION: BOOKED,
        RECORDS_SHARED: ACCEPTED,
    },
    BOOKED: {
        RECIPIENT_ACCEPTED: BOOKED,
        BOOKED_ACTION: BOOKED,  # rescheduled
        BOOKING_RELEASED: ACCEPTED,
        COMPLETED_ACTION: COMPLETED,
        RECORDS_SHARED: BOOKED,
    },
}

# Actions that change the receiving organisation's answer, and to what.
_RECIPIENT_ANSWERS = {RECIPIENT_ACCEPTED: ACCEPTED, RECIPIENT_DECLINED: DECLINED}


class TransitionError(ValueError):
    """The action is not allowed in the referral's current state."""


@dataclass(frozen=True)
class Transition:
    status: str
    recipient_status: str


def apply(status: str, recipient_status: str, action: str) -> Transition:
    """The referral's state after ``action``, or ``TransitionError`` when it is not allowed now."""
    allowed = _TRANSITIONS.get(status, {})
    if action not in allowed:
        raise TransitionError(f"{action} is not allowed while the referral is {status}")
    if action in _RECIPIENT_ANSWERS:
        if recipient_status != PENDING:
            raise TransitionError(f"the receiving organisation has already answered ({recipient_status})")
        return Transition(allowed[action], _RECIPIENT_ANSWERS[action])
    return Transition(allowed[action], recipient_status)


def allowed_actions(status: str, recipient_status: str) -> frozenset[str]:
    actions = set(_TRANSITIONS.get(status, {}))
    if recipient_status != PENDING:
        actions -= set(_RECIPIENT_ANSWERS)
    return frozenset(actions)


# ── Journey step coordination state ─────────────────────────────────────────────────────────────
# One vocabulary for "where is this step" across providers, derived from the stored step status and
# its referral. ``locked`` steps wait for the step they depend on.

CARE_PLANNED = "planned"
CARE_LOCKED = "locked"
CARE_REFERRED = "referred"
CARE_BOOKED = "booked"
CARE_DONE = "done"
CARE_CANCELLED = "cancelled"
CARE_STATES = (CARE_PLANNED, CARE_LOCKED, CARE_REFERRED, CARE_BOOKED, CARE_DONE, CARE_CANCELLED)

# Step statuses that no longer hold a phase open.
FINISHED_STEP_STATUSES = frozenset({"completed", "cancelled"})


def care_state(step_status: str, referral_status: str | None) -> str:
    if step_status == "completed":
        return CARE_DONE
    if step_status == "cancelled":
        return CARE_CANCELLED
    if step_status in ("scheduled", "in_progress"):
        return CARE_BOOKED
    if step_status == "blocked":
        return CARE_LOCKED
    if referral_status in (PENDING, ACCEPTED):
        return CARE_REFERRED
    return CARE_PLANNED


def step_status_for_new_referral(dependency_status: str | None) -> str:
    """A referred step waits (``blocked``) until the step it depends on is completed."""
    if dependency_status is None or dependency_status == "completed":
        return "pending"
    return "blocked"
