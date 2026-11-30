"""Delivery-only secret template parameters (password reset links), cleared once a delivery is final."""

revision = "0002_delivery_secret_params"
down_revision = "0001_notification_schema"
branch_labels = None
depends_on = None

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql


def upgrade() -> None:
    op.add_column("deliveries", sa.Column("secret_params", postgresql.JSONB(astext_type=sa.Text()), nullable=True))


def downgrade() -> None:
    op.drop_column("deliveries", "secret_params")
