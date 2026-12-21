#!/usr/bin/env bash
# Nightly database backup on the preview host and the Crest VM (PLT-06, PLT-12): `pg_dump -Fc` of the systemcraft
# database through the db container, files mode 600 in a mode-700 folder, kept BACKUP_RETENTION_DAYS days.
#
#   BACKUP_DIR             where dumps go (default /srv/systemcraft/backups; an existing host folder, mode 700)
#   BACKUP_RETENTION_DAYS  1–30 (default 7); older dumps are deleted
#   COMPOSE_OVERLAY        docker-compose.t1.yml on the Crest VM, docker-compose.preview.yml on the preview (default)
#   SYSTEMCRAFT_ROOT       the host folder holding compose.env and infra/ (default /srv/systemcraft)
#
# Cron, as the deploy user (for example 03:15 every night):
#   15 3 * * * COMPOSE_OVERLAY=docker-compose.t1.yml bash /srv/systemcraft/infra/backup.sh >> /srv/systemcraft/backups/backup.log 2>&1
# Restore into the stack's database (stop app and caddy first; the runbook is module 01 §2.7 step 9):
#   $DC exec -T db pg_restore -U postgres -d systemcraft --clean --if-exists < <dump file>
set -euo pipefail
umask 077

root="${SYSTEMCRAFT_ROOT:-/srv/systemcraft}"
overlay="${COMPOSE_OVERLAY:-docker-compose.preview.yml}"
backups="${BACKUP_DIR:-$root/backups}"
keep_days="${BACKUP_RETENTION_DAYS:-7}"

if ! [[ "$keep_days" =~ ^[0-9]+$ ]] || ((keep_days < 1 || keep_days > 30)); then
  echo "backup.sh: BACKUP_RETENTION_DAYS must be an integer from 1 to 30" >&2
  exit 1
fi
compose=(docker compose --env-file "$root/compose.env" -f "$root/infra/docker-compose.yml" -f "$root/infra/$overlay")

mkdir -p "$backups"
chmod 700 "$backups"
file="$backups/systemcraft-$(date -u +%Y%m%dT%H%M%SZ).dump"
partial="$file.partial"
trap 'rm -f "$partial"' EXIT

"${compose[@]}" exec -T db pg_dump -U postgres -d systemcraft -Fc > "$partial"
# A dump that pg_restore cannot list is not a backup.
"${compose[@]}" exec -T db pg_restore --list < "$partial" > /dev/null
chmod 600 "$partial"
mv "$partial" "$file"

# -mtime +N matches files at least N+1 whole days old, so this keeps the last BACKUP_RETENTION_DAYS days.
find "$backups" -maxdepth 1 -type f -name 'systemcraft-*.dump' -mtime +"$((keep_days - 1))" -delete
printf 'backup written: %s\n' "$file"
