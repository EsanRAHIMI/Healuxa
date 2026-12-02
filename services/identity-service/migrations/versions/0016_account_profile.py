"""Account profile fields and short account numbers — identity.openapi.yaml v3.5 (GET/PATCH /auth/me).

Adds the account holder's name, phone, sign-up country and account type to ``users``, plus a short
account number (``AEU2611251403001``: country, type letter, Dubai-time YYMMDD HHMM, per-minute
order). Existing accounts are numbered from their creation time with country ``XX`` (unknown) and
type ``U``; the per-minute counters are seeded so new sign-ups continue the same sequence.

Chains after 0015_catalog_import_permission.
"""

from datetime import timezone
from zoneinfo import ZoneInfo

import sqlalchemy as sa
from alembic import op

down_revision = "0015_catalog_import_permission"
revision = "0016_account_profile"
branch_labels = None
depends_on = None

_DUBAI = ZoneInfo("Asia/Dubai")


def upgrade() -> None:
    op.add_column("users", sa.Column("account_number", sa.String(24), nullable=True))
    op.add_column("users", sa.Column("full_name", sa.String(120), nullable=True))
    op.add_column("users", sa.Column("phone", sa.String(32), nullable=True))
    op.add_column("users", sa.Column("country", sa.String(2), nullable=True))
    op.add_column("users", sa.Column("account_type", sa.String(16), nullable=False, server_default="user"))
    op.create_unique_constraint("uq_users_account_number", "users", ["account_number"])
    op.create_table(
        "account_number_counters",
        sa.Column("key", sa.String(32), primary_key=True),
        sa.Column("last_seq", sa.Integer, nullable=False),
    )

    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT id, created_at FROM users ORDER BY created_at, id")).fetchall()
    counters: dict[str, int] = {}
    for user_id, created_at in rows:
        if created_at.tzinfo is None:
            created_at = created_at.replace(tzinfo=timezone.utc)
        local = created_at.astimezone(_DUBAI)
        key = f"XX{local:%y%m%d%H%M}"
        counters[key] = counters.get(key, 0) + 1
        number = f"XXU{local:%y%m%d}{local:%H%M}{counters[key]:03d}"
        bind.execute(
            sa.text("UPDATE users SET account_number = :n, country = 'XX' WHERE id = :id"),
            {"n": number, "id": user_id},
        )
    for key, seq in counters.items():
        bind.execute(
            sa.text("INSERT INTO account_number_counters (key, last_seq) VALUES (:k, :s)"),
            {"k": key, "s": seq},
        )


def downgrade() -> None:
    op.drop_table("account_number_counters")
    op.drop_constraint("uq_users_account_number", "users", type_="unique")
    for column in ("account_type", "country", "phone", "full_name", "account_number"):
        op.drop_column("users", column)
