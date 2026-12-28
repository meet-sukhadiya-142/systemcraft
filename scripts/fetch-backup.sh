#!/usr/bin/env bash
# Runs on a laptop: takes a fresh backup on the VM and copies it here, so the data survives losing the VM
# (SETUP-GUIDE §6.7).
#
#   scripts/fetch-backup.sh <user@host> [folder]     folder defaults to ~/SystemCraft-backups
#
# SSH settings (key, port) come from ~/.ssh/config. The copy is compared with the original by SHA-256; copies
# older than FETCH_KEEP_DAYS (30) are removed, but the newest is always kept. A dump holds every account and
# project: keep the folder private.
set -euo pipefail

# shellcheck source=lib/ui.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/ui.sh"

host="${1:-}"
dir="${2:-$HOME/SystemCraft-backups}"
keep="${FETCH_KEEP_DAYS:-30}"
case "$host" in '' | -*) ui_fail "Usage: scripts/fetch-backup.sh <user@host> [folder]" ;; esac
case "$keep" in '' | *[!0-9]*) ui_fail "FETCH_KEEP_DAYS must be a number of days (got $keep)" ;; esac

sha() { if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }
# BatchMode: a scheduled run fails instead of waiting for a password.
remote() { ssh -o BatchMode=yes -o ConnectTimeout=20 "$host" "$1"; }

umask 077
mkdir -p "$dir"
remote 'systemcraft backup' >/dev/null || ui_fail "The backup on $host failed." "ssh $host systemcraft status"
line="$(remote 'f="$(ls -1t /srv/systemcraft/native/backups/systemcraft-*.dump | head -n 1)" && sha256sum "$f"')" \
  || ui_fail "Could not find the new backup on $host."
want="${line%% *}"
path="${line#*  }"
name="${path##*/}"
# The name comes from the VM: accept only the form `systemcraft backup` writes.
printf '%s' "$name" | grep -Eq '^systemcraft-[0-9]{8}T[0-9]{6}Z\.dump$' || ui_fail "Unexpected backup name from $host."

partial="$dir/$name.partial"
trap 'rm -f "$partial"' EXIT
remote "cat '/srv/systemcraft/native/backups/$name'" >"$partial" || ui_fail "The copy from $host failed."
[ "$(sha "$partial")" = "$want" ] || ui_fail "The copy differs from the original; it was not kept."
mv "$partial" "$dir/$name"
ui_ok "Copied $dir/$name ($(du -h "$dir/$name" | cut -f1 | tr -d ' '), SHA-256 verified)"
find "$dir" -maxdepth 1 -name 'systemcraft-*.dump' ! -name "$name" -type f -mtime "+$keep" -delete
