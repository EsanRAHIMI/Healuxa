#!/usr/bin/env bash
# Bootstrap a disposable Linux cloud workspace (Claude Code on the web, Codespaces-like VMs, CI-like
# runners) for HEALUXA development: native infrastructure, Node workspaces and one shared Python venv.
# No Docker, no production data, no secrets: every value written here is a local development default.
#
#   scripts/cloud/setup.sh            # infra + npm ci + Python venv (idempotent; safe to re-run)
#   scripts/cloud/setup.sh infra      # only PostgreSQL / Redis / NATS / MongoDB
#   source .cloud/env.sh              # export the URLs and tool paths printed at the end
#
# Dependencies are reinstalled only when package-lock.json / pyproject.toml files (or the Node / Python
# version) change since the last successful install; FORCE_INSTALL=1 reinstalls anyway. Both modes end
# with scripts/cloud/ready.sh and exit non-zero if a service is not ready. The SessionStart hook in
# .claude/settings.json runs this through scripts/cloud/session-start.sh in every new or resumed session.
#
# See docs/CLOUD_DEVELOPMENT.md for what each step needs and the known limitations.
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
state="$root/.cloud"
mode="${1:-all}"
mkdir -p "$state"
# One bootstrap at a time (environment setup script and SessionStart hook can overlap on a fresh VM).
if command -v flock >/dev/null 2>&1 && [ -z "${HEALUXA_SETUP_LOCKED:-}" ]; then
  export HEALUXA_SETUP_LOCKED=1
  exec flock "$state/setup.lock" bash "$0" "$@"
fi
log() { printf '[cloud-setup] %s\n' "$*" >&2; }
listening() { nc -z 127.0.0.1 "$1" >/dev/null 2>&1; }
as_root() { if [ "$(id -u)" = 0 ]; then "$@"; else sudo "$@"; fi; }

# ---------------------------------------------------------------- PostgreSQL 16 (role healuxa/dev)
pg_bin="${PG_BIN:-}"
if [ -z "$pg_bin" ]; then
  for candidate in /usr/lib/postgresql/16/bin /opt/homebrew/opt/postgresql@16/bin; do
    [ -x "$candidate/pg_ctl" ] && pg_bin="$candidate" && break
  done
fi
if [ -z "$pg_bin" ]; then
  log "PostgreSQL 16 not found; installing postgresql-16 with apt"
  as_root apt-get update -qq && as_root apt-get install -y -qq postgresql-16 >/dev/null
  pg_bin=/usr/lib/postgresql/16/bin
fi
if ! listening 5432; then
  if command -v pg_ctlcluster >/dev/null 2>&1 && [ -d /etc/postgresql/16/main ]; then
    as_root pg_ctlcluster 16 main start
  else
    pg_data="$state/postgres"
    if [ ! -d "$pg_data" ]; then
      pwfile="$(mktemp)"; echo dev > "$pwfile"
      "$pg_bin/initdb" -D "$pg_data" -U healuxa --pwfile="$pwfile" -A scram-sha-256 >/dev/null
      rm -f "$pwfile"
    fi
    "$pg_bin/pg_ctl" -D "$pg_data" -l "$state/postgres.log" -o "-p 5432 -k $state -c listen_addresses=127.0.0.1" -w start >/dev/null
  fi
  for _ in $(seq 1 40); do listening 5432 && break; sleep 0.25; done
fi
export PGPASSWORD=dev
if ! "$pg_bin/psql" -h 127.0.0.1 -U healuxa -d postgres -tAc 'select 1' >/dev/null 2>&1; then
  # Ubuntu's packaged cluster: create the dev role through the postgres superuser.
  as_root su postgres -c "psql -q -c \"CREATE ROLE healuxa LOGIN SUPERUSER PASSWORD 'dev'\"" >/dev/null
fi
for db in $(grep -oE 'CREATE DATABASE [a-z_]+' "$root/infrastructure/postgres/init-databases.sql" | awk '{print $3}') outbox_test ai_e2e_test; do
  "$pg_bin/psql" -h 127.0.0.1 -U healuxa -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$db'" | grep -q 1 \
    || "$pg_bin/createdb" -h 127.0.0.1 -U healuxa "$db"
done
log "postgres ready (healuxa/dev @ 127.0.0.1:5432)"

# ---------------------------------------------------------------- Redis (ephemeral)
if ! listening 6379; then
  command -v redis-server >/dev/null 2>&1 || { as_root apt-get update -qq && as_root apt-get install -y -qq redis-server >/dev/null; }
  redis-server --port 6379 --bind 127.0.0.1 --dir "$state" --daemonize yes --save "" --appendonly no \
    --logfile "$state/redis.log" --pidfile "$state/redis.pid" >/dev/null
fi
log "redis ready (127.0.0.1:6379)"

# ---------------------------------------------------------------- NATS JetStream
if ! listening 4222; then
  if command -v nats-server >/dev/null 2>&1; then
    mkdir -p "$state/nats"
    nohup nats-server -a 127.0.0.1 -p 4222 -js -sd "$state/nats" -P "$state/nats.pid" > "$state/nats.log" 2>&1 &
    for _ in $(seq 1 40); do listening 4222 && break; sleep 0.25; done
  else
    # Checksum-verified download from GitHub releases (same script as CI).
    NATS_DATA_DIR="$state/nats" "$root/scripts/ci/install-nats.sh" >/dev/null
  fi
fi
log "nats ready (127.0.0.1:4222)"

# ---------------------------------------------------------------- MongoDB (optional)
start_mongodb() {
  local PATH="$root/.venv-stack/bin:$PATH"
  if ! python3 -c 'import pymongo' >/dev/null 2>&1; then
    log "WARNING: MongoDB requires pymongo. Run the full setup to install it."
    return
  fi
  if ! command -v mongod >/dev/null 2>&1; then
    if [ "${INSTALL_MONGODB:-1}" != 1 ]; then
      log "MongoDB installation disabled."
      return
    fi
    if ! "$root/scripts/ci/install-mongodb.sh" >/dev/null; then
      log "WARNING: MongoDB installation failed. See docs/CLOUD_DEVELOPMENT.md."
      return
    fi
  fi
  if MONGO_DATA_DIR="$state/mongodb" "$root/scripts/dev/start-mongodb.sh" >/dev/null; then
    log "mongodb ready (127.0.0.1:27020, rs0)"
  else
    log "WARNING: MongoDB replica set did not start. See docs/CLOUD_DEVELOPMENT.md."
  fi
}

cat > "$state/env.sh" <<EOF
# Generated by scripts/cloud/setup.sh — local development values only.
export PG_BIN="$pg_bin"
export PSQL="$pg_bin/psql"
export PGPASSWORD=dev
export REDIS_URL=redis://127.0.0.1:6379/0
export NATS_URL=nats://127.0.0.1:4222
export MONGODB_URI="mongodb://127.0.0.1:27020/?replicaSet=rs0"
export VENV="$root/.venv-stack"
export PATH="$root/.venv-stack/bin:\$PATH"
EOF

ready() {
  local skip=0
  [ "${INSTALL_MONGODB:-1}" = 1 ] || command -v mongod >/dev/null 2>&1 || skip=1
  SKIP_MONGODB="${SKIP_MONGODB:-$skip}" "$root/scripts/cloud/ready.sh"
}

# Skip a dependency install when its inputs are unchanged since the last successful one.
stamp_of() { cat "$@" 2>/dev/null | sha256sum | cut -d' ' -f1; }
up_to_date() { [ "${FORCE_INSTALL:-0}" != 1 ] && [ -f "$state/$1.stamp" ] && [ "$(cat "$state/$1.stamp")" = "$2" ]; }

if [ "$mode" = infra ]; then
  start_mongodb
  log "infra only"
  ready
  exit $?
fi

# ---------------------------------------------------------------- Node workspaces
node_major="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
[ "$node_major" -ge 22 ] || { log "Node >= 22 is required (found $(node -v 2>/dev/null || echo none))"; exit 1; }
npm_stamp="$( (node -v; stamp_of "$root/package-lock.json") | sha256sum | cut -d' ' -f1)"
if [ -d "$root/node_modules" ] && up_to_date npm "$npm_stamp"; then
  log "npm workspaces unchanged; skipping npm ci"
else
  (cd "$root" && npm ci --no-audit --no-fund >/dev/null)
  echo "$npm_stamp" > "$state/npm.stamp"
  log "npm workspaces installed (node $(node -v))"
fi

# ---------------------------------------------------------------- Python (one venv for every service)
venv="$root/.venv-stack"
if command -v uv >/dev/null 2>&1; then
  [ -x "$venv/bin/python" ] || uv venv -q -p 3.12 "$venv"
  pip_install() { uv pip install -q --python "$venv/bin/python" "$@"; }
else
  [ -x "$venv/bin/python" ] || python3 -m venv "$venv"
  pip_install() { "$venv/bin/pip" install -q "$@"; }
fi
args=(-e "$root/packages/py-common[dev]")
for svc in "$root"/services/*/; do args+=(-e "${svc%/}[dev]"); done
py_stamp="$( ("$venv/bin/python" --version; stamp_of "$root/packages/py-common/pyproject.toml" "$root"/services/*/pyproject.toml) | sha256sum | cut -d' ' -f1)"
if up_to_date python "$py_stamp"; then
  log "python dependencies unchanged; skipping install"
else
  pip_install "${args[@]}"
  echo "$py_stamp" > "$state/python.stamp"
fi
log "python venv ready: $venv ($("$venv/bin/python" --version))"

start_mongodb
ready || exit 1
log "done. Run: source .cloud/env.sh"
