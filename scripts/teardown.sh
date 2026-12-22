#!/usr/bin/env bash
# Removes everything ./scripts/setup.sh created, inside this repository only: the embedded PostgreSQL
# and its data, Node and pnpm in .toolchain/, node_modules, build output and Turborepo caches.
# Nothing outside the repository is touched, because setup never installs anything outside it.
#
#   ./scripts/teardown.sh          ask before deleting; keep .env
#   ./scripts/teardown.sh --yes    do not ask
#   ./scripts/teardown.sh --all    also delete .env (its generated secrets are lost)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=lib/ui.sh
. "$ROOT/scripts/lib/ui.sh"

yes=false
all=false
for arg in "$@"; do
  case "$arg" in
    -y | --yes) yes=true ;;
    --all) all=true ;;
    -h | --help)
      sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) ui_fail "Unknown option $arg." "See ./scripts/teardown.sh --help" ;;
  esac
done

ui_banner "Teardown" "Removes the local setup from this repository only."

# Refuse to run anywhere but the root of a SystemCraft clone.
cd "$ROOT"
if [ ! -d .git ] || [ ! -f pnpm-workspace.yaml ] || ! grep -q '"name": "systemcraft"' package.json; then
  ui_fail "Not the root of a SystemCraft clone: $ROOT"
fi

size_of() { du -sh "$1" 2>/dev/null | cut -f 1 | tr -d ' '; }

targets=()
[ -d .toolchain ] && targets+=(".toolchain")
while IFS= read -r dir; do targets+=("$dir"); done < <(
  find . -path ./.git -prune -o -path ./.toolchain -prune -o \
    -type d \( -name node_modules -o -name dist -o -name .turbo \) -prune -print | sed 's|^\./||' | sort -u
)
$all && [ -f .env ] && targets+=(".env")

if [ ${#targets[@]} -eq 0 ]; then
  ui_ok "Nothing to remove; this clone is already clean."
  printf '\n'
  exit 0
fi

printf '\n  %sThis deletes:%s\n' "$C_BOLD" "$C_RESET"
for target in "${targets[@]}"; do
  note=""
  case "$target" in
    .toolchain) note="Node, pnpm, caches and the local database" ;;
    .env) note="your local secrets" ;;
  esac
  printf '    %s%s%s %-34s %s%6s%s  %s%s%s\n' "$C_RED" "$S_FAIL" "$C_RESET" "$target" \
    "$C_DIM" "$(size_of "$target")" "$C_RESET" "$C_YELLOW" "$note" "$C_RESET"
done
if ! $all && [ -f .env ]; then
  printf '    %s%s%s %-34s %s(kept; --all deletes it)%s\n' "$C_GREEN" "$S_OK" "$C_RESET" ".env" "$C_DIM" "$C_RESET"
fi
printf '\n'

if ! $yes; then
  printf '  %s%s%s Continue? %s[y/N]%s ' "$C_YELLOW" "$S_WARN" "$C_RESET" "$C_BOLD" "$C_RESET"
  read -r answer
  if [[ ! "$answer" =~ ^[Yy]$ ]]; then
    ui_info "Cancelled. Nothing was deleted."
    printf '\n'
    exit 1
  fi
fi

ui_step "Stopping the embedded PostgreSQL"
pid_file=.toolchain/pgdata/postmaster.pid
pid=""
[ -f "$pid_file" ] && pid="$(head -n 1 "$pid_file")"
# Only a live process named postgres: a stale file may name a PID that is now another program.
if [ -n "$pid" ] && ps -p "$pid" -o comm= 2>/dev/null | grep -q postgres; then
  kill -INT "$pid"
  for _ in $(seq 1 20); do
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.5
  done
  ui_ok "Stopped (pid $pid)"
else
  ui_ok "Not running"
fi

ui_step "Deleting files"
for target in "${targets[@]}"; do
  case "$target" in
    "" | / | . | .. | /* | *..*) continue ;; # only relative paths inside the repository
  esac
  rm -rf -- "./$target"
  ui_ok "$target"
done

ui_box "Teardown complete in $(ui_elapsed)" \
  "Set up again with   ${C_CYAN}./scripts/setup.sh${C_RESET}"
