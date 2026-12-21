#!/usr/bin/env bash
# Crest VM operations (PLT-14): each subcommand runs the documented steps of module 01 §2.7 ("Set up the Crest VM") in
# order. Run it on the VM as the deploy user, from the copied repository files or /srv/systemcraft/infra.
#
#   scripts/vm.sh up                          preflight, then the first start: db → migrate → app → caddy
#   scripts/vm.sh update <image|tarball> [--expect-id sha256:…]
#                                             load and verify the image, back up, --check-config, migrate, replace app,
#                                             wait for /readyz
#   scripts/vm.sh rollback                    back to the image before the last update (and its pre-update dump if that
#                                             update applied a migration)
#   scripts/vm.sh status                      docker compose ps, the image ID, /readyz and the /api/meta versions
#   scripts/vm.sh logs [service]              follow the logs
#
# SYSTEMCRAFT_ROOT (default /srv/systemcraft) holds compose.env, app.env, infra/, database/init/, secrets/, certs/ and
# backups/.
# COMPOSE_OVERLAY (default docker-compose.t1.yml) selects the overlay; docker-compose.preview.yml serves the preview.
# The first promotion to T1 still follows PLT-10 step by step: the ledger opening happens between migrate and start.
# This script never prints the contents of compose.env or app.env.
set -euo pipefail

ROOT="${SYSTEMCRAFT_ROOT:-/srv/systemcraft}"
OVERLAY="${COMPOSE_OVERLAY:-docker-compose.t1.yml}"
STATE="$ROOT/.vm-state"
DC=(docker compose --env-file "$ROOT/compose.env" -f "$ROOT/infra/docker-compose.yml" -f "$ROOT/infra/$OVERLAY")

say() { printf '==> %s\n' "$*"; }
fail() {
  printf 'vm.sh: %s\n' "$*" >&2
  exit 1
}

usage() {
  awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0"
}

file_mode() { stat -c '%a' "$1" 2> /dev/null || stat -f '%Lp' "$1"; }

# One key of compose.env (IMAGE, GATEWAY_*); the file itself is never printed.
compose_key() { sed -n "s/^$1=//p" "$ROOT/compose.env" | tail -n 1; }

set_image() {
  local image="$1" tmp
  tmp="$(mktemp "$ROOT/.compose.env.XXXXXX")"
  chmod 600 "$tmp"
  if grep -q '^IMAGE=' "$ROOT/compose.env"; then
    sed "s|^IMAGE=.*|IMAGE=$image|" "$ROOT/compose.env" > "$tmp"
  else
    cat "$ROOT/compose.env" > "$tmp"
    printf 'IMAGE=%s\n' "$image" >> "$tmp"
  fi
  mv "$tmp" "$ROOT/compose.env"
}

state_get() { [ -f "$STATE" ] && sed -n "s/^$1=//p" "$STATE" | tail -n 1 || true; }
state_set() {
  touch "$STATE"
  chmod 600 "$STATE"
  grep -v "^$1=" "$STATE" > "$STATE.tmp" || true
  printf '%s=%s\n' "$1" "$2" >> "$STATE.tmp"
  mv "$STATE.tmp" "$STATE"
}

preflight() {
  command -v docker > /dev/null 2>&1 || fail "docker is not installed (step 1: Docker Engine and the Compose v2 plugin)"
  docker compose version > /dev/null 2>&1 || fail "the Docker Compose v2 plugin is missing (step 1)"
  for file in compose.env app.env; do
    [ -f "$ROOT/$file" ] || fail "$ROOT/$file is missing (step 3: write it in an editor from the templates)"
    [ "$(file_mode "$ROOT/$file")" = 600 ] || fail "$ROOT/$file must be mode 600: chmod 600 $ROOT/$file"
  done
  [ -f "$ROOT/infra/$OVERLAY" ] || fail "$ROOT/infra/$OVERLAY is missing (step 2: copy the committed infra/ files)"
  # The base file mounts ../database/init into the db container; without it the systemcraft role is never created.
  [ -r "$ROOT/database/init/01-systemcraft.sh" ] ||
    fail "$ROOT/database/init/01-systemcraft.sh is missing (step 2: copy the committed database/init/ folder too)"
  if [ "$OVERLAY" = docker-compose.t1.yml ]; then
    [ -r "$ROOT/secrets/gateway-ca.pem" ] || fail "the CA bundle $ROOT/secrets/gateway-ca.pem is not readable (step 2)"
    [ -n "$(compose_key GATEWAY_HOSTNAME)" ] && [ -n "$(compose_key GATEWAY_IP)" ] ||
      fail "GATEWAY_HOSTNAME and GATEWAY_IP must be set in compose.env (the host mapping, step 3)"
    [ -r "$ROOT/certs/site.crt" ] && [ -r "$ROOT/certs/site.key" ] ||
      fail "the approved TLS certificate and key must be $ROOT/certs/site.crt and site.key (step 2)"
  fi
  [ -n "$(compose_key IMAGE)" ] || fail "IMAGE is not set in compose.env (step 3)"
  # Fails, naming the variable, when a ${VAR:?} guard is unset; -q prints nothing, so no value reaches the terminal.
  "${DC[@]}" config -q || fail "docker compose config failed (see the variable named above)"
  say "preflight passed: Docker, Compose, env files (mode 600), overlay $OVERLAY"
}

psql_count() {
  "${DC[@]}" exec -T db psql -U postgres -d systemcraft -tAc "$1" 2> /dev/null | tr -d '[:space:]'
}

wait_ready() {
  local i
  say "waiting for /readyz"
  for ((i = 0; i < 60; i++)); do
    if "${DC[@]}" exec -T app node -e \
      "fetch('http://127.0.0.1:3000/readyz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" 2> /dev/null; then
      say "/readyz is ready"
      return 0
    fi
    sleep 5
  done
  "${DC[@]}" exec -T app node -e \
    "fetch('http://127.0.0.1:3000/readyz').then(r=>r.text()).then(t=>console.log(t),()=>{})" || true
  fail "the app did not become ready in 5 minutes: ${DC[*]} logs app"
}

cmd_up() {
  preflight
  say "step 6: start db, then migrate on the empty database"
  "${DC[@]}" up -d db
  "${DC[@]}" run --rm migrate
  if [ "$OVERLAY" = docker-compose.t1.yml ] &&
    [ "$(psql_count "SELECT count(*) FROM budget_ledger WHERE tag = 'opening'")" = 0 ]; then
    say "no T1 opening balance yet: run the ledger opening (PLT-10 step 5), then run vm.sh up again"
    exit 2
  fi
  say "step 6: start app (healthy on /readyz), then caddy"
  "${DC[@]}" up -d
  wait_ready
  cmd_status
}

cmd_update() {
  local target="${1:-}" expect="" image id previous migrations_before migrations_after backup
  [ -n "$target" ] || fail "usage: vm.sh update <image tag | image tarball> [--expect-id sha256:…]"
  shift
  if [ "${1:-}" = --expect-id ]; then expect="${2:-}"; fi
  preflight
  if [ -f "$target" ]; then
    say "step 4: docker load -i $target"
    image="$(docker load -i "$target" | sed -n 's/^Loaded image: //p' | tail -n 1)"
    [ -n "$image" ] || fail "the tarball named no image tag"
  else
    image="$target"
    docker image inspect "$image" > /dev/null 2>&1 || docker pull "$image"
  fi
  id="$(docker image inspect --format '{{.Id}}' "$image")"
  say "image $image has ID $id (must equal the ID recorded in RC-1.md)"
  if [ -n "$expect" ] && [ "$id" != "$expect" ]; then fail "image ID differs from --expect-id; nothing changed"; fi
  previous="$(compose_key IMAGE)"
  say "step 8: back up before any migration"
  backup="$(COMPOSE_OVERLAY="$OVERLAY" SYSTEMCRAFT_ROOT="$ROOT" bash "$ROOT/infra/backup.sh" | sed -n 's/^backup written: //p')"
  [ -n "$backup" ] || fail "the backup did not complete; nothing changed"
  say "backup: $backup"
  set_image "$image"
  if ! "${DC[@]}" run --rm app node dist/main.js --check-config; then
    set_image "$previous"
    fail "--check-config rejected the new image with this environment; IMAGE restored to $previous"
  fi
  migrations_before="$(psql_count 'SELECT count(*) FROM drizzle.__drizzle_migrations')"
  "${DC[@]}" run --rm migrate
  migrations_after="$(psql_count 'SELECT count(*) FROM drizzle.__drizzle_migrations')"
  state_set previous_image "$previous"
  state_set backup "$backup"
  state_set migrated "$([ "$migrations_before" = "$migrations_after" ] && echo no || echo yes)"
  say "replacing app (the old app drains in-flight requests, PLT-11); caddy keeps serving"
  "${DC[@]}" up -d
  wait_ready
  cmd_status
}

cmd_rollback() {
  local previous backup migrated
  previous="$(state_get previous_image)"
  backup="$(state_get backup)"
  migrated="$(state_get migrated)"
  [ -n "$previous" ] || fail "no previous image recorded (vm.sh update records it)"
  preflight
  if [ "$migrated" = yes ]; then
    [ -f "$backup" ] || fail "the update migrated, but its pre-update dump $backup is missing"
    say "step 9: the update applied a migration: stop app and caddy, restore $backup"
    "${DC[@]}" stop app caddy
    "${DC[@]}" exec -T db pg_restore -U postgres -d systemcraft --clean --if-exists < "$backup"
    set_image "$previous"
    "${DC[@]}" up -d
  else
    say "step 9: no migration was applied: back to $previous"
    set_image "$previous"
    "${DC[@]}" up -d app
  fi
  state_set migrated no
  wait_ready
  cmd_status
  say "record what happened in T1-CUTOVER.md"
}

cmd_status() {
  local image
  command -v docker > /dev/null 2>&1 || fail "docker is not installed (step 1)"
  [ -f "$ROOT/compose.env" ] || fail "$ROOT/compose.env is missing (step 3); set SYSTEMCRAFT_ROOT if it lives elsewhere"
  image="$(compose_key IMAGE)"
  "${DC[@]}" ps
  printf 'image: %s  id: %s\n' "$image" "$(docker image inspect --format '{{.Id}}' "$image" 2> /dev/null || echo 'not loaded')"
  for path in /readyz /api/meta; do
    printf '%s: ' "$path"
    "${DC[@]}" exec -T app node -e \
      "fetch('http://127.0.0.1:3000$path').then(r=>r.text()).then(t=>console.log(t),e=>console.log('unreachable'))" ||
      echo 'app is not running'
  done
}

cmd_logs() {
  command -v docker > /dev/null 2>&1 || fail "docker is not installed (step 1)"
  "${DC[@]}" logs -f --tail 200 "$@"
}

case "${1:-}" in
  up) cmd_up ;;
  update)
    shift
    cmd_update "$@"
    ;;
  rollback) cmd_rollback ;;
  status) cmd_status ;;
  logs)
    shift
    cmd_logs "$@"
    ;;
  -h | --help | help | '') usage ;;
  *)
    usage
    exit 2
    ;;
esac
