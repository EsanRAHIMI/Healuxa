"""Doctor profile handover and facility membership access — provider.openapi.yaml v3.16.

* ``provider_invitations.kind`` (``claim`` for an unowned profile, ``transfer`` for handing an owned
  profile to the doctor) and ``previous_user_id`` (the owner when a transfer was issued; acceptance
  fails if ownership changed meanwhile). ``revoked_by``/``revoked_at`` record withdrawals.
* ``facility_staff.finance_access`` and ``facility_invitations.finance_access``: access to the facility's
  transactions, granted separately from the role (facility_admin and billing always have it).
* ``access_audit_log``: append-only history of who invited, accepted, revoked, changed or removed access
  to a doctor profile or a facility. Ids and enum values only.

All columns are nullable or carry a server default, so the previous release keeps working.
Chains after 0008_provider_invitations.
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0009_access_invitations"
down_revision = "0008_provider_invitations"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("provider_invitations", sa.Column("kind", sa.String(16), nullable=False, server_default="claim"))
    op.add_column("provider_invitations", sa.Column("previous_user_id", sa.String(36), nullable=True))
    op.add_column("provider_invitations", sa.Column("revoked_by", sa.String(36), nullable=True))
    op.add_column("provider_invitations", sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True))
    op.create_check_constraint("ck_provider_invitations_kind", "provider_invitations", "kind IN ('claim', 'transfer')")

    op.add_column("facility_invitations", sa.Column("finance_access", sa.Boolean(), nullable=False, server_default=sa.text("false")))
    op.add_column("facility_invitations", sa.Column("revoked_by", sa.String(36), nullable=True))
    op.add_column("facility_invitations", sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True))

    op.add_column("facility_staff", sa.Column("finance_access", sa.Boolean(), nullable=False, server_default=sa.text("false")))
    op.add_column("facility_staff", sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True))

    op.create_table(
        "access_audit_log",
        sa.Column("id", sa.String(26), primary_key=True),
        sa.Column("tenant_id", sa.String(64), nullable=False),
        sa.Column("entity_type", sa.String(16), nullable=False),
        sa.Column("entity_id", sa.String(26), nullable=False),
        sa.Column("action", sa.String(40), nullable=False),
        sa.Column("actor_id", sa.String(36), nullable=False),
        sa.Column("subject_user_id", sa.String(36), nullable=True),
        sa.Column("invitation_id", sa.String(26), nullable=True),
        sa.Column("detail", JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("entity_type IN ('provider', 'facility')", name="ck_access_audit_entity_type"),
    )
    op.create_index("ix_access_audit_entity", "access_audit_log", ["entity_type", "entity_id", "created_at"])


def downgrade() -> None:
    op.drop_index("ix_access_audit_entity", table_name="access_audit_log")
    op.drop_table("access_audit_log")
    op.drop_column("facility_staff", "updated_at")
    op.drop_column("facility_staff", "finance_access")
    op.drop_column("facility_invitations", "revoked_at")
    op.drop_column("facility_invitations", "revoked_by")
    op.drop_column("facility_invitations", "finance_access")
    op.drop_constraint("ck_provider_invitations_kind", "provider_invitations", type_="check")
    op.drop_column("provider_invitations", "revoked_at")
    op.drop_column("provider_invitations", "revoked_by")
    op.drop_column("provider_invitations", "previous_user_id")
    op.drop_column("provider_invitations", "kind")
