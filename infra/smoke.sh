#!/usr/bin/env bash
# PLT-06 · Image smoke test (REPO §8 stage 16), run by CI and by `scripts/vm.sh` before any deploy:
#   bash infra/smoke.sh <image>
# Uses throwaway containers, a throwaway network and generated values only; removes them on exit.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=../scripts/lib/ui.sh
. "$ROOT/scripts/lib/ui.sh"

IMAGE="${1:-}"
[ -n "$IMAGE" ] || ui_fail "Usage: bash infra/smoke.sh <image>"
POSTGRES_IMAGE="$(sed -n 's/^ *image: \(postgres:16@sha256:[0-9a-f]*\)$/\1/p' "$ROOT/infra/docker-compose.yml")"
[ -n "$POSTGRES_IMAGE" ] || ui_fail "Cannot read the pinned postgres image from infra/docker-compose.yml"

name="sc-smoke-$$"
work="$(mktemp -d "${TMPDIR:-/tmp}/sc-smoke.XXXXXX")"
cleanup() {
  docker rm -f "$name-app" "$name-db" >/dev/null 2>&1 || true
  docker network rm "$name" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

random_hex() { head -c "$1" /dev/urandom | od -An -tx1 | tr -d ' \n'; }
check() { # check "label" command...
  local label="$1"
  shift
  if "$@" >"$work/out" 2>&1; then ui_ok "$label"; else
    ui_error "$label"
    sed 's/^/      /' "$work/out" >&2
    exit 1
  fi
}
run_image() { docker run --rm --network "$name" --env-file "$work/app.env" "$IMAGE" "$@"; }

ui_banner "Image smoke test" "$IMAGE"

ui_step "Packaging"
id="$(docker image inspect --format '{{.Id}}' "$IMAGE")" || ui_fail "Image $IMAGE not found"
ui_spin "docker save" docker save -o "$work/image.tar" "$IMAGE"
ui_spin "docker load" docker load -i "$work/image.tar"
loaded="$(docker image inspect --format '{{.Id}}' "$IMAGE")"
[ "$loaded" = "$id" ] || ui_fail "The image ID changed after save and load"
rm -f "$work/image.tar"
ui_ok "Same image ID after the round trip ${C_DIM}${id:7:12}${C_RESET}"

ui_step "Fresh PostgreSQL 16 with the least-privilege role"
db_password="$(random_hex 16)"
docker network create "$name" >/dev/null
docker run -d --name "$name-db" --network "$name" \
  -e POSTGRES_PASSWORD="$(random_hex 16)" -e SYSTEMCRAFT_DB_PASSWORD="$db_password" \
  -v "$ROOT/database/init:/docker-entrypoint-initdb.d:ro" "$POSTGRES_IMAGE" >/dev/null
for _ in $(seq 60); do
  docker exec "$name-db" pg_isready -h 127.0.0.1 -U postgres -d systemcraft >/dev/null 2>&1 && break
  sleep 1
done
check "Database ready, role systemcraft created" \
  docker exec "$name-db" psql -U postgres -tAc "SELECT 1 FROM pg_roles WHERE rolname = 'systemcraft' AND NOT rolsuper AND NOT rolcreatedb"

# A preview-shaped environment with generated values only.
cat >"$work/app.env" <<EOF
APP_ENV=preview
LLM_TRANSPORT=fixture
APP_ACCESS_CODE=$(random_hex 16)
SESSION_SECRET=$(head -c 32 /dev/urandom | base64 | tr -d '\n')
DATABASE_URL=postgres://systemcraft:$db_password@$name-db:5432/systemcraft
SHUTDOWN_GRACE_MS=5000
EOF

ui_step "Command-line entry points"
check "node dist/main.js --check-config" run_image node dist/main.js --check-config
set +e
run_image node dist/core/migrate.js --status >"$work/out" 2>&1
status=$?
set -e
[ "$status" -eq 2 ] || ui_fail "migrate --status on an empty database should exit 2 (pending), got $status"
ui_ok "node dist/core/migrate.js --status reports pending"
check "node dist/core/migrate.js applies the migrations" run_image node dist/core/migrate.js
check "A second run applies nothing" run_image node dist/core/migrate.js
check "migrate --status reports ok" run_image node dist/core/migrate.js --status

ui_step "Server"
docker run -d --name "$name-app" --network "$name" --env-file "$work/app.env" -p 127.0.0.1::3000 \
  "$IMAGE" >/dev/null
port="$(docker port "$name-app" 3000/tcp | head -n 1 | sed 's/.*://')"
base="http://127.0.0.1:$port"
for _ in $(seq 30); do curl -fsS "$base/healthz" >/dev/null 2>&1 && break; sleep 1; done
check "/healthz answers" curl -fsS "$base/healthz"
check "/readyz is ready" sh -c "curl -fsS '$base/readyz' | grep -q '\"status\":\"ready\"'"
check "/api/meta answers" sh -c "curl -fsS '$base/api/meta' | grep -q '\"aiMode\":\"simulated\"'"
check "index.html is served" sh -c "curl -fsS -H 'Accept: text/html' '$base/' | grep -qi '<div id=\"root\"'"
check "Security headers are set" sh -c "curl -fsSI '$base/healthz' | grep -qi '^content-security-policy:'"
check "Unknown API routes get the error envelope" \
  sh -c "curl -sS '$base/api/no-such-route' | grep -q '\"code\":\"E_'"
health=''
for _ in $(seq 40); do
  health="$(docker inspect --format '{{.State.Health.Status}}' "$name-app")"
  [ "$health" = healthy ] && break
  sleep 1
done
[ "$health" = healthy ] || ui_fail "The image HEALTHCHECK did not report healthy (last: $health)"
ui_ok "Image HEALTHCHECK reports healthy"
ui_info "Engine run and fixture job checks switch on with modules 03 and 08"

ui_step "Graceful shutdown"
started=$(date +%s)
docker stop -t 20 "$name-app" >/dev/null
took=$(($(date +%s) - started))
code="$(docker inspect --format '{{.State.ExitCode}}' "$name-app")"
[ "$code" = 0 ] || ui_fail "SIGTERM: the server exited with $code (expected 0)" "docker logs shows the stuck shutdown step"
[ "$took" -lt 20 ] || ui_fail "SIGTERM: the server took ${took}s (the grace period is 5 s)"
ui_ok "SIGTERM: exit 0 in ${took}s"

ui_box "Smoke test passed" "Image ${C_BOLD}$IMAGE${C_RESET} ${C_DIM}(${id:7:12})${C_RESET} in $(ui_elapsed)"
