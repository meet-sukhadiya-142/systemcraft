#!/bin/sh
# PLT-04 · Runs once, on an empty data volume, from the postgres:16 image's /docker-entrypoint-initdb.d.
# Creates the least-privilege role the app and the migrator use (Platform §2.6): it owns its database,
# so it can create schemas and tables, but it is not a superuser, cannot create databases or roles, and cannot
# bypass row-level security: migration 0002 FORCEs the tenant policies onto the tables it owns (IAM-06).
set -eu
: "${SYSTEMCRAFT_DB_PASSWORD:?SYSTEMCRAFT_DB_PASSWORD is required}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v password="$SYSTEMCRAFT_DB_PASSWORD" <<'SQL'
CREATE ROLE systemcraft LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'password';
CREATE DATABASE systemcraft OWNER systemcraft;
REVOKE ALL ON DATABASE systemcraft FROM PUBLIC;
SQL
