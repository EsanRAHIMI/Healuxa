# CLAUDE.md — engineering rules for agents in this repository

HEALUXA is a production healthcare and wellness care-coordination platform (UAE first; en/ar/fa with
RTL; AED). It is an existing product: preserve and extend the architecture, do not rewrite it.
Roles and shared conventions for specialist agents are in [AGENTS.md](AGENTS.md).

## Where things are

- Architecture: `Healuxa_TechSpec.md`, `Healuxa_DDD_Boundaries.md`, `docs/ARCHITECTURE.md` (as built).
- Contracts (source of truth for APIs/events): `packages/api-contracts/openapi/*.yaml`, `packages/event-contracts`.
- Deployment, env variables, migration heads, post-deploy checks: `DEPLOYMENT_HANDOVER.md`.
- Cloud development setup and test commands: `docs/CLOUD_DEVELOPMENT.md`.
- `README.md`, `docs/RELEASE_CHECKLIST.md` and `docs/OPERATIONS.md` are partly historical (Docker / Phase 0 / macOS).
  Code on `main` wins over any document.

## Operating model

- Work happens in disposable cloud environments cloned from GitHub. Do not depend on any personal
  machine, external disk, local database or local credential. Bootstrap with `scripts/cloud/setup.sh`.
- GitHub is the persistent source of truth. Push meaningful checkpoints; nothing important may live
  only in an ephemeral session.
- This repository is **public**. Never commit secrets, tokens, signing material, internal hostnames,
  customer or patient data, or private operational/business context. Status reports and the work
  backlog are kept outside this repository.
- Use synthetic data only. Never copy production data into a development environment.

## Change workflow

1. Branch from the latest `origin/main`. Never push to `main`; never force-push; never delete branches or files without owner approval.
2. Read the affected contracts and existing code first. One complete, deployable change per PR — no half-finished features or mocks standing in for real behaviour.
3. **Merging to `main` deploys production automatically.** Every merge must be safe on its own.
4. Database migrations are additive and backward-compatible (new tables, nullable columns, permission rows). Chain `down_revision` to the current head; CI checks downgrade/upgrade and model drift.
5. Contract change → edit the OpenAPI file, bump its version, lint (`npx --no-install redocly lint`), regenerate the client (`npm run generate -w @healuxa/api-client`), export new types in `packages/api-client/src/types.ts`.
6. New top-level public API path → add it to the gateway allow-list in `infrastructure/production/gateway/nginx.conf`. The web calls services internally; mobile goes through the public gateway, so a missing line breaks mobile only.
7. New mobile deep-link path → update both `LINK_PATHS` (`apps/mobile/app.config.ts`) and `APP_LINK_PATHS` (`apps/web/src/lib/app-links.ts`).
8. UI text → add keys to en, fa and ar (`packages/i18n/messages/`, mobile `apps/mobile/src/i18n/`). Respect the sensitive-word check in `packages/i18n/test/catalogs.test.ts`.
9. Run the relevant checks (see `docs/CLOUD_DEVELOPMENT.md`), push, open a PR, wait for **all** CI checks, then merge. Update `DEPLOYMENT_HANDOVER.md` when env variables, migration heads or activation steps change.
10. After a deploy, verify public health endpoints (`DEPLOYMENT_HANDOVER.md` §7) without touching real customer data.

## Boundaries that need the owner

Production configuration or environment variables, direct access to the deployment platform, credentials of any kind,
repository visibility, spending, public App Store or Google Play submission, legal/regulatory statements,
and exporting health data. Mobile builds go to **internal TestFlight / internal testing tracks only**,
and only when requested; do not trigger a store build on every merge.

## Product and medical boundary

HEALUXA coordinates care; it does not diagnose or choose treatment. Never write content that reads as
clinical advice. Event payloads carry ids and enums only — never health data or free text. A doctor is
listed only with a verified, unexpired professional licence; businesses need verification before going live.

## Evidence

Never call something deployed, tested, live or done without evidence (commit SHA, CI run id, or URL plus
date). Separate verified facts from assumptions. Passing tests are not proof of production behaviour.

## Known gotchas

- Python dependencies float (no lock file). If every Python job fails at once on an unrelated change,
  compare resolved versions first. `opentelemetry-api` is capped `<1.46` in `packages/py-common/pyproject.toml` (PR #63).
- A FastAPI router prefix applies to every route in it; top-level paths need their own router registered in `main.py`.
- Redocly breaks on unquoted descriptions containing `: `.
- provider-service tests: `FakeServices` in `tests/conftest.py` must gain every method `HttpServices` gains.
