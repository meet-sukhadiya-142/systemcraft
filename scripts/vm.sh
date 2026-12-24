#!/usr/bin/env bash
# Runs SystemCraft on the company VM with Docker (PLT-14, Platform §2.7). Two Compose projects share
# the VM: the preview (fixture AI, port 8080) and T1, the Crest deployment (live AI, port 80).
# Images are built on the VM from a git ref or from an unpacked zip (scripts/make-zip.sh; no git needed),
# smoke-tested, then deployed; T1 only ever runs an image already tested on the preview (promote). Each
# project keeps its files in /srv/systemcraft/<env>/. Run it with bash: zip tools may drop the exec bit.
#
#   scripts/vm.sh preview init            create /srv/systemcraft/preview with generated secrets
#   scripts/vm.sh preview update <src>    build <src> (folder, tag, branch or commit), smoke test, back up, deploy
#   scripts/vm.sh t1 init                 the same for T1; then fill the <from the invitation> values
#   scripts/vm.sh t1 promote [image]      deploy the image the preview runs (or [image]) to T1
#   scripts/vm.sh <env> status            containers, image and the health check
#   scripts/vm.sh <env> logs [service]    follow logs (app, db, migrate, caddy)
#   scripts/vm.sh <env> backup            database dump into /srv/systemcraft/<env>/backups
#   scripts/vm.sh <env> rollback          switch back to the previous image (no migration rollback)
#   scripts/vm.sh <env> config            validate the Compose files and the server configuration
#   scripts/vm.sh <env> down              stop the project (data volumes are kept)
#   scripts/vm.sh <env> start             start the deployed image again (after down or a restore)
#   scripts/vm.sh build <src>             only build and smoke-test an image
#
# Environment: SYSTEMCRAFT_ROOT (default /srv/systemcraft); SYSTEMCRAFT_EXTRA_CA, a PEM file with the
# root of a TLS-inspecting proxy, used by docker build only. Env files are never printed.
set -euo pipefail
# The build context and the copied infra files must stay readable inside the containers (the app runs as
# `node`, PostgreSQL's init as `postgres`) even when the VM's default umask is 027 or 077. Env files,
# secrets and backups still get 600/700 explicitly.
umask 022

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=lib/ui.sh
. "$SRC/scripts/lib/ui.sh"
SYSTEMCRAFT_ROOT="${SYSTEMCRAFT_ROOT:-/srv/systemcraft}"

usage() { awk 'NR > 1 && !/^#/ { exit } NR > 1 { sub(/^# ?/, ""); print }' "$0"; }
need() { command -v "$1" >/dev/null 2>&1 || ui_fail "$1 is required on the VM." "${2:-}"; }
random_hex() { od -An -tx1 -N "$1" /dev/urandom | tr -d ' \n'; }
random_base64() { head -c "$1" /dev/urandom | base64 | tr -d '\n'; }

# --- the environment ---------------------------------------------------------------------------------
env_name="${1:-}"
command_name="${2:-}"
case "$env_name" in
  -h | --help | '')
    usage
    exit 0
    ;;
  build)
    command_name=build
    shift
    ;;
  preview | t1) shift 2 || ui_fail "Missing command." "scripts/vm.sh --help" ;;
  *) ui_fail "Unknown environment $env_name (preview or t1)." "scripts/vm.sh --help" ;;
esac

if [ "$env_name" = preview ]; then project=systemcraft-preview http_port=8080; else project=systemcraft http_port=80; fi
ENV_DIR="$SYSTEMCRAFT_ROOT/$env_name"
COMPOSE_ENV="$ENV_DIR/compose.env"
APP_ENV_FILE="$ENV_DIR/app.env"

compose() {
  docker compose -p "$project" --env-file "$COMPOSE_ENV" \
    -f "$ENV_DIR/infra/docker-compose.yml" -f "$ENV_DIR/infra/docker-compose.$env_name.yml" "$@"
}
# env_get KEY: a value from compose.env (never printed by this script except IMAGE names).
env_get() { sed -n "s/^$1=//p" "$COMPOSE_ENV" | tail -n 1; }
env_set() {
  local tmp="$COMPOSE_ENV.tmp"
  if grep -q "^$1=" "$COMPOSE_ENV"; then
    sed "s|^$1=.*|$1=$2|" "$COMPOSE_ENV" >"$tmp"
  else
    cat "$COMPOSE_ENV" >"$tmp" && printf '%s=%s\n' "$1" "$2" >>"$tmp"
  fi
  chmod 600 "$tmp" && mv "$tmp" "$COMPOSE_ENV"
}
require_init() {
  [ -f "$COMPOSE_ENV" ] && [ -f "$APP_ENV_FILE" ] || ui_fail "$ENV_DIR is not set up." "scripts/vm.sh $env_name init"
  if grep -q '^[A-Z_]*=<' "$COMPOSE_ENV" "$APP_ENV_FILE"; then
    ui_fail "Placeholders are left in $ENV_DIR (values in <angle brackets>)." \
      "Edit compose.env and app.env with an editor; never echo secrets into files"
  fi
}
require_docker() {
  need docker "Install Docker Engine with the Compose v2 plugin."
  docker compose version >/dev/null 2>&1 || ui_fail "docker compose (v2) is required."
  docker info >/dev/null 2>&1 || ui_fail "Cannot talk to Docker." "Is the daemon running, and are you in the docker group?"
}

# --- build: git ref -> systemcraft:<sha12>, or source folder -> systemcraft:src-<hash12>; smoke-tested --
BUILT_IMAGE='' BUILT_DIR=''
# Copies an unpacked zip (scripts/make-zip.sh) into BUILT_DIR; needs no git. The tag hashes every path and
# content, so a changed file always means a new image; SOURCE_VERSION names the commit for /api/meta.
copy_source_dir() {
  local dir="$1" commit='' sum=(sha256sum)
  command -v sha256sum >/dev/null 2>&1 || sum=(shasum -a 256)
  tar -C "$dir" --exclude=.git --exclude=node_modules --exclude=.toolchain --exclude=.turbo -cf - . \
    | tar -x -C "$BUILT_DIR"
  [ -f "$BUILT_DIR/SOURCE_VERSION" ] \
    && commit="$(sed -n 's/^commit=\([0-9a-f]\{40\}\)$/\1/p' "$BUILT_DIR/SOURCE_VERSION" | head -n1)"
  hash="$(cd "$BUILT_DIR" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 "${sum[@]}" \
    | "${sum[@]}" | cut -d' ' -f1)"
  sha="${commit:-src-${hash:0:12}}"
  tag="systemcraft:src-${hash:0:12}"
  ui_ok "Source folder $dir ${C_DIM}(${commit:+commit ${commit:0:12}, }content ${hash:0:12})${C_RESET}"
}
build_image() {
  local ref="$1" sha tag id hash secret=() from_dir=''
  if [ -d "$ref" ] && [ -f "$ref/infra/Dockerfile" ]; then
    from_dir="$(cd "$ref" && pwd)"
  else
    need git "Or build from an unpacked zip: scripts/vm.sh <env> update <folder> (SETUP-GUIDE §6.2)"
  fi
  require_docker
  docker buildx version >/dev/null 2>&1 \
    || ui_fail "Docker Buildx is required to build the image (it uses BuildKit)." \
      "Install docker-buildx-plugin from Docker's own package repository"
  if [ -n "${SYSTEMCRAFT_EXTRA_CA:-}" ]; then
    [ -r "$SYSTEMCRAFT_EXTRA_CA" ] || ui_fail "SYSTEMCRAFT_EXTRA_CA ($SYSTEMCRAFT_EXTRA_CA) is not a readable file."
    secret=(--secret "id=extra_ca,src=$SYSTEMCRAFT_EXTRA_CA")
  fi
  ui_step "Building $ref"
  BUILT_DIR="$(mktemp -d "${TMPDIR:-/tmp}/systemcraft-build.XXXXXX")"
  trap 'rm -rf "$BUILT_DIR"' EXIT
  if [ -n "$from_dir" ]; then
    copy_source_dir "$from_dir"
    ref="$from_dir@$sha"
  else
    ui_spin "git fetch" git -C "$SRC" fetch --quiet --tags --force origin
    sha="$(git -C "$SRC" rev-parse --verify --quiet "origin/$ref^{commit}" \
      || git -C "$SRC" rev-parse --verify --quiet "$ref^{commit}")" \
      || ui_fail "Unknown git ref $ref." "Use a tag, a branch on origin, a commit, or an unpacked zip folder"
    tag="systemcraft:${sha:0:12}"
    git -C "$SRC" archive "$sha" | tar -x -C "$BUILT_DIR"
    ui_ok "Source of ${C_BOLD}${sha:0:12}${C_RESET} ${C_DIM}($(git -C "$SRC" log -1 --format=%s "$sha" | cut -c1-60))${C_RESET}"
  fi
  # Unzipping under a strict umask, or tools that keep modes, leave files the containers cannot read; some
  # unzip tools also drop the exec bit, and postgres would then source its init script instead of running it.
  chmod -R u+rwX,go+rX "$BUILT_DIR"
  find "$BUILT_DIR" -type f -name '*.sh' -exec chmod a+x {} +
  if docker image inspect "$tag" >/dev/null 2>&1; then
    ui_ok "Image $tag already built"
  else
    ui_spin "docker build $tag (a few minutes)" docker build -f "$BUILT_DIR/infra/Dockerfile" -t "$tag" \
      ${secret[@]+"${secret[@]}"} --build-arg "BUILD_SHA=$sha" --build-arg "BUILD_TIME=$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$BUILT_DIR"
  fi
  bash "$BUILT_DIR/infra/smoke.sh" "$tag"
  id="$(docker image inspect --format '{{.Id}}' "$tag")"
  mkdir -p "$SYSTEMCRAFT_ROOT"
  printf '%s %s %s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$tag" "$id" "$ref" >>"$SYSTEMCRAFT_ROOT/images.log"
  BUILT_IMAGE="$tag"
}

# --- deploy: the given image with the given infra folder ------------------------------------------------
deploy() {
  local image="$1" infra_from="$2" current
  require_init
  ui_step "Deploying $image to $env_name"
  if [ -n "$(compose ps -q db 2>/dev/null)" ]; then
    SYSTEMCRAFT_ROOT="$SYSTEMCRAFT_ROOT" bash "$SRC/infra/backup.sh" "$env_name"
  else
    ui_info "No running database yet, so no backup"
  fi
  # The Compose files and database/init come from the same commit as the image.
  rm -rf "$ENV_DIR/infra.new" "$ENV_DIR/database.new"
  mkdir -p "$ENV_DIR/database.new"
  cp -R "$infra_from/infra" "$ENV_DIR/infra.new"
  cp -R "$infra_from/database/init" "$ENV_DIR/database.new/init"
  rm -rf "$ENV_DIR/infra" "$ENV_DIR/database"
  mv "$ENV_DIR/infra.new" "$ENV_DIR/infra"
  mv "$ENV_DIR/database.new" "$ENV_DIR/database"
  current="$(env_get IMAGE)"
  if [ "$current" != "$image" ]; then
    [ -n "$current" ] && env_set PREVIOUS_IMAGE "$current"
    env_set IMAGE "$image"
  fi
  start_services
}

start_services() {
  ui_spin "Compose files valid" compose config --quiet
  ui_spin "Server configuration valid (--check-config)" \
    compose run --rm --no-deps app node dist/main.js --check-config
  ui_spin "Database healthy" compose up -d --wait db
  ui_spin "Migrations applied" compose run --rm migrate
  ui_spin "App and proxy healthy (/readyz)" compose up -d --wait --remove-orphans --no-deps app caddy \
    || ui_fail "The new version did not become ready." "scripts/vm.sh $env_name logs app" \
      "scripts/vm.sh $env_name rollback"
  bash "$SRC/scripts/health-check.sh" "http://127.0.0.1:$(env_get HTTP_PORT)"
}

# --- commands ------------------------------------------------------------------------------------------
cmd_init() {
  ui_banner "Set up $env_name" "$ENV_DIR"
  ui_step "Folders"
  if [ ! -w "$SYSTEMCRAFT_ROOT" ] && ! mkdir -p "$SYSTEMCRAFT_ROOT" 2>/dev/null; then
    ui_fail "Cannot write to $SYSTEMCRAFT_ROOT." \
      "sudo mkdir -p $SYSTEMCRAFT_ROOT && sudo chown \"\$USER\" $SYSTEMCRAFT_ROOT"
  fi
  umask 077
  mkdir -p "$ENV_DIR/backups"
  [ "$env_name" = t1 ] && mkdir -p "$ENV_DIR/secrets" "$ENV_DIR/certs"
  chmod 700 "$ENV_DIR"
  ui_ok "$ENV_DIR ${C_DIM}(mode 700)${C_RESET}"

  ui_step "Environment files"
  fill() { # fill <template> <target>: copy, replacing every <generated> value
    local template="$1" target="$2" line key value
    if [ -f "$target" ]; then
      ui_ok "Kept the existing $(basename "$target")"
      return
    fi
    while IFS= read -r line || [ -n "$line" ]; do
      key="${line%%=*}"
      if [ "$line" = "$key=<generated>" ]; then
        case "$key" in
          SESSION_SECRET) value="$(random_base64 32)" ;;
          *) value="$(random_hex 16)" ;;
        esac
        line="$key=$value"
      fi
      case "$line" in
        "ENV_DIR=<set by vm.sh>") line="ENV_DIR=$ENV_DIR" ;;
        "HTTP_PORT=<set by vm.sh>") line="HTTP_PORT=$http_port" ;;
      esac
      printf '%s\n' "$line"
    done <"$template" >"$target"
    chmod 600 "$target"
    ui_ok "Created $(basename "$target") ${C_DIM}(generated values not shown, mode 600)${C_RESET}"
  }
  fill "$SRC/infra/compose.env.example" "$COMPOSE_ENV"
  fill "$SRC/infra/app.env.$env_name.example" "$APP_ENV_FILE"

  local next=()
  if [ "$env_name" = t1 ]; then
    next+=("Fill the <from the invitation> values in $APP_ENV_FILE, and uncomment and fill GATEWAY_* in")
    next+=("$COMPOSE_ENV, with an editor only")
    next+=("Copy the organiser CA bundle to $ENV_DIR/secrets/gateway-ca.pem (chmod 644: the app user reads it)")
    next+=("Then: scripts/vm.sh t1 promote")
  else
    next+=("Then: bash scripts/vm.sh preview update .   (this unpacked zip; or a git tag, branch or commit)")
  fi
  next+=("Sign-up is open (D-46); APP_ACCESS_CODE in $APP_ENV_FILE is needed only if an administrator gates it")
  ui_box "$env_name is set up" "${next[@]}"
}

cmd_status() {
  require_docker
  ui_banner "Status of $env_name" "Compose project $project"
  ui_step "Containers"
  compose ps --format 'table {{.Service}}\t{{.Status}}\t{{.Ports}}' || true
  ui_step "Image"
  ui_info "Running $(env_get IMAGE) ${C_DIM}(previous: $(env_get PREVIOUS_IMAGE))${C_RESET}"
  bash "$SRC/scripts/health-check.sh" "http://127.0.0.1:$(env_get HTTP_PORT)"
}

cmd_rollback() {
  local previous current
  require_init
  require_docker
  previous="$(env_get PREVIOUS_IMAGE)" current="$(env_get IMAGE)"
  [ -n "$previous" ] || ui_fail "No previous image recorded for $env_name."
  docker image inspect "$previous" >/dev/null 2>&1 || ui_fail "The previous image $previous is gone."
  ui_banner "Roll back $env_name" "$current -> $previous"
  ui_warn "Migrations are not rolled back; a dump from before the update is in $ENV_DIR/backups"
  env_set IMAGE "$previous"
  env_set PREVIOUS_IMAGE "$current"
  ui_spin "App healthy on $previous" compose up -d --wait --no-deps app caddy
  bash "$SRC/scripts/health-check.sh" "http://127.0.0.1:$(env_get HTTP_PORT)"
}

case "$command_name" in
  init) cmd_init ;;
  build)
    [ $# -ge 1 ] || ui_fail "Usage: scripts/vm.sh build <folder|ref>"
    ui_banner "Build" "$1"
    build_image "$1"
    ui_box "Built and smoke-tested" "Image $BUILT_IMAGE"
    ;;
  update)
    [ $# -ge 1 ] || ui_fail "Usage: scripts/vm.sh $env_name update <folder|ref>"
    require_init
    ui_banner "Update $env_name" "$1"
    build_image "$1"
    deploy "$BUILT_IMAGE" "$BUILT_DIR"
    ;;
  promote)
    [ "$env_name" = t1 ] || ui_fail "promote deploys the preview's image to t1: scripts/vm.sh t1 promote"
    require_init
    require_docker
    preview_env="$SYSTEMCRAFT_ROOT/preview/compose.env"
    image="${1:-$( [ -f "$preview_env" ] && sed -n 's/^IMAGE=//p' "$preview_env" | tail -n 1)}"
    [ -n "$image" ] || ui_fail "No image given and the preview runs none." "scripts/vm.sh preview update <folder|ref>"
    docker image inspect "$image" >/dev/null 2>&1 || ui_fail "Image $image is not on this VM."
    grep -q " $image " "$SYSTEMCRAFT_ROOT/images.log" 2>/dev/null \
      || ui_fail "$image was not built and smoke-tested by vm.sh on this VM." "scripts/vm.sh build <folder|ref>"
    ui_banner "Promote to t1" "$image ($(docker image inspect --format '{{.Id}}' "$image" | cut -c8-19))"
    [ -d "$SYSTEMCRAFT_ROOT/preview/infra" ] || ui_fail "The preview has no deployed infra folder."
    deploy "$image" "$SYSTEMCRAFT_ROOT/preview"
    ;;
  start)
    require_init
    require_docker
    [ -n "$(env_get IMAGE)" ] || ui_fail "No image deployed to $env_name yet." "scripts/vm.sh $env_name update <folder|ref>"
    ui_banner "Start $env_name" "$(env_get IMAGE)"
    start_services
    ;;
  status) cmd_status ;;
  logs)
    require_docker
    compose logs --tail 200 --follow "$@"
    ;;
  backup) SYSTEMCRAFT_ROOT="$SYSTEMCRAFT_ROOT" bash "$SRC/infra/backup.sh" "$env_name" ;;
  rollback) cmd_rollback ;;
  config)
    require_init
    require_docker
    ui_banner "Check $env_name configuration" "$ENV_DIR"
    ui_spin "Compose files valid" compose config --quiet
    ui_spin "Server configuration valid (--check-config)" \
      compose run --rm --no-deps app node dist/main.js --check-config
    ;;
  down)
    require_docker
    compose down
    ui_ok "$env_name stopped; the database volume is kept"
    ;;
  '') ui_fail "Missing command." "scripts/vm.sh --help" ;;
  *) ui_fail "Unknown command $command_name." "scripts/vm.sh --help" ;;
esac
