# Cloud development

All engineering work runs in disposable cloud environments (for example Claude Code on the web) that
clone this repository from GitHub. Nothing depends on a personal machine, external disk, local
database or local credential. GitHub is the only persistent state: push work before a session ends.

## 1. Bootstrap

```bash
scripts/cloud/setup.sh        # idempotent; ~45 s on a new VM, a few seconds when everything is present
source .cloud/env.sh          # PG_BIN, PSQL, REDIS_URL, NATS_URL, MONGODB_URI, VENV
scripts/cloud/ready.sh        # readiness gate; exits non-zero if any service is not usable
```

### Session lifecycle (automatic)

Nobody needs to run the commands above by hand in a Claude Code cloud session:

| When | What runs | Effect |
|---|---|---|
| New VM | the cloud environment's setup script, which `exec`s `scripts/cloud/setup.sh` | installs and starts everything |
| Every session start, resume, `/clear` or compaction | `SessionStart` hook in `.claude/settings.json` → `scripts/cloud/session-start.sh` → `setup.sh` | restarts any service a restored VM lost, then `ready.sh`; exports `.cloud/env.sh` into later shell commands; prints a one-line status into the session |
| `scripts/cloud/test-service.sh <job>` | `ready.sh`, and `setup.sh infra` if it fails | tests never run against stopped infrastructure |

Rules that keep this fast and safe:

- Dependencies are reinstalled only when their inputs change: `npm ci` when `package-lock.json` or the
  Node version changes, the Python install when any `pyproject.toml` or the venv's Python changes
  (stamps in `.cloud/*.stamp`). `FORCE_INSTALL=1 scripts/cloud/setup.sh` reinstalls anyway.
- Bootstraps are serialised with `flock` on `.cloud/setup.lock`, so the setup script and the hook
  cannot race on a new VM.
- `ready.sh` checks each service at the protocol level, every probe under a timeout: PostgreSQL login as
  `healuxa` plus every database from `init-databases.sql`; Redis `PING`; NATS JetStream account info;
  MongoDB `rs0` writable primary. `SKIP_MONGODB=1` (or `INSTALL_MONGODB=0` without `mongod`) skips MongoDB.
- The hook does nothing outside cloud sessions (`CLAUDE_CODE_REMOTE` unset), never blocks a session and
  writes its full log to `.cloud/session-start.log`. Set `HEALUXA_FORCE_SESSION_START=1` to run it by hand.
- A session whose working directory is not this checkout (for example a multi-repository session rooted
  one level up) does not load the project hook; the environment setup script and `test-service.sh` still
  cover it, and `scripts/cloud/setup.sh infra` restarts the infrastructure by hand.

What it does (all values are local development defaults, not secrets):

| Component | How | Endpoint |
|---|---|---|
| PostgreSQL 16 | Ubuntu cluster (`pg_ctlcluster`) or a private `initdb` under `.cloud/`; role `healuxa`/`dev`; every database in `infrastructure/postgres/init-databases.sql` | `127.0.0.1:5432` |
| Redis | `redis-server`, no persistence | `127.0.0.1:6379` |
| NATS JetStream | existing binary, else checksum-verified download (`scripts/ci/install-nats.sh`) | `127.0.0.1:4222` |
| MongoDB 8 (rs0) | existing `mongod`, else `scripts/ci/install-mongodb.sh`; optional | `127.0.0.1:27020` |
| Node workspaces | `npm ci` (Node ≥ 22, lockfile) | — |
| Python | one venv `.venv-stack` (Python 3.12, `uv` when present) with `py-common` and every service `[dev]` | — |

`scripts/cloud/setup.sh infra` starts only the infrastructure. `.cloud/` and `.venv-stack/` are git-ignored.

## 2. Checks

Python services — runs the service's CI step from `.github/workflows/ci.yml` verbatim (same env,
migrate → downgrade → upgrade → `alembic check` → pytest → app import), so local and CI cannot drift:

```bash
scripts/cloud/test-service.sh --list
scripts/cloud/test-service.sh provider-service
```

Web, packages and mobile:

```bash
npm run web:typecheck && npm run web:lint && npm run web:test
npm run packages:typecheck && npm run packages:test && npm run packages:check
npm run contracts:validate && npm run contracts:lint
cd apps/mobile && npx --no-install tsc --noEmit -p . && npx --no-install eslint app src && npx --no-install jest
```

Native iOS/Android compilation, the iOS Release launch guard and container image builds run only in
GitHub Actions (`mobile-builds.yml`, `ios-release-launch.yml`, `images.yml`); there is no macOS or Docker in
the cloud sandbox. Push the branch and read the workflow results.

## 3. Running services

`apps/mobile/scripts/local-stack.sh` starts the backend services natively against the infrastructure
above (it needs `PG_BIN` from `.cloud/env.sh` and `VENV=$PWD/.venv-stack`; profile-service needs `mongod`).
Use synthetic data only. Never connect a development environment to production databases or copy
production data into one.

## 4. Known limitations of the cloud sandbox

These depend on the environment's network policy, not on the code:

- `healuxa.ae` / `api.healuxa.ae` may be unreachable from the sandbox. Production verification then has
  to use GitHub Actions or the owner's own check; never assume production state without a dated probe.
- MongoDB is installed from `repo.mongodb.org` with the key from `pgp.mongodb.com`. The `HEALUXA Cloud`
  environment allows both (verified 2026-12-05). In an environment that blocks them, `ready.sh` reports
  `mongodb FAIL ... mongod is not installed`; allowing those two hosts in the environment's network policy is
  an owner action. Until then profile-service, assessment-service and the py-common integration tests run only in CI.
- `expo.dev` may be blocked: EAS commands (builds, submit status) run only in GitHub Actions
  (`healuxa-ios-testflight.yml`, which uses the `EXPO_TOKEN` environment secret).
- No physical device or simulator: mobile changes are verified by type checks, unit tests and the
  Actions simulator builds; device testing stays with the owner's internal testers.

## 5. Mobile release path (cloud)

- **iOS:** `Healuxa iOS TestFlight` workflow (manual dispatch on `main`, operation `release` or
  `validate`) builds with EAS using the existing remote signing credentials, increments the build number
  remotely, uploads to App Store Connect and waits until Apple marks the build ready for the internal
  group. It never submits for App Review. Run it only when a build is requested.
- **Android:** `Mobile builds` produces an AAB on every mobile change. It is debug-signed unless the
  `HEALUXA_UPLOAD_*` secrets are configured. `eas.json` already defines an internal-track submit profile,
  but no workflow builds a signed Android release or uploads it to Google Play internal testing yet.
