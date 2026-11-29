# Launch runbook: deploying `main` to production

Production (`healuxa.ae`, `api.healuxa.ae`) runs an older build: `/v1/ai/*` returns 404 there.
This runbook takes it to current `main` (journeys #19, dashboards #30, assistant #31, records #32 and
later merges). Every step that changes production needs the owner's go-ahead.

## 1. Owner inputs (Dokploy → Environment tab; names only, never paste values in chat or Git)

| Variable | New? | How to produce | Notes |
|---|---|---|---|
| `AI_DB_PASSWORD` | yes | `openssl rand -base64 32` | Used by `postgres-bootstrap` to create role `hx_ai` and database `ai`. |
| `RECORDS_ENCRYPTION_KEY` | yes | `openssl rand -base64 32` | **Required**: the stack does not start without it. Store a copy in the password manager before deploying; losing it makes every stored record unreadable. |
| `RECORDS_KEY_ID` | yes | `k1` | Change only when rotating keys (old value moves to `RECORDS_RETIRED_KEYS` as `<id>:<key>`). |
| `ANTHROPIC_API_KEY` | yes | Anthropic console | Optional for boot. Without it `/ready` reports `assistant: unavailable` and assistant messages return 503; set it before advertising the assistant. |
| `ANTHROPIC_MODEL` | yes | default `claude-opus-5-5` | |

All other variables are unchanged from the current deployment (see `dokploy.env.example`).

## 2. What happens on deploy (automatic)

1. `postgres` starts on the existing volume (no data change).
2. `postgres-bootstrap` creates any missing service role/database (`ai` on this deploy). It is
   idempotent: existing roles, passwords, owners and data are never altered.
3. Each `*-migrate` job runs `alembic upgrade head`:
   - identity `0011_ai_permissions`, `0012_records_permissions`: add role permissions only.
   - transformation `0006_journey_plan`: additive nullable columns.
   - ai-orchestrator: creates its own tables in the new `ai` database.
4. Services start; the gateway already routes `/v1/ai/` (SSE, unbuffered) and `/v1/records` (11 MB cap).

## 3. Before pressing Deploy

- [ ] Note the currently deployed commit in Dokploy (needed for rollback).
- [ ] Take a fresh PostgreSQL dump and confirm the Atlas (Mongo) snapshot time.
- [ ] Variables from section 1 saved; `RECORDS_ENCRYPTION_KEY` backed up outside Dokploy.

## 4. Verify after deploy

```bash
curl -fsS https://healuxa.ae/en -o /dev/null -w '%{http_code}\n'            # 200
curl -fsS https://api.healuxa.ae/v1/services -o /dev/null -w '%{http_code}\n' # 200
curl -s  https://api.healuxa.ae/v1/ai/sessions -o /dev/null -w '%{http_code}\n' # 401 (route exists, auth required)
curl -s  https://api.healuxa.ae/v1/records -o /dev/null -w '%{http_code}\n'     # 401
```

- Dokploy logs: every `*-migrate` job and `postgres-bootstrap` exited 0; every service `/ready` healthy.
- Signed-in walk on the site: dashboard, journey, assistant (one message), records (upload a test PDF,
  share, revoke, then delete it).
- Internal routes stay blocked publicly: `/v1/auth/service-token`, `/v1/auth/introspect`,
  `/v1/internal/*`, `/metrics`.

## 5. Rollback

Redeploy the commit noted in section 3. All schema changes in this release are additive, so the
previous build runs against the migrated databases. The new `ai` database is simply unused.
Do not run Alembic downgrades in production unless a specific migration is the cause.
