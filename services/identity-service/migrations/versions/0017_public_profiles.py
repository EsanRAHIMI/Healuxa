"""Public profiles — identity.openapi.yaml v3.6 (username, bio, photo, links; /v1/people/{username}).

Adds the public-profile fields to ``users`` (username, bio, city, languages, website, social links,
visibility) and two private ones (date of birth, gender), plus ``user_avatars`` for profile photos.
Every existing, non-deleted account gets a username generated from its name or e-mail, the same way
new sign-ups do (domain/username.py). Profiles stay private unless the member makes them public
(provider account types default to public).

Chains after 0016_account_profile.
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

down_revision = "0016_account_profile"
revision = "0017_public_profiles"
branch_labels = None
depends_on = None


def upgrade() -> None:
    from identity_service.domain.username import base_for

    op.add_column("users", sa.Column("username", sa.String(30), nullable=True))
    op.add_column("users", sa.Column("bio", sa.String(300), nullable=True))
    op.add_column("users", sa.Column("city", sa.String(80), nullable=True))
    op.add_column("users", sa.Column("languages", JSONB, nullable=False, server_default="[]"))
    op.add_column("users", sa.Column("website", sa.String(200), nullable=True))
    op.add_column("users", sa.Column("social_links", JSONB, nullable=False, server_default="{}"))
    op.add_column("users", sa.Column("profile_visibility", sa.String(8), nullable=True))
    op.add_column("users", sa.Column("date_of_birth", sa.Date, nullable=True))
    op.add_column("users", sa.Column("gender", sa.String(24), nullable=True))
    op.create_unique_constraint("uq_users_username", "users", ["username"])
    op.create_table(
        "user_avatars",
        sa.Column("user_id", sa.String(26), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("key", sa.String(32), nullable=False, unique=True),
        sa.Column("content_type", sa.String(32), nullable=False),
        sa.Column("data", sa.LargeBinary, nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )

    bind = op.get_bind()
    rows = bind.execute(
        sa.text("SELECT id, full_name, identifier FROM users WHERE status <> 'deleted' ORDER BY created_at, id")
    ).fetchall()
    taken: set[str] = set()
    for user_id, full_name, identifier in rows:
        stem = base_for(full_name, identifier)
        name, n = stem, 1
        while name in taken:
            n += 1
            name = f"{stem}{n}"
        taken.add(name)
        bind.execute(sa.text("UPDATE users SET username = :u WHERE id = :id"), {"u": name, "id": user_id})


def downgrade() -> None:
    op.drop_table("user_avatars")
    op.drop_constraint("uq_users_username", "users", type_="unique")
    for column in (
        "gender", "date_of_birth", "profile_visibility", "social_links", "website", "languages", "city", "bio",
        "username",
    ):
        op.drop_column("users", column)
