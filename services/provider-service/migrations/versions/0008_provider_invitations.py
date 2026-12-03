"""Doctor profile claim invitations — provider.openapi.yaml v3.15.

Platform staff invite an e-mail address to take over an unclaimed doctor profile (``providers.user_id``
NULL, e.g. from a catalogue import). The link's token is stored only as a SHA-256 hash; at most one
invitation is pending per profile.

Chains after 0007_business_platform_fee.
"""

import sqlalchemy as sa
from alembic import op

revision = "0008_provider_invitations"
down_revision = "0007_business_platform_fee"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "provider_invitations",
        sa.Column("id", sa.String(26), primary_key=True),
        sa.Column("tenant_id", sa.String(64), nullable=False),
        sa.Column("provider_id", sa.String(26), sa.ForeignKey("providers.id", ondelete="CASCADE"), nullable=False),
        sa.Column("email", sa.String(320), nullable=False),
        sa.Column("token_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("status", sa.String(16), nullable=False, server_default="pending"),
        sa.Column("invited_by", sa.String(36), nullable=False),
        sa.Column("accepted_by", sa.String(36), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("accepted_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("status IN ('pending', 'accepted', 'revoked')", name="ck_provider_invitations_status"),
    )
    op.create_index("ix_provider_invitations_provider_id", "provider_invitations", ["provider_id"])
    op.create_index(
        "uq_provider_invitations_pending",
        "provider_invitations",
        ["provider_id"],
        unique=True,
        postgresql_where=sa.text("status = 'pending'"),
    )


def downgrade() -> None:
    op.drop_index("uq_provider_invitations_pending", table_name="provider_invitations")
    op.drop_index("ix_provider_invitations_provider_id", table_name="provider_invitations")
    op.drop_table("provider_invitations")
