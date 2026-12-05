"""Profile handover and e-mail verification: the previous owner stops receiving the profile's notices;
the verification link is e-mail only and revealed only at send time."""

from __future__ import annotations

import secrets

from httpx import AsyncClient

from notification_service.consumers.handlers import process_event
from notification_service.domain.templates import REDACTED, get_template, render
from notification_service.infra.db import SessionLocal
from helpers import envelope, new_id, notifications_of, send


async def _process(env: dict) -> str:
    async with SessionLocal() as db:
        return await process_event(env, db=db)


def _status(provider_id: str, owner: str, status: str, reason: str | None = None) -> dict:
    return envelope(
        "catalog.provider_status_changed",
        {"provider_id": provider_id, "status": status, "verification_status": "verified", "owner_user_id": owner, "reason": reason},
    )


async def test_previous_owner_is_unlinked_after_a_transfer(client: AsyncClient) -> None:
    provider_id, assistant, doctor = new_id(), new_id(), new_id()
    await _process(_status(provider_id, assistant, "active"))
    assert len(await notifications_of(assistant)) == 1
    await _process(_status(provider_id, doctor, "active", "ownership_transferred"))
    await _process(_status(provider_id, doctor, "suspended"))
    assert len(await notifications_of(assistant)) == 1, "the previous owner gets nothing after the handover"
    assert len(await notifications_of(doctor)) == 2


def test_verification_link_is_revealed_only_at_send_time() -> None:
    template = get_template("account.email_verification")
    assert template.channels == ("email",) and template.essential
    token = secrets.token_urlsafe(32)
    for locale in ("en", "ar", "fa"):
        _, stored = render(template, locale, {"link": token})
        assert token not in stored and REDACTED in stored
        _, sent = render(template, locale, {"link": token}, reveal=True)
        assert f"/{locale}/verify-email?token={token}" in sent


async def test_verification_email_is_never_in_the_inbox(client: AsyncClient) -> None:
    uid = new_id()
    result = await send(client, uid, "account.email_verification", key=f"emailverify-{new_id()}", data={"link": secrets.token_urlsafe(32)}, channels=["in_app", "email"])
    assert [d["channel"] for d in result["deliveries"]] == ["email"]
    [notification] = await notifications_of(uid)
    assert notification.inbox_visible is False
