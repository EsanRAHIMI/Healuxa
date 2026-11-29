"""Grant referral permissions — transformation.openapi.yaml v3.4 (referrals).

Customers, practitioners and facility staff are ordinary `user` accounts: `referrals:read` and
`referrals:write` grant nothing by themselves. transformation-engine derives each caller's part in a
referral (the journey's customer, staff of the referring or receiving practice, verified live with
provider-service) and answers 404 to anyone else. Platform admins also coordinate referrals
(`concierge:coordinate`, granted in 0009).

Chains after 0012_records_permissions.
"""

down_revision = "0012_records_permissions"
revision = "0013_referral_permissions"
branch_labels = None
depends_on = None

_GRANTS = {
    "user": ("referrals:read", "referrals:write"),
    "admin": ("referrals:read", "referrals:write"),
}


def _add(role: str, permissions: tuple[str, ...]) -> str:
    values = ", ".join(f"'{p}'" for p in permissions)
    return f"""
        UPDATE roles
        SET permissions = (
            SELECT ARRAY(
                SELECT DISTINCT p
                FROM unnest(COALESCE(permissions, '{{}}'::varchar(128)[]) || ARRAY[{values}]::varchar(128)[]) AS p
                ORDER BY p
            )
        )
        WHERE name = '{role}' AND tenant_id = 'healuxa-dubai';
    """


def _remove(role: str, permissions: tuple[str, ...]) -> str:
    values = ", ".join(f"'{p}'" for p in permissions)
    return f"""
        UPDATE roles
        SET permissions = COALESCE(
            ARRAY(
                SELECT p FROM unnest(COALESCE(permissions, '{{}}'::varchar(128)[])) AS p
                WHERE p NOT IN ({values}) ORDER BY p
            ),
            '{{}}'::varchar(128)[]
        )
        WHERE name = '{role}' AND tenant_id = 'healuxa-dubai';
    """


def upgrade() -> None:
    from alembic import op

    for role, permissions in _GRANTS.items():
        op.execute(_add(role, permissions))


def downgrade() -> None:
    from alembic import op

    for role, permissions in _GRANTS.items():
        op.execute(_remove(role, permissions))
