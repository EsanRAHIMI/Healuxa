"""Laboratory test details on services — provider.openapi.yaml v3.11.

Optional on any service, shown for laboratory tests: where the sample is taken (at the centre, at
home or either), preparation before the test (per language) and the usual time to the result.

Chains after 0005_commission_agreements.
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0006_lab_test_fields"
down_revision = "0005_commission_agreements"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("service_offerings", sa.Column("sample_collection", sa.String(16), nullable=True))
    op.add_column("service_offerings", sa.Column("preparation", JSONB, nullable=False, server_default="{}"))
    op.add_column("service_offerings", sa.Column("turnaround_hours", sa.Integer, nullable=True))
    op.create_check_constraint(
        "ck_offerings_sample_collection", "service_offerings", "sample_collection IS NULL OR sample_collection IN ('in_center', 'home', 'both')"
    )
    op.create_check_constraint(
        "ck_offerings_turnaround", "service_offerings", "turnaround_hours IS NULL OR turnaround_hours BETWEEN 1 AND 2160"
    )


def downgrade() -> None:
    op.drop_constraint("ck_offerings_turnaround", "service_offerings", type_="check")
    op.drop_constraint("ck_offerings_sample_collection", "service_offerings", type_="check")
    for column in ("turnaround_hours", "preparation", "sample_collection"):
        op.drop_column("service_offerings", column)
