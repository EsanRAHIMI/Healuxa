"""Admin console — identity.openapi.yaml v3.7 (users, roles, audit under /v1/iam).

Adds the ``superadmin`` role and ``admin_audit_log``. The super admin role holds every permission of
the other roles plus user, role, session and audit management; its permission list is refreshed and
its members are synchronised from the SUPERADMIN_EMAILS setting each time the service starts
(domain/admin_service.py), so it is never granted through the API.

Chains after 0017_public_profiles.
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

down_revision = "0017_public_profiles"
revision = "0018_admin_console"
branch_labels = None
depends_on = None

SUPERADMIN_ROLE_ID = "01JROLE00000000000000SUPER"


def upgrade() -> None:
    op.create_table(
        "admin_audit_log",
        sa.Column("id", sa.String(26), primary_key=True),
        sa.Column("tenant_id", sa.String(64), nullable=False),
        sa.Column("actor_user_id", sa.String(26), nullable=True),
        sa.Column("action", sa.String(64), nullable=False),
        sa.Column("target_user_id", sa.String(26), nullable=True),
        sa.Column("detail", JSONB, nullable=False, server_default="{}"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_admin_audit_created", "admin_audit_log", ["tenant_id", "created_at"])
    op.create_index("ix_admin_audit_target", "admin_audit_log", ["target_user_id"])
    op.create_index("ix_users_created_at", "users", ["created_at"])
    op.execute(
        f"""
        INSERT INTO roles (id, name, tenant_id, permissions)
        SELECT '{SUPERADMIN_ROLE_ID}', 'superadmin', 'healuxa-dubai', '{{}}'::varchar(128)[]
        WHERE NOT EXISTS (SELECT 1 FROM roles WHERE tenant_id = 'healuxa-dubai' AND name = 'superadmin')
        """
    )


def downgrade() -> None:
    op.execute("DELETE FROM user_roles WHERE role_id IN (SELECT id FROM roles WHERE name = 'superadmin')")
    op.execute("DELETE FROM roles WHERE name = 'superadmin'")
    op.drop_index("ix_users_created_at", table_name="users")
    op.drop_index("ix_admin_audit_target", table_name="admin_audit_log")
    op.drop_index("ix_admin_audit_created", table_name="admin_audit_log")
    op.drop_table("admin_audit_log")
