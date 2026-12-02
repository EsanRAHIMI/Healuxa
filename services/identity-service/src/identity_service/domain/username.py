"""Public usernames (``healuxa.ae/@sara.ahmadi``).

A username is 3-30 characters of lowercase ``a-z``, ``0-9``, ``.`` and ``_``; it starts with a
letter or digit, does not end with a dot and has no two dots in a row. Usernames are unique,
case-insensitive (stored lowercase) and some words are reserved for site paths and staff.

At sign-up a username is generated from the name (Persian and Arabic letters are transliterated),
falling back to the e-mail's local part, then ``member``; a number is appended when it is taken.
"""

from __future__ import annotations

import re
import secrets
import unicodedata

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

MIN_LEN = 3
MAX_LEN = 30
USERNAME_RE = re.compile(r"^[a-z0-9](?:[a-z0-9_]|\.(?!\.))*[a-z0-9_]$")

RESERVED = frozenset(
    {
        "about", "account", "accounts", "admin", "administrator", "api", "app", "apps", "assistant",
        "auth", "billing", "blog", "book", "booking", "care", "clinic", "clinics", "concierge", "contact",
        "dashboard", "doctor", "doctors", "facilities", "facility", "faq", "go", "healuxa", "help",
        "home", "hospital", "how-it-works", "info", "journey", "legal", "login", "logout", "me",
        "medical-travel", "mod", "moderator", "null", "official", "people", "privacy", "profile",
        "provider", "providers", "register", "root", "security", "services", "settings", "signup",
        "staff", "support", "system", "team", "terms", "undefined", "user", "users", "www",
    }
)

# Persian / Arabic letters to Latin, for readable default usernames (سارا احمدی -> sara.ahmadi).
_TRANSLIT = {
    "ا": "a", "آ": "a", "أ": "a", "إ": "e", "ب": "b", "پ": "p", "ت": "t", "ث": "s", "ج": "j",
    "چ": "ch", "ح": "h", "خ": "kh", "د": "d", "ذ": "z", "ر": "r", "ز": "z", "ژ": "zh", "س": "s",
    "ش": "sh", "ص": "s", "ض": "z", "ط": "t", "ظ": "z", "ع": "a", "غ": "gh", "ف": "f", "ق": "gh",
    "ک": "k", "ك": "k", "گ": "g", "ل": "l", "م": "m", "ن": "n", "و": "v", "ه": "h", "ة": "a",
    "ی": "i", "ي": "y", "ى": "a", "ئ": "e", "ؤ": "o", "ء": "",
}


def normalise(value: str) -> str:
    """Lowercase and strip a leading ``@`` and surrounding spaces (does not validate)."""
    return value.strip().lstrip("@").strip().lower()


def problem(value: str) -> str | None:
    """Why ``value`` (already normalised) cannot be a username, or None when it can."""
    if len(value) < MIN_LEN:
        return "too_short"
    if len(value) > MAX_LEN:
        return "too_long"
    if not USERNAME_RE.match(value):
        return "invalid"
    if value in RESERVED or value.startswith("healuxa"):
        return "reserved"
    return None


def _slug(text: str) -> str:
    out = []
    for ch in text.lower():
        if ch in _TRANSLIT:
            out.append(_TRANSLIT[ch])
            continue
        for base in unicodedata.normalize("NFKD", ch):
            if base.isascii() and (base.isalnum() or base in "._"):
                out.append(base)
            elif base.isspace() or base in "-'’":
                out.append(".")
    slug = re.sub(r"[._]{2,}", ".", "".join(out)).strip("._")
    return slug[:MAX_LEN - 4].rstrip("._")


def base_for(full_name: str | None, email: str | None) -> str:
    """A username stem from the name, else the e-mail's local part, else ``member``."""
    for source in (full_name, email.split("@", 1)[0] if email and "@" in email else None):
        if source:
            slug = _slug(source)
            if len(slug) >= MIN_LEN and problem(slug) is None:
                return slug
    return "member"


async def is_taken(db: AsyncSession, username: str, *, except_user_id: str | None = None) -> bool:
    from identity_service.infra.models import User

    query = select(func.count()).select_from(User).where(User.username == username)
    if except_user_id:
        query = query.where(User.id != except_user_id)
    return bool(await db.scalar(query))


async def generate(db: AsyncSession, full_name: str | None, email: str | None) -> str:
    """A free username from the name or e-mail; appends a number when the stem is taken."""
    stem = base_for(full_name, email)
    if not await is_taken(db, stem):
        return stem
    for n in range(2, 50):
        candidate = f"{stem}{n}"
        if not await is_taken(db, candidate):
            return candidate
    return f"{stem}{secrets.randbelow(900000) + 100000}"
