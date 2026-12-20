#!/usr/bin/env bash
# Nightly database backup on the preview host (DEV-4 E4-D1-06): `pg_dump -Fc` of the systemcraft database, files
# chmod 600 in a chmod 700 folder, 7-day retention. Run it from the host's cron as the deploy user, for example:
#   15 3 * * * bash /srv/systemcraft/infra/backup.sh >> /srv/systemcraft/backups/backup.log 2>&1
# Restore into the stack's empty database (stop the app first):
#   docker compose --env-file /srv/systemcraft/compose.env -f /srv/systemcraft/infra/docker-compose.yml \
#     -f /srv/systemcraft/infra/docker-compose.preview.yml exec -T db \
#     pg_restore -U postgres -d systemcraft --clean --if-exists < <dump-file>
set -euo pipefail
umask 077

root="${SYSTEMCRAFT_ROOT:-/srv/systemcraft}"
override="${COMPOSE_OVERRIDE:-docker-compose.preview.yml}"
backups="${BACKUP_DIR:-$root/backups}"
keep_days="${BACKUP_KEEP_DAYS:-7}"
compose=(docker compose --env-file "$root/compose.env" -f "$root/infra/docker-compose.yml" -f "$root/infra/$override")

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

# Keep the last 7 days: -mtime +6 matches files at least 7 whole days old.
find "$backups" -maxdepth 1 -type f -name 'systemcraft-*.dump' -mtime +"$((keep_days - 1))" -delete
printf 'backup written: %s\n' "$file"
