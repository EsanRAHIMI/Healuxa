"""Deliveries to an e-mail address (no account yet), e.g. a facility invitation.

``deliveries.address`` holds the address only while the delivery is open; the worker clears it once
the delivery is sent, failed or skipped, like ``secret_params``.

Chains after 0002_delivery_secret_params.
"""

import sqlalchemy as sa
from alembic import op

revision = "0003_delivery_address"
down_revision = "0002_delivery_secret_params"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("deliveries", sa.Column("address", sa.String(320), nullable=True))


def downgrade() -> None:
    op.drop_column("deliveries", "address")
