"""facility.invitation: e-mail to an address without an account; link and address live only until sent."""

from __future__ import annotations

import hashlib
import secrets

from httpx import AsyncClient
from sqlalchemy import select

from notification_service.domain.templates import REDACTED
from notification_service.infra.db import SessionLocal
from notification_service.infra.models import Delivery, Notification
from helpers import new_id, ok, service

EMAIL = "New.Doctor@Clinic.example"


def _uid(email: str) -> str:
    return "addr:" + hashlib.sha256(email.strip().lower().encode()).hexdigest()[:31]


async def _invite(client: AsyncClient, token: str, **extra) -> dict:
    body = {"email": EMAIL, "template": "facility.invitation", "data": {"facility": "Healuxa Test Lab", "role": "scheduler", "link": token}, **extra}
    headers = {**service(), "Idempotency-Key": f"invite-{new_id()}"}
    return await ok(await client.post("/v1/notifications/send", json=body, headers=headers), 202)


async def test_invitation_goes_to_the_address_and_forgets_it(client: AsyncClient, worker) -> None:
    token = secrets.token_urlsafe(32)
    result = await _invite(client, token, locale="fa", channels=["in_app", "email"])
    assert [d["channel"] for d in result["deliveries"]] == ["email"]
    uid = _uid(EMAIL)
    async with SessionLocal() as db:
        [notification] = list(await db.scalars(select(Notification).where(Notification.user_id == uid)))
        delivery = await db.scalar(select(Delivery).where(Delivery.user_id == uid))
    assert notification.inbox_visible is False and token not in notification.body and REDACTED in notification.body
    assert "Healuxa Test Lab" in notification.body
    assert delivery.address == EMAIL.lower()

    await worker.run_once()
    [message] = [m for m in worker.registry.get("email").sent if m.user_id == uid]
    assert message.address == EMAIL.lower()
    assert f"http://localhost:3000/fa/facility/invite/{token}" in message.body
    assert "هماهنگ‌کنندهٔ نوبت‌ها" in message.body
    async with SessionLocal() as db:
        sent = await db.get(Delivery, delivery.id)
    assert sent.status == "sent" and sent.address is None and sent.secret_params is None


async def test_exactly_one_recipient_and_valid_params(client: AsyncClient) -> None:
    headers = service()
    both = {"user_id": new_id(), "email": EMAIL, "template": "facility.invitation", "data": {}}
    assert (await client.post("/v1/notifications/send", json=both, headers=headers)).status_code == 422
    neither = {"template": "facility.invitation", "data": {}}
    assert (await client.post("/v1/notifications/send", json=neither, headers=headers)).status_code == 422
    bad = {"email": EMAIL, "template": "facility.invitation", "data": {"facility": "A\nB", "role": "scheduler", "link": secrets.token_urlsafe(32)}}
    assert (await client.post("/v1/notifications/send", json=bad, headers=headers)).status_code == 422


async def test_commission_templates_render_for_accounts(client: AsyncClient) -> None:
    from helpers import send

    uid = new_id()
    result = await send(client, uid, "commission.proposed", data={"facility": "Clinic A", "provider": "Dr B", "share": "30%"}, locale="fa")
    assert {d["channel"] for d in result["deliveries"]} == {"in_app", "email"}
    answered = await send(client, uid, "commission.answered", data={"facility": "Clinic A", "provider": "Dr B", "share": "30%", "outcome": "accepted"})
    assert answered["notification_id"]


async def test_profile_claim_link_points_to_the_claim_page(client: AsyncClient, worker) -> None:
    token = secrets.token_urlsafe(32)
    email = "claim.doctor@clinic.example"
    body = {"email": email, "template": "provider.claim", "locale": "en", "data": {"name": "Dr. Sara Ahmadi", "link": token}}
    result = await ok(await client.post("/v1/notifications/send", json=body, headers={**service(), "Idempotency-Key": f"claim-{new_id()}"}), 202)
    assert [d["channel"] for d in result["deliveries"]] == ["email"]
    uid = _uid(email)
    async with SessionLocal() as db:
        [notification] = list(await db.scalars(select(Notification).where(Notification.user_id == uid)))
    assert token not in notification.body and "Dr. Sara Ahmadi" in notification.body
    await worker.run_once()
    [message] = [m for m in worker.registry.get("email").sent if m.user_id == uid]
    assert f"http://localhost:3000/en/provider/claim/{token}" in message.body
