"""Records must never be silently switched off: production refuses to start with a bad key, and
/ready says whether records are available."""

from __future__ import annotations

import pytest
from httpx import ASGITransport, AsyncClient

from profile_service import main
from profile_service.config import settings


@pytest.mark.parametrize("key", ["", "not-base64!!", "dmVyaWZ5LW9ubHktcmVjb3Jkcy1rZXktMzItYnl0ZXMhIQ=="])
async def test_production_refuses_to_start_without_a_valid_records_key(monkeypatch: pytest.MonkeyPatch, key: str) -> None:
    monkeypatch.setattr(settings, "app_env", "production")
    monkeypatch.setattr(settings, "records_encryption_key", key)
    with pytest.raises(RuntimeError, match="RECORDS_ENCRYPTION_KEY"):
        async with main.lifespan(main.create_app()):
            pass


async def test_ready_reports_records_availability(monkeypatch: pytest.MonkeyPatch) -> None:
    app = main.create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        ok = (await client.get("/ready")).json()
        monkeypatch.setattr(settings, "records_encryption_key", "")
        off = (await client.get("/ready")).json()
    assert ok["records"] == "available" and off["records"] == "unavailable"
