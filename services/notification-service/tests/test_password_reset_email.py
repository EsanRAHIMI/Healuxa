"""account.password_reset: email only, link revealed only at send time, never stored or logged."""

from __future__ import annotations

import json
import logging
import secrets
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import text, update

from notification_service.channels.drivers import DriverRegistry, LogDriver
from notification_service.config import Settings
from notification_service.domain.templates import REDACTED
from notification_service.infra.db import SessionLocal
from notification_service.infra.models import Delivery
from helpers import deliveries, new_id, notifications_of, ok, send, set_prefs, user

TEMPLATE = "account.password_reset"


def _token() -> str:
    return secrets.token_urlsafe(32)


async def _reset(client: AsyncClient, uid: str, token: str, **extra) -> dict:
    return await send(client, uid, TEMPLATE, key=f"pwreset-{new_id()}", data={"link": token}, **extra)


async def test_email_only_and_hidden_from_the_inbox(client: AsyncClient) -> None:
    uid, token = new_id(), _token()
    result = await _reset(client, uid, token, channels=["in_app", "push", "email"])
    assert [d["channel"] for d in result["deliveries"]] == ["email"]
    [notification] = await notifications_of(uid)
    assert notification.inbox_visible is False
    assert token not in notification.body and REDACTED in notification.body
    inbox = await ok(await client.get("/v1/notifications", headers=user(uid)))
    assert inbox["data"] == []
    assert (await ok(await client.get("/v1/notifications/unread-count", headers=user(uid))))["unread"] == 0
    assert (await deliveries(uid))["email"].secret_params == {"link": token}


async def test_worker_reveals_link_in_requested_locale_then_forgets_it(client: AsyncClient, worker, caplog) -> None:
    uid, token = new_id(), _token()
    caplog.set_level(logging.DEBUG)
    await _reset(client, uid, token, locale="fa")
    await worker.run_once()
    row = (await deliveries(uid))["email"]
    assert row.status == "sent" and row.secret_params is None
    [message] = [m for m in worker.registry.get("email").sent if m.user_id == uid]
    assert f"http://localhost:3000/fa/reset-password?token={token}" in message.body
    assert message.locale == "fa" and "Healuxa" in message.title
    assert all(token not in r.getMessage() for r in caplog.records)
    [notification] = await notifications_of(uid)
    assert token not in notification.body
    async with SessionLocal() as db:
        stored = await db.scalar(text("SELECT secret_params IS NULL FROM deliveries WHERE id = :id"), {"id": row.id})
    assert stored is True, "the secret must be SQL NULL, not a JSON null"


async def test_sent_even_when_account_email_is_switched_off(client: AsyncClient, worker) -> None:
    uid = new_id()
    await set_prefs(client, uid, {"channels": {"account": {"email": False}}})
    await _reset(client, uid, _token())
    await worker.run_once()
    assert (await deliveries(uid))["email"].status == "sent"


async def test_stale_link_is_dropped_not_sent(client: AsyncClient, worker) -> None:
    uid = new_id()
    await _reset(client, uid, _token())
    async with SessionLocal() as db:
        await db.execute(
            update(Delivery).where(Delivery.user_id == uid).values(created_at=datetime.now(UTC) - timedelta(minutes=31))
        )
        await db.commit()
    await worker.run_once()
    row = (await deliveries(uid))["email"]
    assert row.status == "skipped" and row.skip_reason == "expired" and row.secret_params is None
    assert not [m for m in worker.registry.get("email").sent if m.user_id == uid]


async def test_rejects_anything_but_a_token(client: AsyncClient) -> None:
    uid = new_id()
    for bad in ("https://evil.example/x", "short", "a" * 20 + "<script>"):
        await send(client, uid, TEMPLATE, data={"link": bad}, expect=422)
    await send(client, uid, TEMPLATE, data={}, expect=422)


async def test_capture_dir_writes_messages_for_local_smoke(client: AsyncClient, tmp_path) -> None:
    driver = LogDriver("email", str(tmp_path))
    registry = DriverRegistry({"email": driver})
    assert registry.get("email") is driver
    from notification_service.channels.base import OutboundMessage

    await driver.send(OutboundMessage(delivery_id="d1", tenant_id="t", user_id="u", channel="email", locale="en",
                                      title="T", body="B", idempotency_key="k"))
    record = json.loads((tmp_path / "d1.json").read_text())
    assert record["body"] == "B" and record["channel"] == "email"


def test_capture_dir_refused_in_production() -> None:
    with pytest.raises(ValueError, match="LOG_DRIVER_CAPTURE_DIR"):
        DriverRegistry.from_settings(
            Settings(app_env="production", log_driver_capture_dir="/tmp/x", service_auth_client_secret="prod-grade-value-1")
        )
