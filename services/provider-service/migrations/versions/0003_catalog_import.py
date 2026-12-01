"""Bulk catalogue import: external references, unclaimed practitioner profiles, import jobs and audit log.

- `external_ref` on facilities, branches, providers and service_offerings: the operator's own key from the
  import sheet. Unique per tenant, so a re-import updates the same row instead of creating a duplicate.
- `providers.user_id` becomes nullable: an imported practitioner has no account until one claims it.
  The (tenant_id, user_id) unique constraint still holds for every claimed profile.
- `catalog_import_jobs`: one uploaded file, its parsed rows, the dry-run report and the commit result.
- `catalog_audit_log`: one append-only entry per record an import created or changed.
"""

revision = "0003_catalog_import"
down_revision = "0002_content_license"
branch_labels = None
depends_on = None

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

_REF_TABLES = ("facilities", "branches", "providers", "service_offerings")


def upgrade() -> None:
    for table in _REF_TABLES:
        op.add_column(table, sa.Column("external_ref", sa.String(length=100), nullable=True))
        op.create_index(
            f"uq_{table}_external_ref",
            table,
            ["tenant_id", "external_ref"],
            unique=True,
            postgresql_where=sa.text("external_ref IS NOT NULL"),
        )
    op.alter_column("providers", "user_id", existing_type=sa.String(length=36), nullable=True)

    op.create_table(
        "catalog_import_jobs",
        sa.Column("id", sa.String(length=26), nullable=False),
        sa.Column("tenant_id", sa.String(length=64), nullable=False),
        sa.Column("created_by", sa.String(length=36), nullable=False),
        sa.Column("filename", sa.String(length=255), nullable=False),
        sa.Column("file_format", sa.String(length=8), nullable=False),
        sa.Column("file_sha256", sa.String(length=64), nullable=False),
        sa.Column("file_size", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("rows", postgresql.JSONB(astext_type=sa.Text()), server_default=sa.text("'{}'::jsonb"), nullable=False),
        sa.Column("summary", postgresql.JSONB(astext_type=sa.Text()), server_default=sa.text("'{}'::jsonb"), nullable=False),
        sa.Column("errors", postgresql.JSONB(astext_type=sa.Text()), server_default=sa.text("'[]'::jsonb"), nullable=False),
        sa.Column("error_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("committed_by", sa.String(length=36), nullable=True),
        sa.Column("committed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "status IN ('validated', 'invalid', 'committed', 'failed')", name="ck_catalog_import_jobs_status"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_catalog_import_jobs_tenant_created", "catalog_import_jobs", ["tenant_id", "created_at"])

    op.create_table(
        "catalog_audit_log",
        sa.Column("id", sa.String(length=26), nullable=False),
        sa.Column("tenant_id", sa.String(length=64), nullable=False),
        sa.Column("job_id", sa.String(length=26), nullable=False),
        sa.Column("actor_id", sa.String(length=36), nullable=False),
        sa.Column("entity_type", sa.String(length=32), nullable=False),
        sa.Column("entity_id", sa.String(length=26), nullable=False),
        sa.Column("external_ref", sa.String(length=100), nullable=True),
        sa.Column("action", sa.String(length=16), nullable=False),
        sa.Column("detail", postgresql.JSONB(astext_type=sa.Text()), server_default=sa.text("'{}'::jsonb"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["job_id"], ["catalog_import_jobs.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_catalog_audit_log_job", "catalog_audit_log", ["job_id"])
    op.create_index("ix_catalog_audit_log_entity", "catalog_audit_log", ["entity_type", "entity_id"])


def downgrade() -> None:
    op.drop_index("ix_catalog_audit_log_entity", table_name="catalog_audit_log")
    op.drop_index("ix_catalog_audit_log_job", table_name="catalog_audit_log")
    op.drop_table("catalog_audit_log")
    op.drop_index("ix_catalog_import_jobs_tenant_created", table_name="catalog_import_jobs")
    op.drop_table("catalog_import_jobs")
    # Unclaimed (imported) profiles cannot survive a NOT NULL owner; remove them before tightening.
    op.execute("DELETE FROM providers WHERE user_id IS NULL")
    op.alter_column("providers", "user_id", existing_type=sa.String(length=36), nullable=False)
    for table in reversed(_REF_TABLES):
        op.drop_index(f"uq_{table}_external_ref", table_name=table)
        op.drop_column(table, "external_ref")
