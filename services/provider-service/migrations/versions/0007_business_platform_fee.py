"""Business-specific Healuxa commission — provider.openapi.yaml v3.13.

``facilities.platform_fee_bps`` is Healuxa's commission for one business, set only by the super admin
(``commission:manage``); NULL means the platform default (payment-service ``PLATFORM_FEE_BPS``). Every
change is kept in ``platform_fee_changes``.

Chains after 0006_lab_test_fields.
"""

import sqlalchemy as sa
from alembic import op

revision = "0007_business_platform_fee"
down_revision = "0006_lab_test_fields"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("facilities", sa.Column("platform_fee_bps", sa.Integer, nullable=True))
    op.create_check_constraint("ck_facilities_platform_fee", "facilities", "platform_fee_bps IS NULL OR platform_fee_bps BETWEEN 0 AND 5000")
    op.create_table(
        "platform_fee_changes",
        sa.Column("id", sa.String(26), primary_key=True),
        sa.Column("tenant_id", sa.String(64), nullable=False),
        sa.Column("facility_id", sa.String(26), sa.ForeignKey("facilities.id", ondelete="CASCADE"), nullable=False),
        sa.Column("old_bps", sa.Integer, nullable=True),
        sa.Column("new_bps", sa.Integer, nullable=True),
        sa.Column("changed_by", sa.String(36), nullable=False),
        sa.Column("note", sa.Text, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_platform_fee_changes_facility", "platform_fee_changes", ["facility_id", "created_at"])


def downgrade() -> None:
    op.drop_index("ix_platform_fee_changes_facility", table_name="platform_fee_changes")
    op.drop_table("platform_fee_changes")
    op.drop_constraint("ck_facilities_platform_fee", "facilities", type_="check")
    op.drop_column("facilities", "platform_fee_bps")
