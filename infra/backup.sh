#!/usr/bin/env bash
# PLT-12 · Database backup for one VM project (Platform §2.6 and §2.7):
#   bash infra/backup.sh <preview|t1>
# Run by `scripts/vm.sh <env> backup`, before every `vm.sh update`/`promote`, and nightly from cron:
#   15 2 * * * /srv/systemcraft/src/scripts/vm.sh t1 backup >>/srv/systemcraft/t1/backups/backup.log 2>&1
# Writes a custom-format pg_dump (mode 600), checks that pg_restore can read it, and removes dumps older
# than BACKUP_RETENTION_DAYS. Restore steps: the VM runbook in docs/SETUP-GUIDE.md.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=../scripts/lib/ui.sh
. "$ROOT/scripts/lib/ui.sh"

env_name="${1:-}"
case "$env_name" in
  preview) project=systemcraft-preview ;;
  t1) project=systemcraft ;;
  *) ui_fail "Usage: bash infra/backup.sh <preview|t1>" ;;
esac
SYSTEMCRAFT_ROOT="${SYSTEMCRAFT_ROOT:-/srv/systemcraft}"
BACKUP_DIR="${BACKUP_DIR:-$SYSTEMCRAFT_ROOT/$env_name/backups}"
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-7}"
case "$BACKUP_RETENTION_DAYS" in
  [1-9] | [12][0-9] | 30) ;;
  *) ui_fail "BACKUP_RETENTION_DAYS must be 1 to 30 (got $BACKUP_RETENTION_DAYS)" ;;
esac

ui_banner "Database backup" "$env_name (Compose project $project)"

container="$(docker ps -q --filter "label=com.docker.compose.project=$project" \
  --filter "label=com.docker.compose.service=db")"
[ -n "$container" ] || ui_fail "The $env_name database is not running" "scripts/vm.sh $env_name status"

umask 077
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
file="$BACKUP_DIR/systemcraft-$(date -u +%Y%m%dT%H%M%SZ).dump"
partial="$file.partial"
trap 'rm -f "$partial"' EXIT

docker exec "$container" pg_dump -U postgres -d systemcraft -Fc >"$partial" \
  || ui_fail "pg_dump failed" "scripts/vm.sh $env_name logs db"
docker exec -i "$container" pg_restore --list >/dev/null <"$partial" \
  || ui_fail "The dump cannot be read back by pg_restore; it was not kept"
mv "$partial" "$file"
chmod 600 "$file"
ui_ok "Wrote $file ${C_DIM}($(du -h "$file" | cut -f1))${C_RESET}"

removed="$(find "$BACKUP_DIR" -maxdepth 1 -name 'systemcraft-*.dump' -type f -mtime "+$BACKUP_RETENTION_DAYS" -print -delete | wc -l | tr -d ' ')"
ui_ok "Kept $BACKUP_RETENTION_DAYS days ${C_DIM}($removed older dump(s) removed)${C_RESET}"
