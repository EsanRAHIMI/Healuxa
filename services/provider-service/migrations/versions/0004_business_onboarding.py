"""Business onboarding — provider.openapi.yaml v3.8.

A facility (hospital, clinic, laboratory…) now starts as a private **draft**: type, name, city and
the responsible person's e-mail are enough. The licence and the content publication licence are
given when it is **submitted for review**; reviewers can verify, reject or **request changes** on
named fields. Publishing (verified) and taking bookings (``booking_enabled``) are separate steps.
A **test** facility walks the same path but is never public, never bookable and emits no events.
Staff are added by **invitation** (e-mail + role, accepted through a single-use link).

Existing verified facilities keep taking bookings (``booking_enabled`` set to true).

Chains after 0003_catalog_import.
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0004_business_onboarding"
down_revision = "0003_catalog_import"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column("facilities", "verification_status", existing_type=sa.String(16), type_=sa.String(24))
    op.alter_column("facilities", "license_authority", existing_type=sa.String(64), nullable=True)
    op.alter_column("facilities", "license_number", existing_type=sa.String(64), nullable=True)
    op.add_column("facilities", sa.Column("contact_email", sa.String(320), nullable=True))
    op.add_column("facilities", sa.Column("public_email", sa.String(320), nullable=True))
    op.add_column("facilities", sa.Column("city", sa.String(100), nullable=True))
    op.add_column("facilities", sa.Column("is_test", sa.Boolean, nullable=False, server_default=sa.false()))
    op.add_column("facilities", sa.Column("booking_enabled", sa.Boolean, nullable=False, server_default=sa.false()))
    op.add_column("facilities", sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("facilities", sa.Column("review_fields", JSONB, nullable=False, server_default="[]"))
    op.execute("UPDATE facilities SET booking_enabled = true WHERE verification_status = 'verified'")
    op.execute("UPDATE facilities SET submitted_at = created_at WHERE verification_status <> 'unverified'")
    op.create_table(
        "facility_invitations",
        sa.Column("id", sa.String(26), primary_key=True),
        sa.Column("tenant_id", sa.String(64), nullable=False),
        sa.Column("facility_id", sa.String(26), sa.ForeignKey("facilities.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("email", sa.String(320), nullable=False),
        sa.Column("role", sa.String(32), nullable=False),
        sa.Column("token_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("status", sa.String(16), nullable=False, server_default="pending"),
        sa.Column("invited_by", sa.String(36), nullable=False),
        sa.Column("accepted_by", sa.String(36), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("accepted_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("status IN ('pending', 'accepted', 'revoked')", name="ck_facility_invitations_status"),
    )
    op.create_index(
        "uq_facility_invitations_pending",
        "facility_invitations",
        ["facility_id", "email"],
        unique=True,
        postgresql_where=sa.text("status = 'pending'"),
    )


def downgrade() -> None:
    op.drop_index("uq_facility_invitations_pending", table_name="facility_invitations")
    op.drop_table("facility_invitations")
    for column in ("review_fields", "submitted_at", "booking_enabled", "is_test", "city", "public_email", "contact_email"):
        op.drop_column("facilities", column)
    op.execute("UPDATE facilities SET license_authority = 'UNKNOWN' WHERE license_authority IS NULL")
    op.execute("UPDATE facilities SET license_number = id WHERE license_number IS NULL")
    op.alter_column("facilities", "license_number", existing_type=sa.String(64), nullable=False)
    op.alter_column("facilities", "license_authority", existing_type=sa.String(64), nullable=False)
    op.execute("UPDATE facilities SET verification_status = 'unverified' WHERE verification_status IN ('draft', 'changes_requested')")
    op.alter_column("facilities", "verification_status", existing_type=sa.String(24), type_=sa.String(16))
