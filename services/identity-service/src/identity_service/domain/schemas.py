from __future__ import annotations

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


class AccountResponse(BaseModel):
    """The signed-in account holder's own details (GET /v1/auth/me)."""

    id: str
    account_number: str | None
    email: str | None
    full_name: str | None
    phone: str | None
    country: str | None
    account_type: str
    locale: str | None
    created_at: str


class AccountUpdate(BaseModel):
    """PATCH /v1/auth/me: only the fields sent change; an empty string clears name or phone."""

    model_config = {"extra": "forbid"}

    full_name: str | None = Field(default=None, max_length=120)
    phone: str | None = Field(default=None, max_length=32)
    locale: Literal["en", "ar", "fa", "ru"] | None = None

    @field_validator("full_name", "phone", mode="before")
    @classmethod
    def strip_text(cls, value):
        return " ".join(value.split()) if isinstance(value, str) else value

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, value: str | None) -> str | None:
        import re

        if value and not re.fullmatch(r"\+?[0-9 ()\-]{6,32}", value):
            raise ValueError("phone must contain digits, spaces, ( ) - and an optional leading +")
        return value
