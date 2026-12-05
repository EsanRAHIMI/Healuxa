# Deployment handover — HEALUXA 1.0.0

For the agent deploying to production on Dokploy. This document describes what to deploy and how to
check it. It does not deploy anything. Engineering work is finished on `main`. What remains is
supplying configuration and credentials, plus the activation steps owned by the owner (section 9).

## 1. Release

| | |
|---|---|
| Release | tag **`v1.0.0`** on `main`. The tagged commit is the merge commit that added this file. `git rev-parse v1.0.0` gives the exact SHA. |
| Repository | `https://github.com/EsanRAHIMI/Healuxa.git` (single branch: `main`) |
| Compose entry point | `./compose.dokploy.yml`, with the repository root as build context |
| Env template | `infrastructure/production/dokploy.env.example` |
| Detail docs | `infrastructure/production/DOKPLOY.md` (first install), `infrastructure/production/LAUNCH_RUNBOOK.md` (upgrade of the running stack), `docs/catalog-import.md` |
| Mobile | `ae.healuxa.app` 1.0.0 (iOS build 4 / Android versionCode 4), Expo SDK 58. Mobile is built with EAS and is not part of the server deploy. |

### What is verified at this commit

- CI on `main` is green: lint, type checks, unit and integration tests for every service, web, mobile, image builds, CodeQL and gitleaks.
- The whole backend ran natively on one machine (11 services, Postgres 16, Mongo replica set, Redis and NATS JetStream). These end-to-end smoke scripts passed against it: `booking_e2e`, `journey_e2e`, `records_e2e`, `care_orchestration_e2e`, `assistant_e2e` (fake LLM), `password_reset_e2e` (log email driver) and `catalog_import_e2e`.
- `npm run web:build` passes.
- The gateway `nginx.conf` passes `nginx -t`.

### Not verified

- Docker images are built by CI only; this compose file has not been run on a host.
- Real third-party delivery has not been exercised: SMTP, APNs/FCM, live Stripe and the real Anthropic API.
- The app has not been run on a physical device.

## 2. Topology and start order

The compose file encodes all of the order below through `depends_on`. Each step waits on the previous one:

1. `postgres` (16, named volume), `redis`, `nats` (JetStream, named volume).
2. `postgres-bootstrap` (one-shot) creates each service role and database that does not exist yet. It is idempotent: it never changes an existing role, password, owner or data.
3. Nine one-shot `*-migrate` jobs run `alembic upgrade head`: identity, provider, appointment, subscription, payment, concierge, notification, transformation-engine and ai-orchestrator.
   - Each service starts only after its job exits 0 (`service_completed_successfully`).
   - `ai-orchestrator-migrate` also waits for `postgres-bootstrap`.
4. Services:
   - Postgres-backed: identity-service, provider-service, appointment-service, subscription-service, payment-service, concierge-service, notification-service, transformation-engine, ai-orchestrator.
   - MongoDB Atlas-backed: profile-service and assessment-service.
5. `gateway` (nginx, `:8080`), the only API entry point, then `web` (Next.js, `:3000`).

### Networking

- Only `web` and `gateway` join `dokploy-network`. Everything else stays on the private `healuxa` network, and no host ports are published.
- Routing:
  - `healuxa.ae` (and optionally `www.healuxa.ae`) → `web:3000`
  - `api.healuxa.ae` → `gateway:8080`, with HTTPS at Traefik.

### External dependencies

| Dependency | Used by | Required to boot? |
|---|---|---|
| MongoDB Atlas (replica set, two DBs and two users) | profile and assessment services | yes |
| Stripe account (keys and webhook secret) | payment-service | yes; sandbox keys are allowed with `PAYMENTS_LIVE_MODE=false` |
| SMTP mail server | notification-service (settings in the super admin console, or `SMTP_*` env) | no (default `EMAIL_DRIVER=log`) |
| APNs `.p8` key and FCM service account | notification-service | no (default `PUSH_DRIVER=log`) |
| Anthropic API | ai-orchestrator | no (without it the assistant reports "unavailable") |
| GA4 and Meta Pixel | web, only after cookie consent | no |

## 3. Environment variables

Set these in the Dokploy Environment tab. Never commit values. The source of truth is `dokploy.env.example`.
Compose marks every **required** variable as `${VAR:?}`, so the stack refuses to start without it.

**Required: generate fresh.** Use `openssl rand -hex 32` for each one, and keep each value independent:

- Postgres passwords: `POSTGRES_PASSWORD`, `IDENTITY_DB_PASSWORD`, `PROVIDER_DB_PASSWORD`, `APPOINTMENT_DB_PASSWORD`, `SUBSCRIPTION_DB_PASSWORD`, `PAYMENT_DB_PASSWORD`, `CONCIERGE_DB_PASSWORD`, `NOTIFICATION_DB_PASSWORD`, `TRANSFORMATION_DB_PASSWORD`, `AI_DB_PASSWORD`.
- Service secrets: `SERVICE_AUTH_CLIENT_SECRET`, `PASSWORD_PEPPER`, `MFA_ENCRYPTION_KEY`.
- **`RECORDS_ENCRYPTION_KEY`**: generate it with `openssl rand -base64 32`; it must decode to exactly 32 bytes.
  - profile-service **refuses to start** in production without a valid key.
  - Back it up outside Dokploy before the first deploy. Losing it makes every stored medical record unreadable.
  - `RECORDS_KEY_ID` defaults to `k1`. To rotate, move the old pair into `RECORDS_RETIRED_KEYS` as `<id>:<key>`.

**Required: from external accounts.**

- `PROFILE_MONGODB_URI` and `ASSESSMENT_MONGODB_URI`: separate Atlas users, limited to `healuxa_profile` and `healuxa_assessment` respectively.
- `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET` and `PAYMENTS_LIVE_MODE`. Live mode requires live keys; never put placeholder keys in to get past validation.

**Optional, with safe defaults.**

| Variable(s) | Default | Purpose |
|---|---|---|
| `SITE_URL`, `JWT_ISSUER` | `https://healuxa.ae`, `https://api.healuxa.ae` | Public URLs |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | empty, `claude-opus-5-5` | AI assistant |
| `EMAIL_DRIVER`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM` | `log`, empty, `587`, empty, empty, `Healuxa <no-reply@healuxa.ae>` | Email fallback, used only while no mail server settings are enabled in the admin console (Admin → Email) |
| `MANAGED_EMAIL_ENABLED`, `MAIL_SETTINGS_CACHE_SECONDS` | `true`, `60` | notification-service: use the super admin's mail server settings (sent only in production/staging or with `ALLOW_REAL_DELIVERY=true`; `EMAIL_DRIVER=disabled` still turns email off) |
| `ALLOW_REAL_DELIVERY` | `false` | Master switch for real email and push |
| `PUSH_DRIVER`, `APNS_KEY_P8`, `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_BUNDLE_ID`, `FCM_SERVICE_ACCOUNT_JSON` | `log`, …, `ae.healuxa.app` | Native push |
| `APPLE_TEAM_ID`, `ANDROID_CERT_SHA256` | empty | Serve `/.well-known/apple-app-site-association` and `assetlinks.json`; both return 404 while unset. The Apple Team ID is `4A6WSFKR2T`. |
| `NEXT_PUBLIC_GA_MEASUREMENT_ID`, `NEXT_PUBLIC_META_PIXEL_ID` | empty | Ad measurement, loaded only after consent |
| `SELLER_LEGAL_NAME`, `SELLER_ADDRESS`, `SELLER_TRN`, `TAX_CONFIG_REVIEWED`, `PLATFORM_FEE_FIXED_MINOR` | empty, `false`, `0` | Invoices and fees; set these before real transactions |
| `PLATFORM_FEE_BPS` | `1000` (10%) | Healuxa's commission, taken out of the service price (not added to the patient's bill). This is the default: the super admin can set a different rate per business on each business page in the admin console. Leave unset to keep 10%; businesses cannot change it. |
| `SUPPORT_EMAIL`, `SUPPORT_PHONE`, `SUPPORT_WHATSAPP` | empty | Contact details shown on the site |
| `APP_VERSION` | empty | Build label shown in health output |
| `SUPERADMIN_EMAILS` | empty | Comma-separated e-mails of the super admins (full admin console at `/admin`). Applied when identity-service starts; the account must already exist. Empty leaves roles unchanged. |

Leave `JWT_PRIVATE_KEY_PEM` **absent**, not empty, so identity uses its database-managed signing keys.

## 4. Database setup and migrations

- **Postgres:** nothing to run by hand. `postgres-bootstrap` creates the roles and databases, and each `*-migrate` job applies its migrations. The jobs are safe to re-run; each one is a no-op once it is at head.
  - To run a job manually: `docker compose -f compose.dokploy.yml run --rm <service>-migrate`. Check a service's state with `alembic current` inside its image.
- **Migration heads in this release:**

  | Service | Head |
  |---|---|
  | identity-service | `0020_mail_server_settings` |
  | provider-service | `0009_access_invitations` |
  | transformation-engine | `0007_care_orchestration` |
  | notification-service | `0003_delivery_address` |
  | ai-orchestrator | `0001_ai_sessions` (new `ai` database) |
  | appointment-service, concierge-service, payment-service, subscription-service | `0001` |

  - Every migration added since the build that currently runs in production is additive: new tables, nullable columns and permission rows. The older build can therefore run against the migrated schema.
- **MongoDB:** profile-service and assessment-service create their indexes on startup. Atlas needs replica-set transactions, which Atlas has by default.
- **Catalogue data:** production holds **no** providers, facilities or services yet. Load the real catalogue after deploy through web admin → *Import catalogue* (`/{locale}/admin/import`):
  1. Run a dry run.
  2. Commit it.
  3. Records stay unverified and private until they have `verified=yes` with a `verification_ref`.

  The format is in `docs/catalog-import.md`. Never load invented data.

## 5. Deployment sequence

1. Record the commit Dokploy currently runs; it is the rollback target.
2. Take backups (section 6) and confirm they completed.
3. Set every required variable from section 3. Back up `RECORDS_ENCRYPTION_KEY`, `PASSWORD_PEPPER`, `MFA_ENCRYPTION_KEY` and `SERVICE_AUTH_CLIENT_SECRET` in the password manager. Changing them later breaks sessions, MFA or records.
4. Point the Dokploy compose app at tag `v1.0.0` (or `main` at that commit) and deploy.
5. Watch the logs:
   - `postgres-bootstrap` and all nine `*-migrate` jobs exit 0.
   - Every service passes its healthcheck.
6. Run the checks in section 7.
7. Turn on the optional integrations (section 9) one at a time, re-checking after each.

**First install versus upgrade.**

- **Fresh install:** follow `infrastructure/production/DOKPLOY.md`. It needs new named volumes.
- **Upgrade of the existing stack:** follow `infrastructure/production/LAUNCH_RUNBOOK.md`. It uses the existing volumes, and only new roles and databases (`ai`) are created.
- Never use "Fresh volumes" to repair production.

## 6. Backup and rollback

**Before every deploy:**

- Take a `pg_dumpall` (or per-database `pg_dump -Fc`) of the Postgres volume.
- Take an Atlas snapshot of `healuxa_profile` (this includes GridFS record files) and `healuxa_assessment`.
- Back up the NATS volume. It is optional, because the outbox tables re-publish undelivered events.
- Test a restore once, before relying on these backups.

**Rollback:**

1. Redeploy the previously recorded commit. The schema changes are additive, so the old build runs on the migrated databases.
2. **Do not** run Alembic downgrades in production unless a specific migration is shown to be the cause.
3. If data must be restored, stop the stack, restore the Postgres dump and the Atlas snapshot from the same point in time, then redeploy.
4. Keep `RECORDS_ENCRYPTION_KEY` unchanged across rollback, or records written under it become unreadable.

## 7. Post-deploy verification

```bash
curl -fsS https://healuxa.ae/en -o /dev/null -w '%{http_code}\n'                      # 200
curl -fsS 'https://healuxa.ae/api/health?deep=1'                                     # every backend ok
curl -fsS https://api.healuxa.ae/v1/services -o /dev/null -w '%{http_code}\n'          # 200
curl -s   https://api.healuxa.ae/v1/ai/sessions -o /dev/null -w '%{http_code}\n'       # 401
curl -s   https://api.healuxa.ae/v1/records -o /dev/null -w '%{http_code}\n'           # 401
curl -s   https://api.healuxa.ae/v1/admin/catalog-imports -o /dev/null -w '%{http_code}\n' # 401
# must stay blocked publicly (404):
for p in /v1/auth/service-token /v1/auth/introspect /v1/internal/x /metrics; do
  curl -s -o /dev/null -w "$p %{http_code}\n" "https://api.healuxa.ae$p"; done
```

Then check:

- **Profile readiness:** `/ready` on profile-service reports `"records": "available"`. It is reachable inside the network only.
- **Signed-in walk-through:**
  1. Register and sign in.
  2. Open the dashboard.
  3. Start a journey.
  4. Send one assistant message (once the Anthropic key is set).
  5. In records, upload a test PDF, then share, revoke and delete it.
  6. Request a password reset (once SMTP is on).
  7. As admin, run a catalogue import dry run with the downloaded template.
- **Mobile links:** once `APPLE_TEAM_ID` and `ANDROID_CERT_SHA256` are set, `https://healuxa.ae/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` return 200 JSON.

## 8. Operational notes

- The gateway rate-limits per IP and caps request bodies:
  - 2 MB by default;
  - 11 MB on `/v1/records`;
  - 6 MB on `/v1/admin/catalog-imports`.
- Services log JSON with a trace id. Secrets, tokens and medical content are never logged.
- Start with one worker per Python service, then scale from measurements.

## 9. Remaining activation steps

These need credentials, data, legal approval or devices. The code for each is complete.

| # | Step | Owner action | Switch |
|---|---|---|---|
| 1 | Production datastores | Create Atlas users and URIs; generate the secrets in section 3 | required variables |
| 2 | Payments | Stripe account, keys and webhook endpoint `https://api.healuxa.ae/v1/payments/webhooks/stripe`; seller details and tax review | `PAYMENTS_LIVE_MODE`, `SELLER_*`, `TAX_CONFIG_REVIEWED=true` |
| 3 | Email | Mailbox with SPF and DKIM for `healuxa.ae`; a super admin enters server, username, password and from address in Admin → Email, sends a test email, then turns sending on. The password is stored encrypted with `MFA_ENCRYPTION_KEY` (changing that key makes it unreadable; re-enter it). | Admin → Email (or the env fallback `EMAIL_DRIVER=smtp`, `SMTP_*`, `ALLOW_REAL_DELIVERY=true`) |
| 4 | Push | APNs auth key (.p8, Key ID, Team `4A6WSFKR2T`) and Firebase service account | `PUSH_DRIVER=native`, `APNS_*`, `FCM_SERVICE_ACCOUNT_JSON` |
| 5 | AI assistant | Anthropic API key | `ANTHROPIC_API_KEY` |
| 6 | App links | Team ID `4A6WSFKR2T`; Android signing SHA-256 from Play Console | `APPLE_TEAM_ID`, `ANDROID_CERT_SHA256` |
| 7 | Ad measurement | GA4 property (privacy settings in env template) and Meta Pixel | `NEXT_PUBLIC_GA_MEASUREMENT_ID`, `NEXT_PUBLIC_META_PIXEL_ID` |
| 8 | Real catalogue | Verified provider, clinic and service data in the import template | admin import (section 4) |
| 9 | Mobile release | Device test on a physical iPhone and Android; `eas build` and `eas submit` (ASC app `6829210376`); store listings | `apps/mobile/STORE_READINESS.md` |
| 10 | Legal | Sign-off on privacy policy, terms, consent texts and medical-records handling | — |
