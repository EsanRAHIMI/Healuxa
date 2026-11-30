"""Referrals and multi-provider journey steps: state machine, dependency unlock driven by appointment
events, authorisation (only the parties see a referral; a removed clinic member loses access),
idempotency, audit trail and events."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from ulid import ULID

from transformation_engine.api.deps import principal_headers
from transformation_engine.clients.organisations import (
    Actor,
    ActorFacility,
    ActorProvider,
    DirectoryUnavailable,
    Organisation,
    get_directory,
)
from transformation_engine.clients.records import GrantFacts, get_grant_directory
from transformation_engine.config import settings
from transformation_engine.consumers.assessment_completed import process_assessment_completed
from transformation_engine.domain import referral_rules as rules
from transformation_engine.domain.appointment_event_handler import DETAIL_LOCKED, appointment_event_handler
from transformation_engine.infra.db import SessionLocal
from transformation_engine.infra.event_models import OUTCOME_ACKED, OUTCOME_SKIPPED
from transformation_engine.infra.models import OUTBOX, ReferralEvent
from transformation_engine.main import app

# ── pure rules ───────────────────────────────────────────────────────────────────────────────────


def test_state_machine_happy_path() -> None:
    t = rules.apply("pending", "pending", rules.CUSTOMER_ACCEPTED)
    assert (t.status, t.recipient_status) == ("accepted", "pending")
    t = rules.apply(t.status, t.recipient_status, rules.RECIPIENT_ACCEPTED)
    assert (t.status, t.recipient_status) == ("accepted", "accepted")
    t = rules.apply(t.status, t.recipient_status, rules.BOOKED_ACTION)
    assert t.status == "booked"
    assert rules.apply(t.status, t.recipient_status, rules.BOOKING_RELEASED).status == "accepted"
    assert rules.apply(t.status, t.recipient_status, rules.COMPLETED_ACTION).status == "completed"


@pytest.mark.parametrize(
    ("status", "recipient", "action"),
    [
        ("declined", "pending", rules.CUSTOMER_ACCEPTED),
        ("completed", "accepted", rules.CANCELLED_ACTION),
        ("cancelled", "pending", rules.RECIPIENT_ACCEPTED),
        ("accepted", "pending", rules.CUSTOMER_ACCEPTED),  # already answered
        ("booked", "pending", rules.CANCELLED_ACTION),  # cancel the appointment instead
        ("booked", "pending", rules.RECIPIENT_DECLINED),
        ("pending", "accepted", rules.RECIPIENT_DECLINED),  # the recipient answers once
        ("pending", "pending", rules.COMPLETED_ACTION),
    ],
)
def test_state_machine_rejects_invalid_transitions(status: str, recipient: str, action: str) -> None:
    with pytest.raises(rules.TransitionError):
        rules.apply(status, recipient, action)


def test_recipient_decline_rejects_and_terminal_states_allow_nothing() -> None:
    t = rules.apply("accepted", "pending", rules.RECIPIENT_DECLINED)
    assert (t.status, t.recipient_status) == ("rejected", "declined")
    for terminal in rules.TERMINAL:
        assert rules.allowed_actions(terminal, "pending") == frozenset()


def test_care_state_mapping() -> None:
    assert rules.care_state("pending", None) == "planned"
    assert rules.care_state("pending", "pending") == "referred"
    assert rules.care_state("pending", "accepted") == "referred"
    assert rules.care_state("blocked", "accepted") == "locked"
    assert rules.care_state("scheduled", "booked") == "booked"
    assert rules.care_state("completed", "completed") == "done"
    assert rules.care_state("cancelled", "declined") == "cancelled"
    assert rules.step_status_for_new_referral(None) == "pending"
    assert rules.step_status_for_new_referral("scheduled") == "blocked"
    assert rules.step_status_for_new_referral("completed") == "pending"


# ── fixtures: a fake provider-service directory ─────────────────────────────────────────────────

DOCTOR_PROVIDER = str(ULID())
DOCTOR_CLINIC = str(ULID())
LAB = str(ULID())
IMAGING = str(ULID())
UNVERIFIED = str(ULID())


class FakeDirectory:
    def __init__(self) -> None:
        self.down = False
        self.actors: dict[str, Actor] = {}
        self.orgs = {
            ("provider", DOCTOR_PROVIDER): Organisation(type="provider", id=DOCTOR_PROVIDER, name="Dr. Referrer", status="active", verification_status="verified"),
            ("facility", DOCTOR_CLINIC): Organisation(type="facility", id=DOCTOR_CLINIC, name="Marina Clinic", status="active", verification_status="verified"),
            ("facility", LAB): Organisation(type="facility", id=LAB, name="Gulf Lab", status="active", verification_status="verified"),
            ("facility", IMAGING): Organisation(type="facility", id=IMAGING, name="Bay Imaging", status="active", verification_status="verified"),
            ("facility", UNVERIFIED): Organisation(type="facility", id=UNVERIFIED, name="Pending Lab", status="active", verification_status="pending"),
        }

    def staff(self, user_id: str, facility_id: str, role: str = "scheduler") -> None:
        actor = self.actors.get(user_id, Actor(user_id=user_id))
        actor.facilities.append(ActorFacility(id=facility_id, role=role, status="active", verification_status="verified"))
        self.actors[user_id] = actor

    def owner(self, user_id: str, provider_id: str) -> None:
        actor = self.actors.get(user_id, Actor(user_id=user_id))
        actor.providers.append(ActorProvider(id=provider_id, status="active", verification_status="verified"))
        self.actors[user_id] = actor

    def remove(self, user_id: str) -> None:
        self.actors.pop(user_id, None)

    async def actor(self, tenant_id: str, user_id: str) -> Actor:
        if self.down:
            raise DirectoryUnavailable("down")
        return self.actors.get(user_id, Actor(user_id=user_id))

    async def organisation(self, tenant_id: str, org_type: str, org_id: str) -> Organisation | None:
        if self.down:
            raise DirectoryUnavailable("down")
        return self.orgs.get((org_type, org_id))


class FakeGrants:
    def __init__(self) -> None:
        self.grants: dict[str, GrantFacts] = {}

    def add(self, owner: str, grantee_type: str, grantee_id: str, status: str = "active") -> str:
        gid = str(ULID())
        self.grants[gid] = GrantFacts(id=gid, user_id=owner, grantee_type=grantee_type, grantee_id=grantee_id, status=status, record_count=1)
        return gid

    async def grant(self, tenant_id: str, grant_id: str) -> GrantFacts | None:
        return self.grants.get(grant_id)


@pytest.fixture
def grants():
    fake = FakeGrants()
    app.dependency_overrides[get_grant_directory] = lambda: fake
    yield fake
    app.dependency_overrides.pop(get_grant_directory, None)


@pytest.fixture
def directory(grants):
    fake = FakeDirectory()
    fake.grants = grants
    app.dependency_overrides[get_directory] = lambda: fake
    yield fake
    app.dependency_overrides.pop(get_directory, None)


def hdr(user_id: str, *perms: str, key: str | None = None) -> dict[str, str]:
    base = principal_headers(user_id, permissions=",".join(("referrals:read", "referrals:write", *perms)))
    if key:
        base["Idempotency-Key"] = key
    return base


def _appointment_event(event_type: str, *, user_id: str, milestone_id: str, appointment_id: str, provider_id: str | None = None, facility_id: str | None = None) -> dict:
    payload = {
        "appointment_id": appointment_id,
        "user_id": user_id,
        "provider_id": provider_id or str(ULID()),
        "service_id": str(ULID()),
        "scheduled_at": "2026-12-01T09:00:00Z",
        "milestone_id": milestone_id,
    }
    if facility_id:
        payload["facility_id"] = facility_id
    if event_type == "appointment.completed":
        payload["completed_at"] = datetime.now(UTC).isoformat()
    return {
        "event_id": str(ULID()),
        "type": event_type,
        "version": 1,
        "schema_ref": "https://contracts.healuxa.com/events/appointment.schema.json#/$defs/X",
        "occurred_at": datetime.now(UTC).isoformat(),
        "tenant_id": settings.tenant_default,
        "producer": "appointment-service",
        "payload": payload,
    }


async def _deliver(envelope: dict):
    async with SessionLocal() as db:
        return await appointment_event_handler.handle(envelope, db=db)


async def _roadmap(client: AsyncClient, journey_id: str, headers: dict) -> list[dict]:
    response = await client.get(f"/v1/journeys/{journey_id}/roadmap", headers=headers)
    assert response.status_code == 200, response.text
    return [m for p in response.json()["phases"] for m in p["milestones"]]


async def _step(client: AsyncClient, journey_id: str, headers: dict, milestone_id: str) -> dict:
    return next(m for m in await _roadmap(client, journey_id, headers) if m["id"] == milestone_id)


async def _event_types() -> list[str]:
    async with SessionLocal() as db:
        return [row[0] for row in await db.execute(select(OUTBOX.c.event_type))]


async def _consulted_journey(client: AsyncClient) -> dict:
    """A customer whose consultation was booked with DOCTOR_PROVIDER at DOCTOR_CLINIC and completed."""
    customer = str(ULID())
    headers = principal_headers(customer)
    journey = (await client.post("/v1/journeys", json={"user_id": customer, "primary_goals": ["skin_health"]}, headers=headers)).json()
    async with SessionLocal() as db:
        await process_assessment_completed(
            {
                "event_id": str(ULID()),
                "type": "assessment.completed",
                "version": 1,
                "schema_ref": "https://contracts.healuxa.com/events/assessment.schema.json#/$defs/AssessmentCompleted",
                "occurred_at": datetime.now(UTC).isoformat(),
                "tenant_id": settings.tenant_default,
                "producer": "assessment-service",
                "payload": {"assessment_id": str(ULID()), "user_id": customer, "kind": "intake", "recommended_goals": [], "scores": {}, "completed_at": datetime.now(UTC).isoformat()},
            },
            db=db,
        )
    consult = next(m for m in await _roadmap(client, journey["id"], headers) if m["code"] == "consultation")
    appointment = str(ULID())
    for event in ("appointment.requested", "appointment.completed"):
        result = await _deliver(_appointment_event(event, user_id=customer, milestone_id=consult["id"], appointment_id=appointment, provider_id=DOCTOR_PROVIDER, facility_id=DOCTOR_CLINIC))
        assert result.outcome == OUTCOME_ACKED
    consult = await _step(client, journey["id"], headers, consult["id"])
    assert consult["provider_id"] == DOCTOR_PROVIDER and consult["facility_id"] == DOCTOR_CLINIC and consult["care_state"] == "done"
    return {"customer": customer, "headers": headers, "journey": journey, "consult": consult}


# ── integration ─────────────────────────────────────────────────────────────────────────────────


async def test_full_coordination_lab_then_imaging(client: AsyncClient, directory: FakeDirectory) -> None:
    ctx = await _consulted_journey(client)
    doctor, lab_staff, imaging_staff = str(ULID()), str(ULID()), str(ULID())
    directory.owner(doctor, DOCTOR_PROVIDER)
    directory.staff(lab_staff, LAB)
    directory.staff(imaging_staff, IMAGING)
    customer, customer_h = ctx["customer"], hdr(ctx["customer"])

    lab = await client.post(
        "/v1/referrals",
        json={"source_milestone_id": ctx["consult"]["id"], "recipient_type": "facility", "recipient_id": LAB, "service_category": "lab", "note": "Fasting 8h"},
        headers=hdr(doctor, key="create-lab-0001"),
    )
    assert lab.status_code == 201, lab.text
    lab = lab.json()
    assert lab["referrer"] == {"type": "provider", "id": DOCTOR_PROVIDER, "name": "Dr. Referrer"}
    assert lab["recipient"]["name"] == "Gulf Lab" and lab["status"] == "pending" and lab["step"]["care_state"] == "referred"
    assert lab["allowed_actions"] == ["cancel"]
    # Replay with the same key returns the same referral and creates nothing new.
    replay = await client.post(
        "/v1/referrals",
        json={"source_milestone_id": ctx["consult"]["id"], "recipient_type": "facility", "recipient_id": LAB, "service_category": "lab", "note": "Fasting 8h"},
        headers=hdr(doctor, key="create-lab-0001"),
    )
    assert replay.status_code == 201 and replay.json()["id"] == lab["id"]

    imaging = (
        await client.post(
            "/v1/referrals",
            json={"source_milestone_id": ctx["consult"]["id"], "recipient_type": "facility", "recipient_id": IMAGING, "service_category": "imaging", "depends_on_milestone_id": lab["step"]["milestone_id"]},
            headers=hdr(doctor),
        )
    ).json()
    assert imaging["step"]["status"] == "blocked" and imaging["step"]["care_state"] == "locked"

    # The customer sees both, with a review action first in their next actions.
    mine = (await client.get("/v1/referrals", headers=customer_h)).json()["data"]
    assert {r["id"] for r in mine} == {lab["id"], imaging["id"]}
    assert all("customer_decision" in r["allowed_actions"] for r in mine)
    actions = (await client.get(f"/v1/journeys/{ctx['journey']['id']}/next-actions", headers=ctx["headers"])).json()
    assert actions[0]["action_type"] == "review_referral"

    # The lab sees it incoming, with the note; it accepts.
    incoming = (await client.get("/v1/referrals", params={"view": "incoming"}, headers=hdr(lab_staff))).json()["data"]
    assert [r["id"] for r in incoming] == [lab["id"]] and incoming[0]["note"] == "Fasting 8h"
    summary = (await client.get("/v1/referrals/summary", params={"facility_id": LAB}, headers=hdr(lab_staff))).json()
    assert summary["incoming_needs_action"] == 1
    accepted = await client.post(f"/v1/referrals/{lab['id']}/recipient-decision", json={"decision": "accept"}, headers=hdr(lab_staff))
    assert accepted.status_code == 200 and accepted.json()["recipient_status"] == "accepted"

    # Customer accepts (one tap), then books the lab step through appointment-service.
    ok = await client.post(f"/v1/referrals/{lab['id']}/customer-decision", json={"decision": "accept"}, headers=hdr(customer, key="accept-lab-0001"))
    assert ok.status_code == 200 and ok.json()["status"] == "accepted"
    again = await client.post(f"/v1/referrals/{lab['id']}/customer-decision", json={"decision": "accept"}, headers=hdr(customer, key="accept-lab-0001"))
    assert again.status_code == 200, "idempotent replay"
    twice = await client.post(f"/v1/referrals/{lab['id']}/customer-decision", json={"decision": "accept"}, headers=hdr(customer))
    assert twice.status_code == 409
    await client.post(f"/v1/referrals/{imaging['id']}/customer-decision", json={"decision": "accept"}, headers=hdr(customer))

    # Booking the locked imaging step is not linked to the journey.
    locked = await _deliver(_appointment_event("appointment.requested", user_id=customer, milestone_id=imaging["step"]["milestone_id"], appointment_id=str(ULID()), facility_id=IMAGING))
    assert (locked.outcome, locked.detail) == (OUTCOME_SKIPPED, DETAIL_LOCKED)

    lab_appt = str(ULID())
    await _deliver(_appointment_event("appointment.requested", user_id=customer, milestone_id=lab["step"]["milestone_id"], appointment_id=lab_appt, facility_id=LAB))
    booked = (await client.get(f"/v1/referrals/{lab['id']}", headers=customer_h)).json()
    assert booked["status"] == "booked" and booked["appointment_id"] == lab_appt and booked["step"]["care_state"] == "booked"
    await _deliver(_appointment_event("appointment.completed", user_id=customer, milestone_id=lab["step"]["milestone_id"], appointment_id=lab_appt, facility_id=LAB))

    done = (await client.get(f"/v1/referrals/{lab['id']}", headers=hdr(doctor))).json()
    assert done["status"] == "completed"
    assert [h["action"] for h in done["history"]] == ["created", "recipient_accepted", "customer_accepted", "booked", "completed"]
    unlocked = await _step(client, ctx["journey"]["id"], ctx["headers"], imaging["step"]["milestone_id"])
    assert unlocked["status"] == "pending" and unlocked["care_state"] == "referred" and unlocked["unlocked_at"]
    types = await _event_types()
    assert types.count("journey.referral_created") == 2
    assert "journey.milestone_unlocked" in types and "journey.referral_status_changed" in types

    # Follow-ups due for the referring practice: the plan's follow-up step is not booked yet.
    doctor_summary = (await client.get("/v1/referrals/summary", headers=hdr(doctor))).json()
    assert doctor_summary["outgoing_open"] == 1 and doctor_summary["follow_ups_due"] == 1


async def test_only_parties_see_a_referral_and_removed_members_lose_access(client: AsyncClient, directory: FakeDirectory) -> None:
    ctx = await _consulted_journey(client)
    doctor, lab_staff, stranger, coordinator = str(ULID()), str(ULID()), str(ULID()), str(ULID())
    directory.owner(doctor, DOCTOR_PROVIDER)
    directory.staff(lab_staff, LAB)
    referral = (
        await client.post(
            "/v1/referrals",
            json={"source_milestone_id": ctx["consult"]["id"], "recipient_type": "facility", "recipient_id": LAB, "service_category": "lab", "note": "Bring ID"},
            headers=hdr(doctor),
        )
    ).json()
    path = f"/v1/referrals/{referral['id']}"

    assert (await client.get(path, headers=hdr(stranger))).status_code == 404
    assert (await client.get("/v1/referrals", params={"view": "incoming"}, headers=hdr(stranger))).json()["data"] == []
    # A stranger cannot refer from someone else's journey either.
    denied = await client.post("/v1/referrals", json={"source_milestone_id": ctx["consult"]["id"], "recipient_type": "facility", "recipient_id": LAB, "service_category": "lab"}, headers=hdr(stranger))
    assert denied.status_code == 404
    # Parties may not act in another party's capacity.
    assert (await client.post(f"{path}/customer-decision", json={"decision": "accept"}, headers=hdr(lab_staff))).status_code == 403
    assert (await client.post(f"{path}/recipient-decision", json={"decision": "accept"}, headers=hdr(ctx["customer"]))).status_code == 403
    assert (await client.post(f"{path}/cancel", json={}, headers=hdr(lab_staff))).status_code == 403
    # Coordinators see logistics but not the note.
    seen = (await client.get(path, headers=hdr(coordinator, "concierge:coordinate"))).json()
    assert seen["note"] is None and seen["status"] == "pending"
    assert (await client.get("/v1/referrals", params={"view": "all"}, headers=hdr(stranger))).status_code == 403

    assert (await client.get(path, headers=hdr(lab_staff))).status_code == 200
    directory.remove(lab_staff)  # removed from the lab's staff in provider-service
    assert (await client.get(path, headers=hdr(lab_staff))).status_code == 404
    assert (await client.post(f"{path}/recipient-decision", json={"decision": "accept"}, headers=hdr(lab_staff))).status_code == 404
    # Only the scope a caller acts for.
    assert (await client.get("/v1/referrals/summary", params={"facility_id": LAB}, headers=hdr(lab_staff))).status_code == 403

    directory.down = True
    assert (await client.get(path, headers=hdr(doctor))).status_code == 503
    # The customer needs no directory answer for their own referral.
    assert (await client.get(path, headers=hdr(ctx["customer"]))).status_code == 200


async def test_recipient_must_be_verified_and_not_the_referrer(client: AsyncClient, directory: FakeDirectory) -> None:
    ctx = await _consulted_journey(client)
    doctor = str(ULID())
    directory.owner(doctor, DOCTOR_PROVIDER)
    base = {"source_milestone_id": ctx["consult"]["id"], "service_category": "specialist"}
    unverified = await client.post("/v1/referrals", json={**base, "recipient_type": "facility", "recipient_id": UNVERIFIED}, headers=hdr(doctor))
    assert unverified.status_code == 422 and unverified.json()["errors"][0]["code"] == "unknown_recipient"
    self_ref = await client.post("/v1/referrals", json={**base, "recipient_type": "provider", "recipient_id": DOCTOR_PROVIDER}, headers=hdr(doctor))
    assert self_ref.status_code == 422
    # A practitioner can only refer from a step their practice delivered.
    intake = next(m for m in await _roadmap(client, ctx["journey"]["id"], ctx["headers"]) if m["code"] == "intake_assessment")
    other = await client.post("/v1/referrals", json={**base, "source_milestone_id": intake["id"], "recipient_type": "facility", "recipient_id": LAB}, headers=hdr(doctor))
    assert other.status_code == 404
    # Clinic staff of the practice where the consultation happened can refer too.
    clinic_admin = str(ULID())
    directory.staff(clinic_admin, DOCTOR_CLINIC, role="facility_admin")
    by_clinic = await client.post("/v1/referrals", json={**base, "recipient_type": "facility", "recipient_id": LAB}, headers=hdr(clinic_admin))
    assert by_clinic.status_code == 201 and by_clinic.json()["referrer"]["type"] == "facility"
    # Billing staff do not act for the facility on referrals.
    billing = str(ULID())
    directory.staff(billing, DOCTOR_CLINIC, role="billing")
    assert (await client.post("/v1/referrals", json={**base, "recipient_type": "facility", "recipient_id": LAB}, headers=hdr(billing))).status_code == 404


async def test_decline_cancels_the_step_and_releases_the_stage(client: AsyncClient, directory: FakeDirectory) -> None:
    ctx = await _consulted_journey(client)
    doctor, coordinator = str(ULID()), str(ULID())
    directory.owner(doctor, DOCTOR_PROVIDER)
    referral = (
        await client.post("/v1/referrals", json={"source_milestone_id": ctx["consult"]["id"], "recipient_type": "facility", "recipient_id": LAB, "service_category": "lab"}, headers=hdr(doctor))
    ).json()
    declined = await client.post(f"/v1/referrals/{referral['id']}/customer-decision", json={"decision": "decline"}, headers=hdr(ctx["customer"]))
    assert declined.json()["status"] == "declined" and declined.json()["step"]["care_state"] == "cancelled"
    assert (await client.post(f"/v1/referrals/{referral['id']}/cancel", json={}, headers=hdr(doctor))).status_code == 409
    # A cancelled step cannot be completed by hand, and a referred step only by its appointment.
    done = await client.post(f"/v1/journeys/{ctx['journey']['id']}/milestones/{referral['step']['milestone_id']}/complete", headers=ctx["headers"])
    assert done.status_code == 409

    # A coordinator refers on behalf of the platform, and can withdraw it.
    by_staff = (
        await client.post("/v1/referrals", json={"source_milestone_id": ctx["consult"]["id"], "recipient_type": "facility", "recipient_id": IMAGING, "service_category": "imaging"}, headers=hdr(coordinator, "concierge:coordinate"))
    ).json()
    assert by_staff["referrer"]["type"] == "concierge"
    cancelled = await client.post(f"/v1/referrals/{by_staff['id']}/cancel", json={"reason": "customer_preference"}, headers=hdr(coordinator, "concierge:coordinate"))
    assert cancelled.json()["status"] == "cancelled"
    async with SessionLocal() as db:
        trail = (await db.scalars(select(ReferralEvent).where(ReferralEvent.referral_id == by_staff["id"]))).all()
    assert {(e.action, e.actor_type) for e in trail} == {("created", "concierge"), ("cancelled", "concierge")}


async def test_recipient_decline_rejects(client: AsyncClient, directory: FakeDirectory) -> None:
    ctx = await _consulted_journey(client)
    doctor, lab_staff = str(ULID()), str(ULID())
    directory.owner(doctor, DOCTOR_PROVIDER)
    directory.staff(lab_staff, LAB)
    referral = (
        await client.post("/v1/referrals", json={"source_milestone_id": ctx["consult"]["id"], "recipient_type": "facility", "recipient_id": LAB, "service_category": "lab"}, headers=hdr(doctor))
    ).json()
    rejected = await client.post(f"/v1/referrals/{referral['id']}/recipient-decision", json={"decision": "decline", "reason": "no_capacity"}, headers=hdr(lab_staff))
    body = rejected.json()
    assert (body["status"], body["recipient_status"], body["step"]["care_state"]) == ("rejected", "declined", "cancelled")
    assert (await client.post(f"/v1/referrals/{referral['id']}/customer-decision", json={"decision": "accept"}, headers=hdr(ctx["customer"]))).status_code == 409


async def test_share_link_is_customer_only_and_visible_to_recipient(client: AsyncClient, directory: FakeDirectory) -> None:
    ctx = await _consulted_journey(client)
    doctor, lab_staff = str(ULID()), str(ULID())
    directory.owner(doctor, DOCTOR_PROVIDER)
    directory.staff(lab_staff, LAB)
    referral = (
        await client.post("/v1/referrals", json={"source_milestone_id": ctx["consult"]["id"], "recipient_type": "facility", "recipient_id": LAB, "service_category": "lab"}, headers=hdr(doctor))
    ).json()
    path = f"/v1/referrals/{referral['id']}"
    grant = directory.grants.add(ctx["customer"], "facility", LAB)
    # Sharing is offered after acceptance.
    assert (await client.post(f"{path}/shares", json={"grant_id": grant}, headers=hdr(ctx["customer"]))).status_code == 409
    await client.post(f"{path}/customer-decision", json={"decision": "accept"}, headers=hdr(ctx["customer"]))
    assert (await client.post(f"{path}/shares", json={"grant_id": grant}, headers=hdr(doctor))).status_code == 403
    # A grant for another practice, someone else's grant, an inactive one or an unknown id is refused.
    for bad in (
        directory.grants.add(ctx["customer"], "facility", IMAGING),
        directory.grants.add(str(ULID()), "facility", LAB),
        directory.grants.add(ctx["customer"], "facility", LAB, status="revoked"),
        str(ULID()),
    ):
        refused = await client.post(f"{path}/shares", json={"grant_id": bad}, headers=hdr(ctx["customer"]))
        assert refused.status_code == 422 and refused.json()["errors"][0]["code"] == "grant_mismatch"
    shared = await client.post(f"{path}/shares", json={"grant_id": grant}, headers=hdr(ctx["customer"]))
    assert shared.status_code == 200 and shared.json()["shared_grant_ids"] == [grant]
    assert (await client.get(path, headers=hdr(lab_staff))).json()["shared_grant_ids"] == [grant]
    assert (await client.get(path, headers=hdr(doctor))).json()["shared_grant_ids"] == []
    again = await client.post(f"{path}/shares", json={"grant_id": grant}, headers=hdr(ctx["customer"]))
    assert again.json()["shared_grant_ids"] == [grant]


async def test_booking_release_returns_referral_to_accepted(client: AsyncClient, directory: FakeDirectory) -> None:
    ctx = await _consulted_journey(client)
    doctor = str(ULID())
    directory.owner(doctor, DOCTOR_PROVIDER)
    referral = (
        await client.post("/v1/referrals", json={"source_milestone_id": ctx["consult"]["id"], "recipient_type": "facility", "recipient_id": LAB, "service_category": "lab"}, headers=hdr(doctor))
    ).json()
    step_id, appt = referral["step"]["milestone_id"], str(ULID())
    await _deliver(_appointment_event("appointment.requested", user_id=ctx["customer"], milestone_id=step_id, appointment_id=appt, facility_id=LAB))
    # A booking made for a pending referral is the customer's acceptance.
    assert (await client.get(f"/v1/referrals/{referral['id']}", headers=hdr(ctx["customer"]))).json()["status"] == "booked"
    await _deliver(_appointment_event("appointment.cancelled", user_id=ctx["customer"], milestone_id=step_id, appointment_id=appt, facility_id=LAB))
    after = (await client.get(f"/v1/referrals/{referral['id']}", headers=hdr(ctx["customer"]))).json()
    assert after["status"] == "accepted" and after["appointment_id"] is None and after["step"]["care_state"] == "referred"


async def test_completion_arriving_before_its_booking_event_still_reads_in_order(client: AsyncClient, directory: FakeDirectory) -> None:
    """JetStream may deliver appointment.completed before appointment.requested is projected."""
    ctx = await _consulted_journey(client)
    doctor = str(ULID())
    directory.owner(doctor, DOCTOR_PROVIDER)
    referral = (
        await client.post("/v1/referrals", json={"source_milestone_id": ctx["consult"]["id"], "recipient_type": "facility", "recipient_id": LAB, "service_category": "lab"}, headers=hdr(doctor))
    ).json()
    await client.post(f"/v1/referrals/{referral['id']}/customer-decision", json={"decision": "accept"}, headers=hdr(ctx["customer"]))
    step_id, appt = referral["step"]["milestone_id"], str(ULID())
    await _deliver(_appointment_event("appointment.completed", user_id=ctx["customer"], milestone_id=step_id, appointment_id=appt, facility_id=LAB))
    late = await _deliver(_appointment_event("appointment.requested", user_id=ctx["customer"], milestone_id=step_id, appointment_id=appt, facility_id=LAB))
    assert late.outcome == OUTCOME_SKIPPED  # the step is already completed
    body = (await client.get(f"/v1/referrals/{referral['id']}", headers=hdr(ctx["customer"]))).json()
    assert body["status"] == "completed" and body["appointment_id"] == appt
    assert [h["action"] for h in body["history"]] == ["created", "customer_accepted", "booked", "completed"]


async def test_cancelling_a_step_cancels_the_steps_waiting_for_it(client: AsyncClient, directory: FakeDirectory) -> None:
    ctx = await _consulted_journey(client)
    doctor = str(ULID())
    directory.owner(doctor, DOCTOR_PROVIDER)
    lab = (await client.post("/v1/referrals", json={"source_milestone_id": ctx["consult"]["id"], "recipient_type": "facility", "recipient_id": LAB, "service_category": "lab"}, headers=hdr(doctor))).json()
    imaging = (
        await client.post(
            "/v1/referrals",
            json={"source_milestone_id": ctx["consult"]["id"], "recipient_type": "facility", "recipient_id": IMAGING, "service_category": "imaging", "depends_on_milestone_id": lab["step"]["milestone_id"]},
            headers=hdr(doctor),
        )
    ).json()
    await client.post(f"/v1/referrals/{lab['id']}/customer-decision", json={"decision": "decline"}, headers=hdr(ctx["customer"]))
    after = (await client.get(f"/v1/referrals/{imaging['id']}", headers=hdr(ctx["customer"]))).json()
    assert after["status"] == "cancelled" and after["step"]["care_state"] == "cancelled"
    assert [h["actor_type"] for h in after["history"]] == ["provider", "system"]
    # Nothing is left blocked in the journey: its stage can finish.
    assert all(m["status"] != "blocked" for m in await _roadmap(client, ctx["journey"]["id"], ctx["headers"]))


async def test_an_unanswered_booking_request_does_not_involve_the_practice(client: AsyncClient, directory: FakeDirectory) -> None:
    customer = str(ULID())
    headers = principal_headers(customer)
    journey = (await client.post("/v1/journeys", json={"user_id": customer, "primary_goals": ["skin_health"]}, headers=headers)).json()
    consult = next(m for m in await _roadmap(client, journey["id"], headers) if m["code"] == "consultation")
    intruder = str(ULID())
    directory.owner(intruder, DOCTOR_PROVIDER)
    appt = str(ULID())
    await _deliver(_appointment_event("appointment.requested", user_id=customer, milestone_id=consult["id"], appointment_id=appt, provider_id=DOCTOR_PROVIDER))
    assert (await _step(client, journey["id"], headers, consult["id"]))["provider_id"] is None
    body = {"source_milestone_id": consult["id"], "recipient_type": "facility", "recipient_id": LAB, "service_category": "lab"}
    assert (await client.post("/v1/referrals", json=body, headers=hdr(intruder))).status_code == 404
    # Once the practice confirms, it is part of the journey; a release removes it again.
    await _deliver(_appointment_event("appointment.accepted", user_id=customer, milestone_id=consult["id"], appointment_id=appt, provider_id=DOCTOR_PROVIDER))
    assert (await _step(client, journey["id"], headers, consult["id"]))["provider_id"] == DOCTOR_PROVIDER
    await _deliver(_appointment_event("appointment.cancelled", user_id=customer, milestone_id=consult["id"], appointment_id=appt, provider_id=DOCTOR_PROVIDER))
    assert (await _step(client, journey["id"], headers, consult["id"]))["provider_id"] is None


async def test_an_idempotent_replay_rechecks_access(client: AsyncClient, directory: FakeDirectory) -> None:
    ctx = await _consulted_journey(client)
    doctor, lab_staff = str(ULID()), str(ULID())
    directory.owner(doctor, DOCTOR_PROVIDER)
    directory.staff(lab_staff, LAB)
    referral = (await client.post("/v1/referrals", json={"source_milestone_id": ctx["consult"]["id"], "recipient_type": "facility", "recipient_id": LAB, "service_category": "lab", "note": "x"}, headers=hdr(doctor))).json()
    answer = {"decision": "accept"}
    first = await client.post(f"/v1/referrals/{referral['id']}/recipient-decision", json=answer, headers=hdr(lab_staff, key="recipient-accept-1"))
    assert first.status_code == 200
    directory.remove(lab_staff)
    replay = await client.post(f"/v1/referrals/{referral['id']}/recipient-decision", json=answer, headers=hdr(lab_staff, key="recipient-accept-1"))
    assert replay.status_code == 404
