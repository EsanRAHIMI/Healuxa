"""Referral events notify the right parties: the customer, the referring practice and the receiving
practice (current members only), never the party who acted, and never with free text."""

from __future__ import annotations

from datetime import UTC, datetime

from httpx import AsyncClient

from notification_service.consumers.handlers import process_event
from notification_service.infra.db import SessionLocal
from helpers import envelope, new_id, notifications_of as _all_notifications


async def notifications_of(user_id: str) -> list:
    """Referral notifications only (the setup events notify a provider owner of their own status)."""
    return [n for n in await _all_notifications(user_id) if n.template_key.startswith("journey.")]


async def _process(env: dict) -> str:
    async with SessionLocal() as db:
        return await process_event(env, db=db)


async def _staff(facility_id: str, user_id: str, change: str = "added", role: str = "scheduler") -> None:
    await _process(envelope("catalog.facility_staff_changed", {"facility_id": facility_id, "user_id": user_id, "change": change, "role": role}))


async def _owner(provider_id: str, user_id: str) -> None:
    await _process(envelope("catalog.provider_status_changed", {"provider_id": provider_id, "status": "active", "owner_user_id": user_id}))


def _referral(customer: str, provider_id: str, lab_id: str, **extra) -> dict:
    return {
        "referral_id": new_id(),
        "journey_id": new_id(),
        "user_id": customer,
        "milestone_id": new_id(),
        "referrer_type": "provider",
        "referrer_id": provider_id,
        "referred_by": new_id(),
        "recipient_type": "facility",
        "recipient_id": lab_id,
        "service_category": "lab",
        "status": "pending",
        "recipient_status": "pending",
        **extra,
    }


async def test_referral_created_notifies_customer_and_receiving_staff(client: AsyncClient) -> None:
    customer, doctor, lab_staff, provider_id, lab_id = new_id(), new_id(), new_id(), new_id(), new_id()
    billing = new_id()
    await _owner(provider_id, doctor)
    await _staff(lab_id, lab_staff)
    await _staff(lab_id, billing, role="billing")
    payload = {**_referral(customer, provider_id, lab_id), "created_at": datetime.now(UTC).isoformat()}
    assert await _process(envelope("journey.referral_created", payload)) == "notified"
    [to_customer] = await notifications_of(customer)
    [to_lab] = await notifications_of(lab_staff)
    assert to_customer.template_key == "journey.referral_new" and "Laboratory tests" in to_customer.body
    assert to_lab.template_key == "journey.referral_received" and to_lab.entity_type == "referral"
    assert await notifications_of(doctor) == []  # the referrer acted
    assert await notifications_of(billing) == []  # billing staff do not act on referrals


async def test_status_changes_reach_the_other_parties_only(client: AsyncClient) -> None:
    customer, doctor, lab_staff, provider_id, lab_id = new_id(), new_id(), new_id(), new_id(), new_id()
    await _owner(provider_id, doctor)
    await _staff(lab_id, lab_staff)
    base = _referral(customer, provider_id, lab_id)

    def changed(action: str, status: str) -> dict:
        return envelope("journey.referral_status_changed", {**base, "status": status, "action": action, "actor_type": "customer", "changed_at": datetime.now(UTC).isoformat()})

    await _process(changed("customer_accepted", "accepted"))
    assert await notifications_of(customer) == []
    [to_doctor] = await notifications_of(doctor)
    assert "accepted by the customer" in to_doctor.body
    assert len(await notifications_of(lab_staff)) == 1

    await _process(changed("records_shared", "accepted"))
    shared = [n for n in await notifications_of(lab_staff) if n.template_key == "journey.referral_records_shared"]
    assert len(shared) == 1 and len(await notifications_of(doctor)) == 1

    # A member removed from the lab stops receiving its referral notifications.
    await _staff(lab_id, lab_staff, change="removed")
    await _process(changed("completed", "completed"))
    assert len(await notifications_of(lab_staff)) == 2
    assert any(n.template_key == "journey.referral_updated" and "completed" in n.body for n in await notifications_of(customer))


async def test_concierge_referrer_is_notified_personally_and_unlock_reaches_customer(client: AsyncClient) -> None:
    customer, coordinator, lab_id = new_id(), new_id(), new_id()
    base = {**_referral(customer, new_id(), lab_id), "referrer_type": "concierge", "referred_by": coordinator}
    base.pop("referrer_id")
    await _process(envelope("journey.referral_status_changed", {**base, "status": "declined", "action": "customer_declined", "actor_type": "customer", "changed_at": datetime.now(UTC).isoformat()}))
    [note] = await notifications_of(coordinator)
    assert "declined by the customer" in note.body

    unlocked = {"journey_id": new_id(), "user_id": customer, "milestone_id": new_id(), "depends_on_milestone_id": new_id(), "unlocked_at": datetime.now(UTC).isoformat(), "referral_id": base["referral_id"]}
    await _process(envelope("journey.milestone_unlocked", unlocked))
    [ready] = await notifications_of(customer)
    assert ready.template_key == "journey.step_unlocked"
