#!/bin/sh
# Creates each service's role and database when missing. Idempotent: existing roles, passwords and
# databases are left untouched, so it is safe on every deploy.
#  - First boot: runs from /docker-entrypoint-initdb.d against the local socket.
#  - Existing volume: the `postgres-bootstrap` one-shot job runs it over the network (PGHOST set),
#    so databases added after the first deployment (e.g. `ai`) are created without manual SQL.
set -eu
for database in identity transformation provider appointment concierge notification payment subscription ai; do
  variable="$(printf '%s' "$database" | tr '[:lower:]' '[:upper:]')_DB_PASSWORD"
  password="$(printenv "$variable")"
  psql --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" --set=ON_ERROR_STOP=1 --quiet \
    --set=role="hx_$database" --set=database="$database" --set=password="$password" <<'SQL'
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'role', :'password')
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'role') \gexec
SELECT format('CREATE DATABASE %I OWNER %I', :'database', :'role')
 WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'database') \gexec
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', :'database') \gexec
SQL
done
echo "databases ensured"
