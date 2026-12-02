"""Short, human-readable account numbers, e.g. ``AEU2611251403001``.

Layout (16 characters while a minute has fewer than 1000 sign-ups):

* 2 letters: the visitor's country at sign-up (ISO 3166-1 alpha-2), ``XX`` when unknown;
* 1 letter: the account type, U user, D doctor, C clinic, L laboratory, H hospital;
* 6 digits: sign-up date in Dubai time, YYMMDD;
* 4 digits: sign-up time in Dubai time, HHMM;
* 3 digits: order within that minute for that country, starting at 001.

The per-minute order comes from an atomic counter row (``account_number_counters``), so concurrent
sign-ups never receive the same number.
"""

from __future__ import annotations

import re
from datetime import datetime
from zoneinfo import ZoneInfo

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

DUBAI = ZoneInfo("Asia/Dubai")
UNKNOWN_COUNTRY = "XX"
ACCOUNT_TYPES = {"user": "U", "doctor": "D", "clinic": "C", "lab": "L", "hospital": "H"}
_COUNTRY_RE = re.compile(r"^[A-Z]{2}$")


def normalise_country(value: str | None) -> str:
    """Upper-case ISO alpha-2 code, or ``XX`` for anything missing or malformed (including Cloudflare's ``XX``/``T1``)."""
    code = (value or "").strip().upper()
    if not _COUNTRY_RE.match(code):
        return UNKNOWN_COUNTRY
    return code


def type_letter(account_type: str | None) -> str:
    return ACCOUNT_TYPES.get((account_type or "user").lower(), "U")


def minute_key(country: str, at: datetime) -> str:
    """Counter key: country + Dubai-time YYMMDDHHMM (the order restarts every minute per country)."""
    local = at.astimezone(DUBAI)
    return f"{country}{local:%y%m%d%H%M}"


def format_number(country: str, letter: str, at: datetime, seq: int) -> str:
    local = at.astimezone(DUBAI)
    return f"{country}{letter}{local:%y%m%d}{local:%H%M}{seq:03d}"


async def next_sequence(db: AsyncSession, key: str) -> int:
    result = await db.execute(
        text(
            """
            INSERT INTO account_number_counters (key, last_seq) VALUES (:key, 1)
            ON CONFLICT (key) DO UPDATE SET last_seq = account_number_counters.last_seq + 1
            RETURNING last_seq
            """
        ),
        {"key": key},
    )
    return int(result.scalar_one())


async def allocate(db: AsyncSession, *, country: str | None, account_type: str | None, at: datetime) -> str:
    code = normalise_country(country)
    seq = await next_sequence(db, minute_key(code, at))
    return format_number(code, type_letter(account_type), at, seq)
