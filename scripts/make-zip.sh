#!/usr/bin/env bash
# Packs one commit into a zip for a VM that cannot reach GitHub (SETUP-GUIDE §6.2):
#   scripts/make-zip.sh [ref]     a branch, tag or commit (default HEAD); writes dist/systemcraft-<sha12>.zip
# Only committed files go in (git archive): never .env, .toolchain, node_modules or local data, so commit
# first. SOURCE_VERSION in the zip records the commit; the VM shows it in /api/meta (build.sha).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=lib/ui.sh
. "$ROOT/scripts/lib/ui.sh"

ref="${1:-HEAD}"
command -v git >/dev/null 2>&1 || ui_fail "git is required to make the zip."
sha="$(git -C "$ROOT" rev-parse --verify --quiet "$ref^{commit}")" \
  || ui_fail "Unknown git ref $ref." "Use a branch, a tag or a commit"
if [ "$ref" = HEAD ] && [ -n "$(git -C "$ROOT" status --porcelain --untracked-files=no)" ]; then
  ui_warn "Uncommitted changes are not in the zip; commit them first to ship them"
fi

mkdir -p "$ROOT/dist"
out="$ROOT/dist/systemcraft-${sha:0:12}.zip"
rm -f "$out"
git -C "$ROOT" archive --format=zip -o "$out" --add-virtual-file="SOURCE_VERSION:commit=$sha
" "$sha"
ui_box "Zip ready" "$out ($(du -h "$out" | cut -f1 | tr -d ' '), commit ${sha:0:12})" \
  "On the VM: copy it to ~/, then systemcraft deploy (first time: SETUP-GUIDE §6.2)"
