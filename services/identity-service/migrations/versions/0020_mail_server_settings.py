"""Mail server settings — identity.openapi.yaml v3.11 (/v1/iam/email-settings, /v1/internal/email-settings).

Adds ``mail_server_settings`` (one row per tenant): the outgoing SMTP server a super admin manages in
the admin console. The password column holds only ciphertext (Fernet with the service key). The new
``email_settings:manage`` permission is added to the superadmin role at start-up
(domain/admin_service.py ``ADMIN_PERMISSIONS``), so no role rows change here.

Additive only. Chains after 0019_email_verification.
"""

import sqlalchemy as sa
from alembic import op

down_revision = "0019_email_verification"
revision = "0020_mail_server_settings"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "mail_server_settings",
        sa.Column("tenant_id", sa.String(64), primary_key=True),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("host", sa.String(255), nullable=False),
        sa.Column("port", sa.Integer(), nullable=False),
        sa.Column("security", sa.String(16), nullable=False),
        sa.Column("username", sa.String(320), nullable=False),
        sa.Column("password_enc", sa.Text(), nullable=True),
        sa.Column("from_address", sa.String(320), nullable=False),
        sa.Column("from_name", sa.String(120), nullable=False),
        sa.Column("reply_to", sa.String(320), nullable=True),
        sa.Column("updated_by", sa.String(26), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("mail_server_settings")
