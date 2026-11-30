"""Multi-provider journeys: per-step provider/facility and dependency, referrals and their audit trail."""

revision = "0007_care_orchestration"
down_revision = "0006_journey_plan"
branch_labels = None
depends_on = None


def upgrade() -> None:
    from alembic import op

    # Additive only: existing journeys keep working with the new columns empty.
    op.execute(
        """
        ALTER TABLE milestones ADD COLUMN IF NOT EXISTS provider_id VARCHAR(36);
        ALTER TABLE milestones ADD COLUMN IF NOT EXISTS facility_id VARCHAR(36);
        ALTER TABLE milestones ADD COLUMN IF NOT EXISTS party_name VARCHAR(160);
        ALTER TABLE milestones ADD COLUMN IF NOT EXISTS depends_on_milestone_id VARCHAR(26)
            REFERENCES milestones (id) ON DELETE SET NULL;
        ALTER TABLE milestones ADD COLUMN IF NOT EXISTS referral_id VARCHAR(26);
        ALTER TABLE milestones ADD COLUMN IF NOT EXISTS unlocked_at TIMESTAMPTZ;
        ALTER TABLE milestones ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
        CREATE INDEX IF NOT EXISTS ix_milestones_depends_on_milestone_id
            ON milestones (depends_on_milestone_id) WHERE depends_on_milestone_id IS NOT NULL;

        CREATE TABLE IF NOT EXISTS referrals (
            id VARCHAR(26) PRIMARY KEY,
            tenant_id VARCHAR(64) NOT NULL,
            journey_id VARCHAR(26) NOT NULL REFERENCES journeys (id) ON DELETE CASCADE,
            user_id VARCHAR(26) NOT NULL,
            source_milestone_id VARCHAR(26) REFERENCES milestones (id) ON DELETE SET NULL,
            milestone_id VARCHAR(26) REFERENCES milestones (id) ON DELETE SET NULL,
            referrer_type VARCHAR(16) NOT NULL CHECK (referrer_type IN ('provider', 'facility', 'concierge')),
            referrer_id VARCHAR(36),
            referrer_name VARCHAR(160),
            referred_by VARCHAR(36) NOT NULL,
            recipient_type VARCHAR(16) NOT NULL CHECK (recipient_type IN ('provider', 'facility')),
            recipient_id VARCHAR(36) NOT NULL,
            recipient_name VARCHAR(160) NOT NULL,
            service_category VARCHAR(32) NOT NULL,
            note VARCHAR(500),
            status VARCHAR(16) NOT NULL DEFAULT 'pending',
            recipient_status VARCHAR(16) NOT NULL DEFAULT 'pending',
            appointment_id VARCHAR(36),
            shared_grant_ids TEXT[] NOT NULL DEFAULT '{}',
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS ix_referrals_journey_id ON referrals (journey_id);
        CREATE INDEX IF NOT EXISTS ix_referrals_customer ON referrals (tenant_id, user_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS ix_referrals_recipient ON referrals (tenant_id, recipient_type, recipient_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS ix_referrals_referrer ON referrals (tenant_id, referrer_type, referrer_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS referral_events (
            id VARCHAR(26) PRIMARY KEY,
            referral_id VARCHAR(26) NOT NULL REFERENCES referrals (id) ON DELETE CASCADE,
            tenant_id VARCHAR(64) NOT NULL,
            action VARCHAR(32) NOT NULL,
            actor_type VARCHAR(16) NOT NULL,
            actor_id VARCHAR(64),
            from_status VARCHAR(16),
            to_status VARCHAR(16) NOT NULL,
            recipient_status VARCHAR(16) NOT NULL,
            reason VARCHAR(32),
            at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS ix_referral_events_referral_id ON referral_events (referral_id);
        """
    )


def downgrade() -> None:
    from alembic import op

    op.execute(
        """
        DROP TABLE IF EXISTS referral_events;
        DROP TABLE IF EXISTS referrals;
        DROP INDEX IF EXISTS ix_milestones_depends_on_milestone_id;
        ALTER TABLE milestones DROP COLUMN IF EXISTS cancelled_at;
        ALTER TABLE milestones DROP COLUMN IF EXISTS unlocked_at;
        ALTER TABLE milestones DROP COLUMN IF EXISTS referral_id;
        ALTER TABLE milestones DROP COLUMN IF EXISTS depends_on_milestone_id;
        ALTER TABLE milestones DROP COLUMN IF EXISTS party_name;
        ALTER TABLE milestones DROP COLUMN IF EXISTS facility_id;
        ALTER TABLE milestones DROP COLUMN IF EXISTS provider_id;
        """
    )
