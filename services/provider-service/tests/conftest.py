from __future__ import annotations

import os

# Simulated edge secret so test identity headers are trusted; forged headers without it are not.
os.environ.setdefault("HEALUXA_EDGE_SECRET", "test-edge-secret")

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text

from provider_service.infra.db import SessionLocal
from provider_service.main import app, lifespan

_TRUNCATE_SQL = text(
    """
    TRUNCATE TABLE
        catalog_audit_log,
        catalog_import_jobs,
        outbox_events,
        availability_exceptions,
        availability_rules,
        operating_hours,
        service_offerings,
        affiliations,
        facility_staff,
        branches,
        credentials,
        facilities,
        providers
    RESTART IDENTITY CASCADE
    """
)


@pytest.fixture(autouse=True)
async def _reset_provider_tables() -> None:
    async with SessionLocal() as db:
        await db.execute(_TRUNCATE_SQL)
        await db.commit()


@pytest.fixture
async def client():
    async with lifespan(app):
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as async_client:
            yield async_client


class FakeServices:
    """Stands in for identity-service names and notification-service e-mails."""

    def __init__(self) -> None:
        self.names: dict[str, dict] = {}
        self.sent: list[dict] = []
        self.notified: list[dict] = []
        self.claims: list[dict] = []
        self.account_types: list[dict] = []

    async def profiles(self, tenant_id: str, user_ids: list[str]) -> dict[str, dict]:
        return {u: self.names[u] for u in user_ids if u in self.names}

    async def send_invitation(self, **kwargs) -> bool:
        self.sent.append(kwargs)
        return True

    async def send_claim_invitation(self, **kwargs) -> bool:
        self.claims.append(kwargs)
        return True

    async def mark_account_type(self, **kwargs) -> bool:
        self.account_types.append(kwargs)
        return True

    async def notify_users(self, **kwargs) -> int:
        self.notified.append(kwargs)
        return len(kwargs["user_ids"])


@pytest.fixture(autouse=True)
def services():
    from provider_service.clients.services import set_services

    fake = FakeServices()
    set_services(fake)
    yield fake
    set_services(None)
