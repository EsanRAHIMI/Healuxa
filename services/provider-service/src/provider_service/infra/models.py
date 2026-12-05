from __future__ import annotations

from datetime import date, datetime
from typing import Any

from healuxa_py_common.events.outbox_sql import outbox_table
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

PROVIDER_STATUSES = ("pending", "active", "suspended", "offboarded")
VERIFICATION_STATUSES = ("unverified", "under_review", "verified", "rejected")
OPEN_AFFILIATION_STATUSES = ("pending", "active")


class Base(DeclarativeBase):
    pass


class Provider(Base):
    __tablename__ = "providers"
    __table_args__ = (
        UniqueConstraint("tenant_id", "user_id", name="uq_providers_tenant_user"),
        Index("ix_providers_directory", "tenant_id", "status", "verification_status"),
        Index("ix_providers_specialties", "specialties", postgresql_using="gin"),
        Index("ix_providers_languages", "languages", postgresql_using="gin"),
        Index(
            "uq_providers_external_ref",
            "tenant_id",
            "external_ref",
            unique=True,
            postgresql_where=text("external_ref IS NOT NULL"),
        ),
    )

    id: Mapped[str] = mapped_column(String(26), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False)
    # NULL for an unclaimed profile loaded by a catalogue import (no account owns it yet).
    user_id: Mapped[str | None] = mapped_column(String(36))
    type: Mapped[str] = mapped_column(String(32), nullable=False)
    display_name: Mapped[str] = mapped_column(String(160), nullable=False)
    title: Mapped[str | None] = mapped_column(String(160))
    bio: Mapped[dict[str, str]] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    specialties: Mapped[list[str]] = mapped_column(ARRAY(String(80)), nullable=False)
    languages: Mapped[list[str]] = mapped_column(ARRAY(String(16)), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="pending")
    verification_status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="unverified")
    quality_score: Mapped[float | None] = mapped_column(Float)
    success_score: Mapped[float | None] = mapped_column(Float)
    # Operator key from a catalogue import; a re-import with the same key updates this row.
    external_ref: Mapped[str | None] = mapped_column(String(100))
    creation_key: Mapped[str | None] = mapped_column(String(128))
    version: Mapped[int] = mapped_column(Integer, nullable=False, server_default="1")
    # Content publication licence (App Store "Content Rights"): the profile owner grants Healuxa the
    # right to publish this profile's information. Public visibility requires an accepted licence.
    content_license_version: Mapped[str | None] = mapped_column(String(32))
    content_license_accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    content_license_accepted_by: Mapped[str | None] = mapped_column(String(36))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Credential(Base):
    __tablename__ = "credentials"
    __table_args__ = (
        UniqueConstraint(
            "provider_id", "kind", "issuing_authority", "number", name="uq_credentials_provider_identity"
        ),
        CheckConstraint("valid_until IS NULL OR valid_from IS NULL OR valid_until >= valid_from", name="ck_credentials_dates"),
    )

    id: Mapped[str] = mapped_column(String(26), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False)
    provider_id: Mapped[str] = mapped_column(
        String(26), ForeignKey("providers.id", ondelete="CASCADE"), nullable=False, index=True
    )
    kind: Mapped[str] = mapped_column(String(32), nullable=False)
    issuing_authority: Mapped[str] = mapped_column(String(64), nullable=False)
    jurisdiction: Mapped[str | None] = mapped_column(String(16))
    number: Mapped[str] = mapped_column(String(64), nullable=False)
    valid_from: Mapped[date | None] = mapped_column(Date)
    valid_until: Mapped[date | None] = mapped_column(Date)
    document_ref: Mapped[str | None] = mapped_column(String(512))
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="submitted")
    review_note: Mapped[str | None] = mapped_column(Text)
    reviewed_by: Mapped[str | None] = mapped_column(String(36))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Facility(Base):
    __tablename__ = "facilities"
    __table_args__ = (
        UniqueConstraint("tenant_id", "license_authority", "license_number", name="uq_facilities_license"),
        Index("ix_facilities_directory", "tenant_id", "status", "verification_status"),
        CheckConstraint("platform_fee_bps IS NULL OR platform_fee_bps BETWEEN 0 AND 5000", name="ck_facilities_platform_fee"),
        Index(
            "uq_facilities_external_ref",
            "tenant_id",
            "external_ref",
            unique=True,
            postgresql_where=text("external_ref IS NOT NULL"),
        ),
    )

    id: Mapped[str] = mapped_column(String(26), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False)
    type: Mapped[str] = mapped_column(String(32), nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[dict[str, str]] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    # Required when the facility is submitted for review, not for the draft.
    license_authority: Mapped[str | None] = mapped_column(String(64))
    license_number: Mapped[str | None] = mapped_column(String(64))
    # Private: the person responsible for this account (separate from sign-in and public contacts).
    contact_email: Mapped[str | None] = mapped_column(String(320))
    public_email: Mapped[str | None] = mapped_column(String(320))
    city: Mapped[str | None] = mapped_column(String(100))
    # Test profiles walk the whole flow but are never public, never bookable and emit no events.
    is_test: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    booking_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Fields a reviewer asked to correct (request_changes).
    review_fields: Mapped[list[str]] = mapped_column(JSONB, nullable=False, server_default=text("'[]'::jsonb"))
    # Healuxa's commission for this business (basis points), set by the super admin; NULL = platform default.
    platform_fee_bps: Mapped[int | None] = mapped_column(Integer)
    website: Mapped[str | None] = mapped_column(String(300))
    phone: Mapped[str | None] = mapped_column(String(32))
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="pending")
    verification_status: Mapped[str] = mapped_column(String(24), nullable=False, server_default="unverified")
    review_note: Mapped[str | None] = mapped_column(Text)
    created_by: Mapped[str] = mapped_column(String(36), nullable=False)
    # Operator key from a catalogue import; a re-import with the same key updates this row.
    external_ref: Mapped[str | None] = mapped_column(String(100))
    creation_key: Mapped[str | None] = mapped_column(String(128))
    # Content publication licence (App Store "Content Rights"): the profile owner grants Healuxa the
    # right to publish this profile's information. Public visibility requires an accepted licence.
    content_license_version: Mapped[str | None] = mapped_column(String(32))
    content_license_accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    content_license_accepted_by: Mapped[str | None] = mapped_column(String(36))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Branch(Base):
    __tablename__ = "branches"
    __table_args__ = (
        Index(
            "uq_branches_external_ref",
            "tenant_id",
            "external_ref",
            unique=True,
            postgresql_where=text("external_ref IS NOT NULL"),
        ),
    )

    id: Mapped[str] = mapped_column(String(26), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False)
    facility_id: Mapped[str] = mapped_column(
        String(26), ForeignKey("facilities.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    address_line: Mapped[str] = mapped_column(String(300), nullable=False)
    city: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    emirate: Mapped[str | None] = mapped_column(String(64))
    country: Mapped[str] = mapped_column(String(2), nullable=False)
    timezone: Mapped[str] = mapped_column(String(64), nullable=False)
    latitude: Mapped[float | None] = mapped_column(Float)
    longitude: Mapped[float | None] = mapped_column(Float)
    # Operator key from a catalogue import; a re-import with the same key updates this row.
    external_ref: Mapped[str | None] = mapped_column(String(100))
    phone: Mapped[str | None] = mapped_column(String(32))
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="active")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class FacilityStaff(Base):
    __tablename__ = "facility_staff"

    facility_id: Mapped[str] = mapped_column(
        String(26), ForeignKey("facilities.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[str] = mapped_column(String(36), primary_key=True, index=True)
    role: Mapped[str] = mapped_column(String(32), nullable=False)
    # Access to the facility's transactions beyond the role (facility_admin and billing always have it).
    finance_access: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ProviderInvitation(Base):
    """An e-mail invited to own a doctor profile: ``claim`` for an unowned profile (e.g. from a catalogue
    import), ``transfer`` to hand an owned profile to the doctor (``previous_user_id`` keeps access until
    acceptance). Accepted once, through a link carrying the token; at most one is pending per profile."""

    __tablename__ = "provider_invitations"
    __table_args__ = (
        CheckConstraint("status IN ('pending', 'accepted', 'revoked')", name="ck_provider_invitations_status"),
        CheckConstraint("kind IN ('claim', 'transfer')", name="ck_provider_invitations_kind"),
        Index("uq_provider_invitations_pending", "provider_id", unique=True, postgresql_where=text("status = 'pending'")),
    )

    id: Mapped[str] = mapped_column(String(26), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False)
    provider_id: Mapped[str] = mapped_column(String(26), ForeignKey("providers.id", ondelete="CASCADE"), nullable=False, index=True)
    email: Mapped[str] = mapped_column(String(320), nullable=False)
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="pending")
    kind: Mapped[str] = mapped_column(String(16), nullable=False, server_default="claim")
    previous_user_id: Mapped[str | None] = mapped_column(String(36))
    invited_by: Mapped[str] = mapped_column(String(36), nullable=False)
    accepted_by: Mapped[str | None] = mapped_column(String(36))
    revoked_by: Mapped[str | None] = mapped_column(String(36))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class FacilityInvitation(Base):
    """An e-mail invited to a facility role; accepted once, through a link carrying the token."""

    __tablename__ = "facility_invitations"
    __table_args__ = (
        CheckConstraint("status IN ('pending', 'accepted', 'revoked')", name="ck_facility_invitations_status"),
        Index(
            "uq_facility_invitations_pending",
            "facility_id",
            "email",
            unique=True,
            postgresql_where=text("status = 'pending'"),
        ),
    )

    id: Mapped[str] = mapped_column(String(26), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False)
    facility_id: Mapped[str] = mapped_column(String(26), ForeignKey("facilities.id", ondelete="CASCADE"), nullable=False, index=True)
    email: Mapped[str] = mapped_column(String(320), nullable=False)
    role: Mapped[str] = mapped_column(String(32), nullable=False)
    finance_access: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="pending")
    invited_by: Mapped[str] = mapped_column(String(36), nullable=False)
    accepted_by: Mapped[str | None] = mapped_column(String(36))
    revoked_by: Mapped[str | None] = mapped_column(String(36))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AccessAuditEntry(Base):
    """Append-only: who invited, accepted, revoked, changed or removed access to a doctor profile or a
    facility, and when. Ids and enum values only (no names, e-mails or free text)."""

    __tablename__ = "access_audit_log"
    __table_args__ = (
        CheckConstraint("entity_type IN ('provider', 'facility')", name="ck_access_audit_entity_type"),
        Index("ix_access_audit_entity", "entity_type", "entity_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(26), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False)
    entity_type: Mapped[str] = mapped_column(String(16), nullable=False)
    entity_id: Mapped[str] = mapped_column(String(26), nullable=False)
    action: Mapped[str] = mapped_column(String(40), nullable=False)
    actor_id: Mapped[str] = mapped_column(String(36), nullable=False)
    subject_user_id: Mapped[str | None] = mapped_column(String(36))
    invitation_id: Mapped[str | None] = mapped_column(String(26))
    detail: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class CommissionProposal(Base):
    """A proposed business share for a doctor–business pair, and its decision (the shared history)."""

    __tablename__ = "commission_proposals"
    __table_args__ = (
        CheckConstraint("business_share_bps BETWEEN 0 AND 10000", name="ck_commission_share"),
        CheckConstraint("proposed_by_side IN ('facility', 'provider')", name="ck_commission_side"),
        CheckConstraint("status IN ('pending', 'accepted', 'declined', 'withdrawn', 'superseded')", name="ck_commission_status"),
        Index("ix_commission_pair", "facility_id", "provider_id", "created_at"),
        Index("uq_commission_pending", "facility_id", "provider_id", unique=True, postgresql_where=text("status = 'pending'")),
    )

    id: Mapped[str] = mapped_column(String(26), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False)
    facility_id: Mapped[str] = mapped_column(String(26), ForeignKey("facilities.id", ondelete="CASCADE"), nullable=False)
    provider_id: Mapped[str] = mapped_column(String(26), ForeignKey("providers.id", ondelete="CASCADE"), nullable=False)
    business_share_bps: Mapped[int] = mapped_column(Integer, nullable=False)
    proposed_by_side: Mapped[str] = mapped_column(String(16), nullable=False)
    proposed_by: Mapped[str] = mapped_column(String(36), nullable=False)
    note: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="pending")
    decided_by: Mapped[str | None] = mapped_column(String(36))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    decision_note: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class PlatformFeeChange(Base):
    """One change of a business's Healuxa commission rate (who, when, from what to what, why)."""

    __tablename__ = "platform_fee_changes"
    __table_args__ = (Index("ix_platform_fee_changes_facility", "facility_id", "created_at"),)

    id: Mapped[str] = mapped_column(String(26), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False)
    facility_id: Mapped[str] = mapped_column(String(26), ForeignKey("facilities.id", ondelete="CASCADE"), nullable=False)
    old_bps: Mapped[int | None] = mapped_column(Integer)
    new_bps: Mapped[int | None] = mapped_column(Integer)
    changed_by: Mapped[str] = mapped_column(String(36), nullable=False)
    note: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Affiliation(Base):
    __tablename__ = "affiliations"
    __table_args__ = (
        # One open (pending/active) affiliation per provider and branch, enforced by the database.
        Index(
            "uq_affiliations_open",
            "provider_id",
            "branch_id",
            unique=True,
            postgresql_where=text("status IN ('pending', 'active')"),
        ),
    )

    id: Mapped[str] = mapped_column(String(26), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False)
    provider_id: Mapped[str] = mapped_column(
        String(26), ForeignKey("providers.id", ondelete="CASCADE"), nullable=False, index=True
    )
    facility_id: Mapped[str] = mapped_column(
        String(26), ForeignKey("facilities.id", ondelete="CASCADE"), nullable=False, index=True
    )
    branch_id: Mapped[str] = mapped_column(String(26), ForeignKey("branches.id", ondelete="CASCADE"), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="pending")
    initiated_by: Mapped[str] = mapped_column(String(16), nullable=False)
    decided_by: Mapped[str | None] = mapped_column(String(36))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ServiceOffering(Base):
    __tablename__ = "service_offerings"
    __table_args__ = (
        CheckConstraint("sample_collection IS NULL OR sample_collection IN ('in_center', 'home', 'both')", name="ck_offerings_sample_collection"),
        CheckConstraint("turnaround_hours IS NULL OR turnaround_hours BETWEEN 1 AND 2160", name="ck_offerings_turnaround"),
        CheckConstraint("duration_minutes BETWEEN 5 AND 720", name="ck_offerings_duration"),
        CheckConstraint("buffer_minutes BETWEEN 0 AND 240", name="ck_offerings_buffer"),
        CheckConstraint(
            "(price_type = 'on_request' AND professional_fee_minor IS NULL AND facility_fee_minor IS NULL)"
            " OR (price_type IN ('fixed', 'from') AND professional_fee_minor >= 0 AND facility_fee_minor >= 0)",
            name="ck_offerings_price",
        ),
        Index("ix_offerings_catalog", "tenant_id", "status", "category"),
        Index(
            "uq_service_offerings_external_ref",
            "tenant_id",
            "external_ref",
            unique=True,
            postgresql_where=text("external_ref IS NOT NULL"),
        ),
    )

    id: Mapped[str] = mapped_column(String(26), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False)
    provider_id: Mapped[str] = mapped_column(
        String(26), ForeignKey("providers.id", ondelete="CASCADE"), nullable=False, index=True
    )
    facility_id: Mapped[str] = mapped_column(String(26), ForeignKey("facilities.id", ondelete="CASCADE"), nullable=False)
    branch_id: Mapped[str] = mapped_column(String(26), ForeignKey("branches.id", ondelete="CASCADE"), nullable=False)
    category: Mapped[str] = mapped_column(String(80), nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    duration_minutes: Mapped[int] = mapped_column(Integer, nullable=False)
    buffer_minutes: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    mode: Mapped[str] = mapped_column(String(16), nullable=False, server_default="in_person")
    price_type: Mapped[str] = mapped_column(String(16), nullable=False)
    professional_fee_minor: Mapped[int | None] = mapped_column(Integer)
    facility_fee_minor: Mapped[int | None] = mapped_column(Integer)
    # Laboratory test details (optional): sample collection, preparation (per language), time to result.
    sample_collection: Mapped[str | None] = mapped_column(String(16))
    preparation: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    turnaround_hours: Mapped[int | None] = mapped_column(Integer)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, server_default="AED")
    # Operator key from a catalogue import; a re-import with the same key updates this row.
    external_ref: Mapped[str | None] = mapped_column(String(100))
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="active")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class OperatingHoursWindow(Base):
    """Branch opening hours in branch-local minutes since midnight (end may be 1440 = 24:00)."""

    __tablename__ = "operating_hours"
    __table_args__ = (
        CheckConstraint("weekday BETWEEN 0 AND 6", name="ck_hours_weekday"),
        CheckConstraint("start_minute >= 0 AND end_minute <= 1440 AND start_minute < end_minute", name="ck_hours_range"),
    )

    id: Mapped[str] = mapped_column(String(26), primary_key=True)
    branch_id: Mapped[str] = mapped_column(
        String(26), ForeignKey("branches.id", ondelete="CASCADE"), nullable=False, index=True
    )
    weekday: Mapped[int] = mapped_column(Integer, nullable=False)
    start_minute: Mapped[int] = mapped_column(Integer, nullable=False)
    end_minute: Mapped[int] = mapped_column(Integer, nullable=False)


class AvailabilityRule(Base):
    __tablename__ = "availability_rules"
    __table_args__ = (
        CheckConstraint("weekday BETWEEN 0 AND 6", name="ck_rules_weekday"),
        CheckConstraint("start_minute >= 0 AND end_minute <= 1440 AND start_minute < end_minute", name="ck_rules_range"),
        CheckConstraint("effective_until IS NULL OR effective_until >= effective_from", name="ck_rules_dates"),
        Index("ix_rules_provider_weekday", "provider_id", "weekday"),
    )

    id: Mapped[str] = mapped_column(String(26), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False)
    provider_id: Mapped[str] = mapped_column(String(26), ForeignKey("providers.id", ondelete="CASCADE"), nullable=False)
    branch_id: Mapped[str] = mapped_column(String(26), ForeignKey("branches.id", ondelete="CASCADE"), nullable=False)
    weekday: Mapped[int] = mapped_column(Integer, nullable=False)
    start_minute: Mapped[int] = mapped_column(Integer, nullable=False)
    end_minute: Mapped[int] = mapped_column(Integer, nullable=False)
    effective_from: Mapped[date] = mapped_column(Date, nullable=False)
    effective_until: Mapped[date | None] = mapped_column(Date)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class AvailabilityException(Base):
    __tablename__ = "availability_exceptions"
    __table_args__ = (
        CheckConstraint("starts_at < ends_at", name="ck_exceptions_range"),
        Index("ix_exceptions_provider_range", "provider_id", "starts_at", "ends_at"),
    )

    id: Mapped[str] = mapped_column(String(26), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False)
    provider_id: Mapped[str] = mapped_column(String(26), ForeignKey("providers.id", ondelete="CASCADE"), nullable=False)
    branch_id: Mapped[str | None] = mapped_column(String(26), ForeignKey("branches.id", ondelete="CASCADE"))
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ends_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    reason: Mapped[str] = mapped_column(String(32), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class CatalogImportJob(Base):
    """One uploaded catalogue file: parsed rows, dry-run report and, once applied, the commit result."""

    __tablename__ = "catalog_import_jobs"
    __table_args__ = (
        CheckConstraint("status IN ('validated', 'invalid', 'committed', 'failed')", name="ck_catalog_import_jobs_status"),
        Index("ix_catalog_import_jobs_tenant_created", "tenant_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(26), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False)
    created_by: Mapped[str] = mapped_column(String(36), nullable=False)
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    file_format: Mapped[str] = mapped_column(String(8), nullable=False)
    file_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    file_size: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    rows: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    summary: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    errors: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, nullable=False, server_default=text("'[]'::jsonb"))
    error_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    committed_by: Mapped[str | None] = mapped_column(String(36))
    committed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class CatalogAuditEntry(Base):
    """Append-only: which import created or changed which record, by whom, and how it was verified."""

    __tablename__ = "catalog_audit_log"
    __table_args__ = (
        Index("ix_catalog_audit_log_job", "job_id"),
        Index("ix_catalog_audit_log_entity", "entity_type", "entity_id"),
    )

    id: Mapped[str] = mapped_column(String(26), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(64), nullable=False)
    job_id: Mapped[str] = mapped_column(String(26), ForeignKey("catalog_import_jobs.id", ondelete="RESTRICT"), nullable=False)
    actor_id: Mapped[str] = mapped_column(String(36), nullable=False)
    entity_type: Mapped[str] = mapped_column(String(32), nullable=False)
    entity_id: Mapped[str] = mapped_column(String(26), nullable=False)
    external_ref: Mapped[str | None] = mapped_column(String(100))
    action: Mapped[str] = mapped_column(String(16), nullable=False)
    detail: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


# Domain events staged in the business transaction; relayed by the outbox relay (py-common).
OUTBOX = outbox_table(Base.metadata)
