#!/usr/bin/env bash
# Creates the least-privilege application role and its database (REPO-AND-STANDARDS §10, PLT-04).
# The postgres image runs this once, on an empty data volume. CI runs it through `docker exec`.
# The password arrives as a psql variable, so it is quoted by psql and never interpolated into SQL text.
set -euo pipefail

: "${SYSTEMCRAFT_DB_PASSWORD:?SYSTEMCRAFT_DB_PASSWORD must be set (compose env file or CI secret)}"
admin_user="${POSTGRES_USER:-postgres}"
admin_db="${POSTGRES_DB:-$admin_user}"

psql -v ON_ERROR_STOP=1 -v app_password="$SYSTEMCRAFT_DB_PASSWORD" \
  --username "$admin_user" --dbname "$admin_db" <<'EOSQL'
CREATE ROLE systemcraft LOGIN PASSWORD :'app_password' NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE DATABASE systemcraft OWNER systemcraft;
EOSQL
