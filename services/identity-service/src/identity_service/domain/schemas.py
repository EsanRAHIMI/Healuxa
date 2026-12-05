from __future__ import annotations

import re
from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, Field, field_validator

# One password policy for registration and password reset.
NewPassword = Annotated[str, Field(min_length=8)]


AccountType = Literal["user", "doctor", "clinic", "lab", "hospital"]
FullName = Annotated[str, Field(min_length=1, max_length=120)]
Phone = Annotated[str, Field(min_length=6, max_length=32, pattern=r"^\+?[0-9 ()\-]{6,32}$")]


def _clean_text(value: str | None) -> str | None:
    if value is None:
        return None
    value = " ".join(value.split())
    return value or None


class RegisterRequest(BaseModel):
    identifier: str = Field(min_length=3, max_length=320)
    password: NewPassword
    locale: str | None = None
    full_name: FullName | None = None
    phone: Phone | None = None
    # ISO 3166-1 alpha-2 of the visitor's country; unknown or malformed values become XX.
    country: str | None = Field(default=None, max_length=8)
    account_type: AccountType | None = None

    @field_validator("full_name", "phone", mode="before")
    @classmethod
    def strip_text(cls, value):
        return _clean_text(value) if isinstance(value, str) else value

    @field_validator("locale")
    @classmethod
    def validate_locale(cls, value: str | None) -> str | None:
        if value is None:
            return value
        allowed = {"en", "ar", "fa", "ru"}
        if value not in allowed:
            raise ValueError("locale must be one of en, ar, fa, ru")
        return value


class LoginRequest(BaseModel):
    identifier: str
    password: str
    mfa_code: str | None = None


class RefreshRequest(BaseModel):
    refresh_token: str


class IntrospectRequest(BaseModel):
    token: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "Bearer"
    expires_in: int
    refresh_token: str | None = None


class IntrospectionResponse(BaseModel):
    active: bool
    sub: str | None = None
    tenant: str | None = None
    roles: list[str] | None = None
    perms: list[str] | None = None
    session_id: str | None = None


class SessionResponse(BaseModel):
    id: str
    device: str | None = None
    ip: str | None = None
    created_at: str
    last_seen_at: str


class RoleRequest(BaseModel):
    name: str
    permissions: list[str]
    tenant_id: str | None = None


class RoleResponse(BaseModel):
    name: str
    permissions: list[str]
    tenant_id: str | None = None


class DeleteAccountRequest(BaseModel):
    """Password re-confirmation for self-service account deletion."""

    password: str = Field(min_length=1, max_length=256)


class PasswordResetRequest(BaseModel):
    identifier: str = Field(min_length=3, max_length=320)
    #: language of the e-mail and of the link's page; defaults to the account's locale
    locale: Literal["en", "ar", "fa"] | None = None


class PasswordResetConfirm(BaseModel):
    token: str = Field(min_length=20, max_length=128, pattern=r"^[A-Za-z0-9_-]+$")
    password: NewPassword


class ContactResponse(BaseModel):
    channel: Literal["email", "sms"]
    address: str


SOCIAL_NETWORKS = ("instagram", "linkedin", "x", "facebook", "youtube", "tiktok", "telegram")
SocialNetwork = Literal["instagram", "linkedin", "x", "facebook", "youtube", "tiktok", "telegram"]
Gender = Literal["female", "male", "other", "prefer_not_to_say"]
Visibility = Literal["public", "private"]
_HANDLE_RE = re.compile(r"^[A-Za-z0-9._-]{1,60}$")
_LANG_RE = re.compile(r"^[a-z]{2,3}$")


def social_handle(value: str) -> str:
    """A bare handle from ``@name``, ``name`` or a profile URL (``https://instagram.com/name``)."""
    value = value.strip()
    if "://" in value or value.lower().startswith("www."):
        path = re.sub(r"^[a-z]+://", "", value, flags=re.I).split("/", 1)
        parts = [p for p in (path[1] if len(path) > 1 else "").split("?")[0].split("/") if p]
        if parts and parts[0].lower() in {"in", "company", "channel", "c", "user"} and len(parts) > 1:
            parts = parts[1:]
        value = parts[0] if parts else ""
    value = value.lstrip("@")
    if not _HANDLE_RE.match(value):
        raise ValueError("social links take a handle such as @name or a profile URL")
    return value


class AccountResponse(BaseModel):
    """The signed-in account holder's own details (GET /v1/auth/me)."""

    id: str
    account_number: str | None
    email: str | None
    #: whether the sign-in e-mail has been proven (verification link or password reset)
    email_verified: bool = False
    full_name: str | None
    phone: str | None
    country: str | None
    account_type: str
    locale: str | None
    created_at: str
    username: str | None
    bio: str | None
    city: str | None
    languages: list[str]
    website: str | None
    social_links: dict[str, str]
    #: effective visibility of the public page; ``profile_visibility_chosen`` is false while it is the default
    profile_visibility: Visibility
    profile_visibility_chosen: bool
    avatar_key: str | None
    date_of_birth: str | None
    gender: str | None


class EmailVerificationRequest(BaseModel):
    model_config = {"extra": "forbid"}

    locale: Literal["en", "ar", "fa"] | None = None


class EmailVerificationResult(BaseModel):
    #: ``sent``: a link was e-mailed; ``already_verified``; ``not_email``: the account signs in without an e-mail
    status: Literal["sent", "already_verified", "not_email"]


class EmailVerificationConfirm(BaseModel):
    model_config = {"extra": "forbid"}

    token: str = Field(min_length=20, max_length=128, pattern=r"^[A-Za-z0-9_-]+$")


class AccountUpdate(BaseModel):
    """PATCH /v1/auth/me: only the fields sent change; an empty string clears a text field."""

    model_config = {"extra": "forbid"}

    full_name: str | None = Field(default=None, max_length=120)
    phone: str | None = Field(default=None, max_length=32)
    locale: Literal["en", "ar", "fa", "ru"] | None = None
    username: str | None = Field(default=None, max_length=31)
    bio: str | None = Field(default=None, max_length=300)
    city: str | None = Field(default=None, max_length=80)
    languages: list[str] | None = Field(default=None, max_length=10)
    website: str | None = Field(default=None, max_length=200)
    social_links: dict[SocialNetwork, str] | None = None
    profile_visibility: Visibility | None = None
    date_of_birth: date | None = None
    gender: Gender | None = None

    @field_validator("full_name", "phone", "city", mode="before")
    @classmethod
    def strip_text(cls, value):
        return " ".join(value.split()) if isinstance(value, str) else value

    @field_validator("bio", mode="before")
    @classmethod
    def strip_bio(cls, value):
        # Keeps line breaks; trims each line and drops runs of blank lines.
        if not isinstance(value, str):
            return value
        lines = [" ".join(line.split()) for line in value.strip().splitlines()]
        return re.sub(r"\n{3,}", "\n\n", "\n".join(lines))

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, value: str | None) -> str | None:
        if value and not re.fullmatch(r"\+?[0-9 ()\-]{6,32}", value):
            raise ValueError("phone must contain digits, spaces, ( ) - and an optional leading +")
        return value

    @field_validator("username")
    @classmethod
    def validate_username(cls, value: str | None) -> str | None:
        from identity_service.domain.username import normalise, problem

        if value is None:
            return None
        value = normalise(value)
        reason = problem(value)
        if reason:
            raise ValueError(f"username {reason.replace('_', ' ')}: use 3-30 letters, digits, . or _")
        return value

    @field_validator("website", mode="before")
    @classmethod
    def validate_website(cls, value):
        if not isinstance(value, str):
            return value
        value = value.strip()
        if not value:
            return ""
        if not re.match(r"^https?://", value, flags=re.I):
            value = f"https://{value}"
        if not re.fullmatch(r"https?://[A-Za-z0-9.-]+\.[A-Za-z]{2,}(?:[/?#][^\s<>\"']*)?", value):
            raise ValueError("website must be a web address such as https://example.com")
        return value

    @field_validator("languages")
    @classmethod
    def validate_languages(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        out: list[str] = []
        for code in value:
            code = code.strip().lower()
            if not _LANG_RE.match(code):
                raise ValueError("languages are ISO 639 codes such as en, fa, ar")
            if code not in out:
                out.append(code)
        return out

    @field_validator("social_links")
    @classmethod
    def validate_social(cls, value: dict[str, str] | None) -> dict[str, str] | None:
        if value is None:
            return None
        return {k: social_handle(v) for k, v in value.items() if v and v.strip()}

    @field_validator("date_of_birth")
    @classmethod
    def validate_dob(cls, value: date | None) -> date | None:
        if value is not None and not (date(1900, 1, 1) <= value <= date.today()):
            raise ValueError("date of birth must be between 1900 and today")
        return value


class PublicProfile(BaseModel):
    """A member's public page (GET /v1/people/{username}); only public profiles are returned."""

    user_id: str
    username: str
    display_name: str
    account_type: str
    bio: str | None
    city: str | None
    country: str | None
    languages: list[str]
    website: str | None
    social_links: dict[str, str]
    avatar_key: str | None
    member_since: str


class UsernameCheck(BaseModel):
    username: str
    available: bool
    #: why it is not available: too_short, too_long, invalid, reserved or taken
    reason: str | None = None
