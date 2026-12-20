#!/usr/bin/env bash
# Image smoke test (REPO-AND-STANDARDS §8 stage 16; DEV-4 E4-D1-03 step 9).
#   bash infra/smoke.sh <image>                 the runtime image after a docker save/load round trip (CI: main, tags)
#   bash infra/smoke.sh --http-only <base-url>  only the HTTP checks against a running stack; set SMOKE_ACCESS_CODE.
#                                               It creates an "I1 sample" project, so use it on local stacks only.
# Needs docker, curl and coreutils: a Linux CI runner, or Git Bash with Docker Desktop on Windows.
#
# A check whose producer has not landed is reported as PENDING, never as passed. Until E1's bundle loader (E1-D1-02)
# and engine (E1-D1-03) are wired, the server stops at startup with a "... wired yet" error that names the task; the
# static check waits for the web build (E2-D1-01), ledger-opening for E4-D3-03 and the fixture job for E4-D3-01.
# Any other failure fails the test. SMOKE_STRICT=1 (release tags) turns every pending check into a failure.
# SMOKE_BUILD_SHA, when set, must match the build SHA that /api/meta reports.
set -euo pipefail

strict="${SMOKE_STRICT:-0}"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
pending=()
work=""
net=""
db=""
app=""
port=""
base=""
cookie=""
status=""
body=""

say() { printf '%s\n' "$*"; }
pass() { say "PASS     $*"; }

fail() {
  say "FAIL     $*"
  if [[ -n "$app" ]] && docker container inspect "$app" >/dev/null 2>&1; then
    say "--- app log (last 40 lines)"
    docker logs --tail 40 "$app" 2>&1 || true
  fi
  if [[ "${GITHUB_ACTIONS:-}" == true ]]; then say "::error title=Image smoke::${1%%$'\n'*}"; fi
  exit 1
}

pend() {
  if [[ "$strict" == 1 ]]; then fail "$1 is pending ($2) and SMOKE_STRICT=1"; fi
  pending+=("$1: $2")
  say "PENDING  $1: $2"
  if [[ "${GITHUB_ACTIONS:-}" == true ]]; then say "::warning title=Image smoke pending::$1: $2"; fi
}

cleanup() {
  if [[ -n "$app" ]]; then docker rm -f "$app" >/dev/null 2>&1 || true; fi
  if [[ -n "$db" ]]; then docker rm -f "$db" >/dev/null 2>&1 || true; fi
  if [[ -n "$net" ]]; then docker network rm "$net" >/dev/null 2>&1 || true; fi
  if [[ -n "$work" ]]; then rm -rf "$work"; fi
}

rand_hex() { od -An -tx1 -N"$1" /dev/urandom | tr -d ' \n'; }

# The startup stubs' message ("No bundle loader is wired yet: …", "The engine is not wired yet: …"), if present.
not_wired() {
  local message
  message="$(grep -o '[^"]*wired yet[^"]*' <<<"$1" | head -n 1 || true)"
  [[ -n "$message" ]] && printf '%s' "$message"
}

# wait_for SECONDS LABEL COMMAND…: retries COMMAND once a second.
wait_for() {
  local seconds="$1" label="$2" i
  shift 2
  for ((i = 0; i < seconds; i++)); do
    if "$@" >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  fail "$label: not ready after ${seconds}s"
}

# request METHOD PATH [JSON]: sets status and body; sends the session cookie once there is one. The forwarded
# protocol is what Caddy sends on hosted environments, where the app trusts the proxy.
request() {
  local method="$1" path="$2" data="${3:-}"
  local args=(-sS --max-time 30 -o "$work/body" -D "$work/headers" -w '%{http_code}' -X "$method"
    -H 'x-forwarded-proto: https')
  if [[ -n "$cookie" ]]; then args+=(-H "cookie: $cookie"); fi
  if [[ -n "$data" ]]; then args+=(-H 'content-type: application/json' --data "$data"); fi
  status="$(curl "${args[@]}" "$base$path")" || fail "$method $path: no response"
  body="$(cat "$work/body")"
}

expect_status() {
  [[ "$status" == "$1" ]] || fail "$2: HTTP $status, expected $1: ${body:0:300}"
}

http_checks() {
  local access_code="$1" project_id version_id
  cookie=""

  request GET /healthz
  expect_status 200 /healthz
  [[ "$body" == *'"status":"ok"'* ]] || fail "/healthz: ${body:0:200}"
  pass "/healthz"

  request GET /readyz
  expect_status 200 /readyz
  [[ "$body" == *'"status":"ready"'* ]] || fail "/readyz: ${body:0:300}"
  pass "/readyz is ready"

  request POST /api/session "{\"accessCode\":\"$access_code\"}"
  expect_status 204 "access code"
  cookie="$(tr -d '\r' <"$work/headers" | sed -n 's/^[Ss]et-[Cc]ookie: *\(sc_session=[^;]*\).*/\1/p' | head -n 1)"
  [[ -n "$cookie" ]] || fail "access code: no sc_session cookie in the response"
  request GET /api/session
  expect_status 200 "GET /api/session"
  pass "the access code opens a session"

  request GET /api/meta
  expect_status 200 /api/meta
  [[ "$body" == *'"aiMode":"simulated"'* ]] || fail "/api/meta: aiMode is not simulated: ${body:0:300}"
  if [[ -n "${SMOKE_BUILD_SHA:-}" && "$body" != *"\"sha\":\"$SMOKE_BUILD_SHA\""* ]]; then
    fail "/api/meta: build SHA differs from $SMOKE_BUILD_SHA: ${body:0:300}"
  fi
  pass "/api/meta reports simulated AI${SMOKE_BUILD_SHA:+ and build $SMOKE_BUILD_SHA}"

  request POST /api/projects '{"name":"Smoke I1","sample":"I1"}'
  expect_status 201 "create the I1 sample project"
  project_id="$(grep -o '"id":"prj_[a-z0-9]*"' <<<"$body" | head -n 1 | cut -d'"' -f4 || true)"
  version_id="$(grep -o '"versionId":"ver_[a-z0-9]*"' <<<"$body" | head -n 1 | cut -d'"' -f4 || true)"
  [[ -n "$project_id" && -n "$version_id" ]] || fail "create project: no project or version ID: ${body:0:300}"
  request POST /api/engine/runs "{\"projectId\":\"$project_id\",\"versionId\":\"$version_id\"}"
  expect_status 200 "engine run"
  [[ "$body" =~ \"resultHash\":\"[0-9a-f]{64}\" ]] || fail "engine run: no resultHash: ${body:0:300}"
  pass "an engine run on the I1 sample returns a resultHash"
}

static_check() {
  request GET /
  expect_status 200 "GET /"
  grep -qi '<!doctype html' "$work/body" || fail "GET / did not return the SPA's index.html"
  pass "static index.html"
}

health_is() { [[ "$(docker inspect --format '{{.State.Health.Status}}' "$app")" == "$1" ]]; }

# Returns 0 once /healthz answers, 1 if the container exits first.
wait_app() {
  local i
  for ((i = 0; i < 60; i++)); do
    [[ "$(docker inspect --format '{{.State.Running}}' "$app" 2>/dev/null || true)" == true ]] || return 1
    if [[ -z "$port" ]]; then
      port="$(docker port "$app" 3000/tcp 2>/dev/null | head -n 1 | sed 's/.*://' | tr -d '\r' || true)"
    fi
    if [[ -n "$port" ]] && curl -fsS --max-time 2 "http://127.0.0.1:$port/healthz" >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  fail "the app neither answered /healthz nor exited within 60s"
}

image_smoke() {
  local image="$1" tag id_before id_after uid health node_major nvmrc out reason files rows code logs
  tag="smoke-$$-$(date +%s)"
  net="$tag"
  db="$tag-db"
  app="$tag-app"
  local pg_password db_password access_code session_secret canary
  pg_password="$(rand_hex 16)"
  db_password="$(rand_hex 16)"
  access_code="$(rand_hex 16)"
  session_secret="$(head -c 32 /dev/urandom | base64 | tr -d '\n')"
  canary="smoke-canary-$(rand_hex 8)"
  cat >"$work/preview.env" <<EOF
APP_ENV=preview
ROLE=all
PORT=3000
LOG_LEVEL=info
APP_ACCESS_CODE=$access_code
SESSION_SECRET=$session_secret
LLM_TRANSPORT=fixture
REVIEW_AUTORUN=false
DATABASE_URL=postgres://systemcraft:$db_password@$db:5432/systemcraft
EOF

  say "== 1/8 docker save / docker load round trip"
  id_before="$(docker image inspect --format '{{.Id}}' "$image")"
  docker save --output "$work/image.tar" "$image"
  docker image rm "$image" >/dev/null
  docker load --input "$work/image.tar" >/dev/null
  rm -f "$work/image.tar"
  id_after="$(docker image inspect --format '{{.Id}}' "$image")"
  [[ "$id_before" == "$id_after" ]] || fail "the image ID changed across save/load: $id_before -> $id_after"
  pass "save/load round trip keeps $id_after"

  say "== 2/8 runtime image"
  uid="$(docker run --rm --entrypoint id "$image" -u | tr -d '\r')"
  [[ "$uid" =~ ^[0-9]+$ && "$uid" != 0 ]] || fail "the runtime image runs as uid '$uid'; expected a non-root user"
  pass "runs as uid $uid, not root"
  health="$(docker image inspect --format '{{if .Config.Healthcheck}}{{json .Config.Healthcheck.Test}}{{end}}' "$image")"
  [[ "$health" == *'/healthz'* ]] || fail "no HEALTHCHECK probing /healthz"
  pass "HEALTHCHECK probes /healthz"
  node_major="$(docker run --rm --entrypoint node "$image" -p 'process.versions.node.split(".")[0]' | tr -d '\r')"
  nvmrc="$(tr -d '[:space:]' <"$root/.nvmrc")"
  [[ "$node_major" == "$nvmrc" ]] || fail "Node $node_major in the image, .nvmrc says $nvmrc"
  pass "Node $node_major matches .nvmrc"
  docker run --rm --entrypoint sh "$image" -c \
    'test ! -e src && test ! -e test && test ! -e tools && test ! -e node_modules/tsx && ! command -v pnpm' \
    >/dev/null || fail "the runtime image contains sources, dev dependencies or pnpm"
  pass "no sources, dev dependencies or pnpm in the runtime image"

  say "== 3/8 --check-config refuses gateway variables on preview"
  if out="$(docker run --rm --env-file "$work/preview.env" -e LLM_API_KEY="$canary" "$image" \
    node dist/main.js --check-config 2>&1)"; then
    fail "--check-config accepted LLM_API_KEY with APP_ENV=preview"
  fi
  [[ "$out" == *'LLM_API_KEY must be absent when APP_ENV=preview'* ]] ||
    fail "--check-config failed for another reason: ${out:0:400}"
  [[ "$out" != *"$canary"* ]] || fail "--check-config printed the LLM_API_KEY value"
  pass "--check-config refuses LLM_API_KEY on preview without printing it"

  say "== 4/8 fresh PostgreSQL 16"
  docker network create "$net" >/dev/null
  docker run -d --name "$db" --network "$net" -e POSTGRES_PASSWORD="$pg_password" postgres:16 >/dev/null
  wait_for 90 "PostgreSQL 16" docker exec "$db" pg_isready -h 127.0.0.1 -p 5432 -U postgres
  docker exec -i -e SYSTEMCRAFT_DB_PASSWORD="$db_password" "$db" bash -s \
    <"$root/infra/initdb/01-systemcraft.sh" >/dev/null
  pass "PostgreSQL 16 with the least-privilege systemcraft role (infra/initdb)"

  say "== 5/8 migrate, twice: the second run is a no-op"
  out="$(docker run --rm --network "$net" --env-file "$work/preview.env" "$image" node dist/db/migrate.js 2>&1)" ||
    fail "migrate failed: ${out:0:400}"
  [[ "$out" == *'"msg":"migrations applied"'* ]] || fail "the first migrate applied nothing: ${out:0:400}"
  out="$(docker run --rm --network "$net" --env-file "$work/preview.env" "$image" node dist/db/migrate.js 2>&1)" ||
    fail "the second migrate failed: ${out:0:400}"
  [[ "$out" == *'"msg":"migrations up to date"'* ]] || fail "the second migrate was not a no-op: ${out:0:400}"
  files="$(docker run --rm --entrypoint sh "$image" -c 'ls dist/db/migrations/*.sql | wc -l' | tr -d '[:space:]')"
  rows="$(docker exec "$db" psql -U postgres -d systemcraft -tAc 'SELECT count(*) FROM drizzle.__drizzle_migrations' |
    tr -d '[:space:]')"
  [[ "$files" -gt 0 && "$files" == "$rows" ]] || fail "$rows migrations recorded, $files in the image"
  out="$(docker run --rm "$image" node dist/db/migrate.js --help 2>&1)" || fail "migrate --help failed: ${out:0:300}"
  pass "migrate applied $files migration(s) as the systemcraft role, then was a no-op; migrate --help works"

  say "== 6/8 --check-config with the preview env"
  if out="$(docker run --rm --network "$net" --env-file "$work/preview.env" "$image" \
    node dist/main.js --check-config 2>&1)"; then
    pass "--check-config accepts the preview env: configuration, bundles and manifest"
  elif reason="$(not_wired "$out")"; then
    pend "--check-config with the preview env" "$reason"
  else
    fail "--check-config rejected the preview env: ${out:0:600}"
  fi

  say "== 7/8 the app: health, access code, meta, engine run, static files, HEALTHCHECK, shutdown"
  docker run -d --name "$app" --network "$net" --env-file "$work/preview.env" -p 127.0.0.1::3000 "$image" >/dev/null
  if wait_app; then
    base="http://127.0.0.1:$port"
    http_checks "$access_code"
    if docker exec "$app" test -f ../web/dist/index.html; then
      static_check
    else
      pend "static index.html" "the image has no web build yet (E2-D1-01)"
    fi
    wait_for 60 "HEALTHCHECK" health_is healthy
    pass "Docker reports the container healthy"
    docker stop --time 20 "$app" >/dev/null
    code="$(docker inspect --format '{{.State.ExitCode}}' "$app")"
    [[ "$code" == 0 ]] || fail "the app exited with $code on SIGTERM; expected 0"
    pass "SIGTERM: graceful shutdown with exit code 0"
  else
    logs="$(docker logs "$app" 2>&1 || true)"
    reason="$(not_wired "$logs")" || fail "the app exited during startup"
    pend "app start: /healthz, /readyz, access code, /api/meta" "$reason"
    pend "engine run through the API" "$reason"
    pend "static index.html" "$reason"
    pend "HEALTHCHECK healthy and graceful shutdown" "$reason"
  fi

  say "== 8/8 remaining CLI entry points and later gates"
  if docker run --rm --entrypoint sh "$image" -c 'test -f dist/tools/ledger-opening.js'; then
    out="$(docker run --rm "$image" node dist/tools/ledger-opening.js --help 2>&1)" ||
      fail "ledger-opening --help failed: ${out:0:300}"
    pass "ledger-opening --help"
  else
    pend "ledger-opening --help" "dist/tools/ledger-opening.js arrives with E4-D3-03"
  fi
  pend "fixture job through to done" "the job runner arrives with E4-D3-01 (an image smoke gate from D3)"
}

summary() {
  local count="${#pending[@]}"
  if ((count == 0)); then
    say "Smoke test passed: every check ran."
  else
    say "Smoke test: no failures, but $count check(s) are pending and did not run:"
    printf '  - %s\n' "${pending[@]}"
  fi
  if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
    {
      printf '### Image smoke test\n\n'
      if ((count == 0)); then
        printf 'Every check ran and passed.\n'
      else
        printf 'No failures. %s check(s) are pending: they did not run and do not count as passed.\n\n' "$count"
        printf -- '- %s\n' "${pending[@]}"
      fi
    } >>"$GITHUB_STEP_SUMMARY"
  fi
}

usage() {
  say "usage: bash infra/smoke.sh <image>"
  say "       SMOKE_ACCESS_CODE=… bash infra/smoke.sh --http-only <base-url>"
}

trap cleanup EXIT
work="$(mktemp -d)"
case "${1:-}" in
  --http-only)
    [[ -n "${2:-}" && -n "${SMOKE_ACCESS_CODE:-}" ]] || {
      usage
      exit 2
    }
    base="${2%/}"
    http_checks "$SMOKE_ACCESS_CODE"
    request GET /
    if [[ "$status" == 200 ]]; then
      static_check
    else
      pend "static index.html" "GET / returned HTTP $status; the web build arrives with E2-D1-01"
    fi
    ;;
  '' | -*)
    usage
    exit 2
    ;;
  *)
    image_smoke "$1"
    ;;
esac
summary
