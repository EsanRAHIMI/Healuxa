#!/usr/bin/env bash
# Readiness gate for the cloud development infrastructure. Checks each service at the protocol level
# (not just an open port) and exits non-zero if any of them is not usable.
#
#   scripts/cloud/ready.sh            # PostgreSQL, Redis, NATS JetStream, MongoDB (rs0 primary)
#   SKIP_MONGODB=1 scripts/cloud/ready.sh   # when the environment cannot install MongoDB
#
# Reads .cloud/env.sh written by scripts/cloud/setup.sh. Local development values only.
set -uo pipefail
# Every probe runs under `timeout`: a stopped server must fail fast, never hang the session.

root="$(cd "$(dirname "$0")/../.." && pwd)"
[ -f "$root/.cloud/env.sh" ] && source "$root/.cloud/env.sh"
py="$root/.venv-stack/bin/python"; [ -x "$py" ] || py=python3
failed=()
ok() { printf '[cloud-ready] ok    %-10s %s\n' "$1" "$2" >&2; }
bad() { printf '[cloud-ready] FAIL  %-10s %s\n' "$1" "$2" >&2; failed+=("$1"); }

# PostgreSQL: authenticate as the dev role and confirm every service database exists.
psql_bin="${PSQL:-psql}"
expected="$(grep -oE 'CREATE DATABASE [a-z_]+' "$root/infrastructure/postgres/init-databases.sql" | awk '{print $3}')"
if present="$(PGPASSWORD=dev timeout 10 "$psql_bin" -h 127.0.0.1 -U healuxa -d postgres -tAc 'select datname from pg_database' 2>/dev/null)"; then
  missing="$(comm -23 <(echo "$expected" | sort) <(echo "$present" | sort) | tr '\n' ' ')"
  if [ -z "$missing" ]; then ok postgres "127.0.0.1:5432 ($(echo "$expected" | wc -l) databases)"; else bad postgres "missing databases: $missing"; fi
else
  bad postgres "cannot log in as healuxa@127.0.0.1:5432"
fi

# Redis: PING must answer PONG.
if [ "$(timeout 5 redis-cli -h 127.0.0.1 -p 6379 ping 2>/dev/null)" = PONG ]; then ok redis "127.0.0.1:6379"; else bad redis "no PONG from 127.0.0.1:6379"; fi

# NATS: JetStream account info through nats-py when the venv exists, else the INFO line must report jetstream.
if "$py" -c 'import nats' >/dev/null 2>&1; then
  if timeout 10 "$py" - <<'PY' >/dev/null 2>&1
import asyncio, nats
async def main():
    nc = await nats.connect("nats://127.0.0.1:4222", connect_timeout=2, max_reconnect_attempts=0)
    await nc.jetstream().account_info()
    await nc.close()
asyncio.run(main())
PY
  then ok nats "127.0.0.1:4222 (JetStream)"; else bad nats "JetStream not available on 127.0.0.1:4222"; fi
elif timeout 3 bash -c 'exec 3<>/dev/tcp/127.0.0.1/4222; head -n 1 <&3' 2>/dev/null | grep -q '"jetstream":true'; then
  ok nats "127.0.0.1:4222 (JetStream)"
else
  bad nats "JetStream not available on 127.0.0.1:4222"
fi

# MongoDB: replica set rs0 must have elected a primary (what services and tests connect to).
if [ "${SKIP_MONGODB:-0}" = 1 ]; then
  printf '[cloud-ready] skip  %-10s SKIP_MONGODB=1\n' mongodb >&2
elif ! command -v mongod >/dev/null 2>&1; then
  bad mongodb "mongod is not installed (see docs/CLOUD_DEVELOPMENT.md: network policy must allow repo.mongodb.org and pgp.mongodb.com)"
elif timeout 10 "$py" -c "
import pymongo
c = pymongo.MongoClient('mongodb://127.0.0.1:27020/?replicaSet=rs0', serverSelectionTimeoutMS=3000)
assert c.admin.command('hello').get('isWritablePrimary')
" >/dev/null 2>&1; then
  ok mongodb "127.0.0.1:27020 (rs0 primary)"
else
  bad mongodb "no rs0 primary on 127.0.0.1:27020"
fi

if [ ${#failed[@]} -gt 0 ]; then
  printf '[cloud-ready] NOT READY: %s. Run scripts/cloud/setup.sh infra and see .cloud/*.log\n' "${failed[*]}" >&2
  exit 1
fi
printf '[cloud-ready] all services ready\n' >&2
