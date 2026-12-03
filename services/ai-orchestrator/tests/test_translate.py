"""POST /v1/ai/translate: suggested translations for profile managers only."""

from __future__ import annotations

import json

from httpx import AsyncClient

from ai_orchestrator.api.deps import principal_headers
from ai_orchestrator.llm import set_llm
from ai_orchestrator.llm.fake import FakeProvider, FakeStep

MANAGER = principal_headers("01HMANAGER00000000000000000", permissions="ai:chat,facilities:onboard")


async def test_suggests_translations_for_requested_languages(client: AsyncClient) -> None:
    res = await client.post(
        "/v1/ai/translate", json={"text": "Blood tests with home sampling.", "source": "en", "targets": ["fa", "ar"]}, headers=MANAGER
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["suggestion"] is True
    assert body["translations"] == {"fa": "[fa] Blood tests with home sampling.", "ar": "[ar] Blood tests with home sampling."}


async def test_uses_model_json_and_keeps_names(client: AsyncClient) -> None:
    provider = FakeProvider(script=lambda msgs: FakeStep(text='Sure: {"fa": "آزمایشگاه Healuxa Test Lab"}'))
    seen = provider.requests
    set_llm(provider)
    try:
        res = await client.post(
            "/v1/ai/translate", json={"text": "Healuxa Test Lab", "source": "en", "targets": ["fa"], "keep": ["Healuxa Test Lab"]}, headers=MANAGER
        )
    finally:
        set_llm(None)
    assert res.status_code == 200, res.text
    assert res.json()["translations"] == {"fa": "آزمایشگاه Healuxa Test Lab"}
    assert "Keep these exactly as written: Healuxa Test Lab" in json.dumps(seen[0]["system"])


async def test_only_profile_managers_and_valid_targets(client: AsyncClient) -> None:
    patient = principal_headers("01HPATIENT00000000000000000", permissions="ai:chat")
    body = {"text": "Hello", "source": "en", "targets": ["fa"]}
    assert (await client.post("/v1/ai/translate", json=body, headers=patient)).status_code == 403
    same = {"text": "Hello", "source": "fa", "targets": ["fa"]}
    assert (await client.post("/v1/ai/translate", json=same, headers=MANAGER)).status_code == 422
    assert (await client.post("/v1/ai/translate", json={**body, "targets": ["de"]}, headers=MANAGER)).status_code == 422
