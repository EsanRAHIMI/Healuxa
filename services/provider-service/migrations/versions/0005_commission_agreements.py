"""Commission agreements between a doctor (provider) and a business (facility) — provider.openapi.yaml v3.9.

Either side proposes the business's share of what remains after Healuxa's fixed commission; the other
side accepts or declines. Every proposal and decision is kept as the shared history (both sides and
Healuxa staff can see it). The agreed share is the latest accepted proposal for the pair.

Chains after 0004_business_onboarding.
"""

import sqlalchemy as sa
from alembic import op

revision = "0005_commission_agreements"
down_revision = "0004_business_onboarding"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "commission_proposals",
        sa.Column("id", sa.String(26), primary_key=True),
        sa.Column("tenant_id", sa.String(64), nullable=False),
        sa.Column("facility_id", sa.String(26), sa.ForeignKey("facilities.id", ondelete="CASCADE"), nullable=False),
        sa.Column("provider_id", sa.String(26), sa.ForeignKey("providers.id", ondelete="CASCADE"), nullable=False),
        sa.Column("business_share_bps", sa.Integer, nullable=False),
        sa.Column("proposed_by_side", sa.String(16), nullable=False),
        sa.Column("proposed_by", sa.String(36), nullable=False),
        sa.Column("note", sa.Text, nullable=True),
        sa.Column("status", sa.String(16), nullable=False, server_default="pending"),
        sa.Column("decided_by", sa.String(36), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("decision_note", sa.Text, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("business_share_bps BETWEEN 0 AND 10000", name="ck_commission_share"),
        sa.CheckConstraint("proposed_by_side IN ('facility', 'provider')", name="ck_commission_side"),
        sa.CheckConstraint("status IN ('pending', 'accepted', 'declined', 'withdrawn', 'superseded')", name="ck_commission_status"),
    )
    op.create_index("ix_commission_pair", "commission_proposals", ["facility_id", "provider_id", "created_at"])
    op.create_index(
        "uq_commission_pending",
        "commission_proposals",
        ["facility_id", "provider_id"],
        unique=True,
        postgresql_where=sa.text("status = 'pending'"),
    )


def downgrade() -> None:
    op.drop_index("uq_commission_pending", table_name="commission_proposals")
    op.drop_index("ix_commission_pair", table_name="commission_proposals")
    op.drop_table("commission_proposals")
