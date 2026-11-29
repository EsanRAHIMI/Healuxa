#!/usr/bin/env bash
# Native (no Docker) backend stack for running the app against real services on a Mac or in a
# simulator: identity, provider, appointment, concierge, notification, profile (records),
# transformation (journey) and ai-orchestrator with the deterministic fake model (LLM_PROVIDER=fake).
#
#   VENV=<python venv with the service deps> apps/mobile/scripts/local-stack.sh   start
#   apps/mobile/scripts/local-stack.sh stop
#
# Needs PostgreSQL on 5432 (healuxa/dev), Redis on 6379 and mongod on PATH (scripts/dev/start-infra.sh).
# Ports 87xx so it never collides with the 82xx E2E stack. Services listen on IPv6 (::), which is
# what "localhost" resolves to inside the iOS Simulator. Values below are local-only, not secrets.
# Build the app against it with:
#   APP_ENV=e2e IDENTITY_BASE_URL=http://localhost:8701 PROVIDER_BASE_URL=http://localhost:8705 \
#   APPOINTMENT_BASE_URL=http://localhost:8707 CONCIERGE_BASE_URL=http://localhost:8721 \
#   NOTIFICATION_BASE_URL=http://localhost:8722 PROFILE_BASE_URL=http://localhost:8702 \
#   JOURNEY_BASE_URL=http://localhost:8700 AI_BASE_URL=http://localhost:8717 npx expo prebuild …
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
VENV="${VENV:-$ROOT/.venv-stack}"
STATE="${STATE_DIR:-$ROOT/apps/mobile/e2e/.stack}"
PG="${PG_BIN:-/opt/homebrew/opt/postgresql@16/bin}"
MONGO_PORT="${MONGO_PORT:-27031}"
mkdir -p "$STATE"

if [ "${1:-start}" = "stop" ]; then
  for f in "$STATE"/*.pid; do [ -f "$f" ] && kill "$(cat "$f")" 2>/dev/null || true; rm -f "$f"; done
  mongod --dbpath "$STATE/mongo" --shutdown >/dev/null 2>&1 || true
  echo "stopped"; exit 0
fi

export LC_ALL=en_US.UTF-8 PGPASSWORD=dev
export TENANT_DEFAULT=healuxa-dubai PUBLIC_TENANT=healuxa-dubai NATS_ENABLED=false
export SERVICE_AUTH_CLIENT_ID=healuxa-internal SERVICE_AUTH_CLIENT_SECRET=mobile-stack-service-secret
export IDENTITY_INTROSPECT_URL=http://[::1]:8701/v1/auth/introspect
export IDENTITY_SERVICE_TOKEN_URL=http://[::1]:8701/v1/auth/service-token
export PROVIDER_SERVICE_URL=http://[::1]:8705
export REDIS_URL=redis://127.0.0.1:6379/5 PASSWORD_PEPPER=mobile-stack-pepper MFA_ENCRYPTION_KEY=mobile-stack-mfa-key-32-bytes-long-ok

# MongoDB single-node replica set for profile-service.
if ! nc -z 127.0.0.1 "$MONGO_PORT" 2>/dev/null; then
  mkdir -p "$STATE/mongo"
  mongod --dbpath "$STATE/mongo" --port "$MONGO_PORT" --bind_ip 127.0.0.1 --replSet rs0 --fork --logpath "$STATE/mongod.log" >/dev/null
  sleep 2
  "$VENV/bin/python" -c "
import pymongo
c = pymongo.MongoClient('mongodb://127.0.0.1:$MONGO_PORT/?directConnection=true')
try: c.admin.command('replSetGetStatus')
except Exception: c.admin.command('replSetInitiate', {'_id': 'rs0', 'members': [{'_id': 0, 'host': '127.0.0.1:$MONGO_PORT'}]})
"
fi

start() { # dir module port [db]
  local dir=$1 module=$2 port=$3 db=${4:-}
  (
    cd "$ROOT/services/$dir"
    export PYTHONPATH="$ROOT/services/$dir/src:$ROOT/packages/py-common/src"
    if [ -n "$db" ]; then
      "$PG/createdb" -h 127.0.0.1 -U healuxa "$db" 2>/dev/null || true
      export DATABASE_URL="postgresql+asyncpg://healuxa:dev@127.0.0.1:5432/$db"
      [ -f alembic.ini ] && "$VENV/bin/alembic" upgrade head >"$STATE/$dir.migrate.log" 2>&1
    fi
    nohup "$VENV/bin/uvicorn" "$module:app" --host :: --port "$port" >"$STATE/$dir.log" 2>&1 &
    echo $! >"$STATE/$dir.pid"
  )
}

start identity-service identity_service.main 8701 identity_mlaunch
start provider-service provider_service.main 8705 provider_mlaunch
start appointment-service appointment_service.main 8707 appointment_mlaunch
start concierge-service concierge_service.main 8721 concierge_mlaunch
start notification-service notification_service.main 8722 notification_mlaunch
MONGODB_URI="mongodb://127.0.0.1:$MONGO_PORT/?replicaSet=rs0&directConnection=true" MONGODB_DATABASE=profile_mlaunch \
  RECORDS_ENCRYPTION_KEY="$(printf 'mobile-stack-records-key-32bytes' | base64)" \
  start profile-service profile_service.main 8702
start transformation-engine transformation_engine.main 8700 transformation_mlaunch
LLM_PROVIDER=fake PROVIDER_API_URL=http://[::1]:8705/v1 APPOINTMENT_API_URL=http://[::1]:8707/v1 \
  TRANSFORMATION_API_URL=http://[::1]:8700/v1 CONCIERGE_API_URL=http://[::1]:8721/v1 \
  start ai-orchestrator ai_orchestrator.main 8717 ai_mlaunch

for port in 8701 8705 8707 8721 8722 8702 8700 8717; do
  for _ in $(seq 1 60); do curl -fsS "http://[::1]:$port/health" >/dev/null 2>&1 && break; sleep 0.5; done
  curl -fsS "http://[::1]:$port/health" >/dev/null || { echo "backend on :$port is not healthy (logs in $STATE)" >&2; exit 1; }
done
echo "mobile stack up: identity 8701 provider 8705 appointment 8707 concierge 8721 notification 8722 profile 8702 journey 8700 ai 8717"
