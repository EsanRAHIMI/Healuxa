"""Suggested translations of business-profile text (provider/facility descriptions, preparation notes).

``POST /v1/ai/translate`` — for people who manage a profile (``providers:onboard`` or
``facilities:onboard``). The result is only a suggestion the person reviews before saving; nothing is
stored here. Brand names, addresses, numbers and medical terms are kept as written. Not for patient
data: the text is a public profile description the person is about to publish.
"""

from __future__ import annotations

import json
import re
from typing import Literal

from fastapi import APIRouter, Depends
from healuxa_py_common.errors import ApiError
from pydantic import BaseModel, Field

from ai_orchestrator.api.deps import Caller, resolve_caller
from ai_orchestrator.llm import get_llm
from ai_orchestrator.llm.base import LLMError, LLMUnavailable, ModelStep

router = APIRouter(prefix="/v1/ai", tags=["assistant"])

Lang = Literal["en", "ar", "fa"]
NAMES = {"en": "English", "ar": "Arabic", "fa": "Persian (Farsi)"}
MARKER = "[[healuxa-translate]]"


class TranslateRequest(BaseModel):
    model_config = {"extra": "forbid"}

    text: str = Field(min_length=1, max_length=4000)
    source: Lang
    targets: list[Lang] = Field(min_length=1, max_length=2)
    #: names to keep exactly as written (brand, people, places)
    keep: list[str] = Field(default_factory=list, max_length=10)


class TranslateResponse(BaseModel):
    translations: dict[str, str]
    #: always true: show it as a suggestion to review, not as final text
    suggestion: bool = True


def _system(targets: list[str], keep: list[str]) -> list[dict]:
    keep_line = f" Keep these exactly as written: {', '.join(keep)}." if keep else ""
    text = (
        f"{MARKER} You translate short public profile texts of healthcare businesses for the Healuxa directory. "
        f"Translate the user's text into: {', '.join(NAMES[t] for t in targets)}. "
        "Keep brand names, people's names, addresses, phone numbers, prices and medical terms exactly as written "
        "unless a standard translation exists. Keep the meaning and tone; do not add or remove claims."
        f"{keep_line} Reply with only a JSON object mapping language codes ({', '.join(targets)}) to the translation."
    )
    return [{"type": "text", "text": text}]


@router.post("/translate", response_model=TranslateResponse, operation_id="suggestTranslation")
async def suggest_translation(body: TranslateRequest, caller: Caller = Depends(resolve_caller)) -> TranslateResponse:
    perms = caller.principal.permissions
    if "providers:onboard" not in perms and "facilities:onboard" not in perms:
        raise ApiError(status=403, code="forbidden", title="Forbidden", detail="Only profile managers can request translations")
    targets = [t for t in dict.fromkeys(body.targets) if t != body.source]
    if not targets:
        raise ApiError(status=422, code="unprocessable", title="Unprocessable", detail="Choose a language other than the source")
    llm = get_llm()
    if not llm.available:
        raise ApiError(status=503, code="service_unavailable", title="Unavailable", detail="Translation is not configured")
    final: ModelStep | None = None
    try:
        async for item in llm.stream_step(
            system=_system(targets, body.keep), messages=[{"role": "user", "content": body.text}], tools=[]
        ):
            if isinstance(item, ModelStep):
                final = item
    except (LLMUnavailable, LLMError):
        raise ApiError(status=503, code="service_unavailable", title="Unavailable", detail="Translation is temporarily unavailable") from None
    raw = (final.text if final else "").strip()
    match = re.search(r"\{.*\}", raw, re.S)
    try:
        parsed = json.loads(match.group(0)) if match else {}
    except json.JSONDecodeError:
        parsed = {}
    out = {t: str(parsed[t]).strip()[:4000] for t in targets if isinstance(parsed.get(t), str) and parsed[t].strip()}
    if not out:
        raise ApiError(status=503, code="service_unavailable", title="Unavailable", detail="No translation could be produced")
    return TranslateResponse(translations=out)
