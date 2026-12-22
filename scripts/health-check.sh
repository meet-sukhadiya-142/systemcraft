#!/usr/bin/env bash
# Checks a running SystemCraft server from the outside: liveness, readiness of every service behind it
# (database, migrations, bundles, and the job runner and ledger once modules 08 and 07 register them),
# and the build it runs. Works against pnpm dev, a Docker container, the preview or the Crest VM.
# Exits 0 when everything is ready, 1 otherwise. Needs curl only.
#
#   ./scripts/health-check.sh                         http://localhost:3000
#   ./scripts/health-check.sh http://127.0.0.1:8080   any base URL (the VM: vm.sh status runs this)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UI_TOTAL=3
# shellcheck source=lib/ui.sh
. "$ROOT/scripts/lib/ui.sh"

base="http://localhost:3000"
for arg in "$@"; do
  case "$arg" in
    -h | --help)
      sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    http://* | https://*) base="${arg%/}" ;;
    *) ui_fail "Unknown argument $arg." "See ./scripts/health-check.sh --help" ;;
  esac
done
command -v curl >/dev/null 2>&1 || ui_fail "curl is required."

# fetch <path>: sets $code and $body; never fails the script.
fetch() {
  local out
  out="$(curl -sS --max-time 5 -w $'\n%{http_code}' "$base$1" 2>&1)" || {
    code=000
    body="${out%%$'\n'*}"
    return 0
  }
  code="${out##*$'\n'}"
  body="${out%$'\n'*}"
}
# field <name>: the first "name":"value" string in $body.
field() { printf '%s' "$body" | sed -n "s/.*\"$1\":\"\\([^\"]*\\)\".*/\\1/p"; }
row() { printf '  %s%-14s%s %s\n' "$C_BOLD" "$1" "$C_RESET" "$2"; }

ui_banner "Health check" "$base"
failed=0
hints=()

ui_step "Server"
fetch /healthz
if [ "$code" = 200 ]; then
  ui_ok "Alive ${C_DIM}(GET /healthz 200)${C_RESET}"
else
  ui_error "Not answering ${C_DIM}(GET /healthz: ${code/000/no response})${C_RESET}"
  [ "$code" = 000 ] && ui_hint "$body"
  ui_fail "The server is down or not at $base" \
    "Local: ./scripts/dev.sh · VM: scripts/vm.sh <preview|t1> status, then logs app"
fi

ui_step "Services"
fetch /readyz
status="$(field status)"
checks="$(printf '%s' "$body" | sed -n 's/.*"checks":{\([^}]*\)}.*/\1/p' | tr -d '"')"
if [ -z "$checks" ]; then
  ui_error "Unexpected /readyz response (HTTP $code)"
  failed=1
else
  IFS=',' read -r -a pairs <<<"$checks"
  for pair in "${pairs[@]}"; do
    name="${pair%%:*}" value="${pair#*:}"
    if [ "$value" = ok ]; then ui_ok "$(printf '%-14s' "$name") ${C_GREEN}ok${C_RESET}"; else
      ui_error "$(printf '%-14s' "$name") $value"
      failed=1
      case "$name:$value" in
        db:*) hints+=("Database: local ./scripts/dev.sh starts it · VM scripts/vm.sh <env> logs db") ;;
        migrations:pending) hints+=("Migrations: local pnpm db:migrate · VM scripts/vm.sh <env> update") ;;
        migrations:drifted) hints+=("Migrations drifted: an applied migration file changed; see SETUP-GUIDE §9") ;;
      esac
    fi
  done
fi
case "$status" in
  ready) ui_ok "Ready for traffic ${C_DIM}(GET /readyz $code)${C_RESET}" ;;
  'shutting down') ui_warn "Shutting down (GET /readyz $code)" && failed=1 ;;
  *) ui_error "Not ready (GET /readyz $code)" && failed=1 ;;
esac

ui_step "Build"
fetch /api/meta
if [ "$code" = 200 ]; then
  row "Environment" "$(field appEnv)"
  row "AI" "$(field aiMode)"
  row "Build" "$(field sha) ${C_DIM}$(field builtAt)${C_RESET}"
  row "Engine" "$(field engine)"
else
  ui_error "GET /api/meta answered $code"
  failed=1
fi

if [ "$failed" = 0 ]; then
  ui_box "All checks passed" "$base is up and ready ${C_DIM}($(ui_elapsed))${C_RESET}"
else
  ui_fail "Some checks failed" ${hints[@]+"${hints[@]}"} "Server logs: the pnpm dev terminal, or scripts/vm.sh <env> logs app"
fi
