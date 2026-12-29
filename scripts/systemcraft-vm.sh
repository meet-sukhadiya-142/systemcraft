#!/usr/bin/env bash
# The `systemcraft` command on the VM (native, no Docker; D-45, SETUP-GUIDE §6). setup-installation.sh
# installs it once; every deploy refreshes it from the zip it deploys.
#
#   systemcraft deploy [zip]       deploy a make-zip.sh zip (default: the newest ~/systemcraft-*.zip)
#   systemcraft status             services, running release and the health check
#   systemcraft logs [app|db] [-f] recent logs (follow with -f)
#   systemcraft code               print the team access code (used only if sign-up is gated)
#   systemcraft signup <open|code|invite>  who may create an account (code: invitation or team access code)
#   systemcraft backup             pg_dump now (deploys and the nightly timer also back up)
#   systemcraft restore <dump>     replace the data with a backup (backs up the current data first)
#   systemcraft rollback           back to the previous release (migrations are not undone)
#   systemcraft releases           list the releases on disk
#   systemcraft restart | stop | start
#   systemcraft crest <origin|off> offer the Crest LLM gateway to workspaces (its origin from the invitation)
#   systemcraft ai-check           can this VM reach OpenAI and the Crest gateway? (free, no key sent)
#
# Downloads only from nodejs.org (Node, SHA-256 checked) and registry.npmjs.org (packages). Releases live
# in /srv/systemcraft/native; the secrets in /etc/systemcraft/app.env (root, mode 600) are never printed.
set -euo pipefail
# Releases and the toolchain must stay readable by the service user even when the login umask is 027 or
# 077; secrets, backups and dumps get 600/700 explicitly.
umask 022

SELF="$(readlink -f "${BASH_SOURCE[0]}")"
# shellcheck source=lib/ui.sh
. "$(dirname "$SELF")/lib/ui.sh"

CONF="${SC_CONF:-/etc/systemcraft/vm.conf}"
[ -f "$CONF" ] && . "$CONF"
BASE="${SC_BASE:-/srv/systemcraft/native}"
PORT="${SC_PORT:-8080}"
APP_USER="${SC_APP_USER:-systemcraft}"
SITE="${SC_SITE:-}" # the public host name behind Caddy; empty on a VPN-only VM
ENV_FILE="${SC_ENV_FILE:-/etc/systemcraft/app.env}"
PG_BIN="${SC_PG_BIN:-/usr/lib/postgresql/16/bin}"
DB_UNIT="${SC_DB_UNIT:-postgresql@16-main}"
DB_LOG="${SC_DB_LOG:-/var/log/postgresql/postgresql-16-main.log}"
UNIT_DIR="${SC_UNIT_DIR:-/etc/systemd/system}"
TC="$BASE/toolchain"
REL="$BASE/releases"
CUR="$BASE/current"
BACKUPS="$BASE/backups"
APP_UNIT=systemcraft-app
REGISTRY="https://registry.npmjs.org/"
URL="http://127.0.0.1:$PORT"
KEEP_DAYS=7

die() { ui_fail "$@"; }

tc_env() {
  export PATH="$TC/node/bin:$TC/pnpm/bin:$PATH"
  export npm_config_userconfig="$TC/npmrc" npm_config_registry="$REGISTRY" pnpm_config_registry="$REGISTRY"
  export npm_config_cache="$TC/npm-cache" pnpm_config_store_dir="$TC/pnpm-store"
  export pnpm_config_cache_dir="$TC/pnpm-cache" pnpm_config_state_dir="$TC/pnpm-state"
  export PNPM_HOME="$TC/pnpm-home" TURBO_TELEMETRY_DISABLED=1 CI=true
}

installed() {
  [ -d "$BASE" ] && sudo test -f "$ENV_FILE" ||
    die "This VM is not set up yet." "Run setup-installation.sh once (SETUP-GUIDE §6.2)"
}

lock() { # one deploy, backup or restore at a time
  exec 9>"$BASE/.lock"
  flock -n 9 || die "Another systemcraft command is running." "Wait for it to finish, then try again"
}

# with_env <dir> <command...>: runs the command in <dir> with app.env (read through sudo) exported.
with_env() {
  local dir="$1"
  shift
  local envs
  envs="$(sudo cat "$ENV_FILE")" || die "Cannot read $ENV_FILE."
  (cd "$dir" && set -a && eval "$envs" && { [ ! -f "$CUR/.build.env" ] || . "$CUR/.build.env"; } &&
    { [ -z "${RELEASE:-}" ] || [ ! -f "$RELEASE/.build.env" ] || . "$RELEASE/.build.env"; } && set +a && "$@")
}

newest_zip() { ls -1t "$HOME"/systemcraft-*.zip 2>/dev/null | head -n 1 || true; }

unpack() {
  local zip="$1" tmp full
  unzip -tq "$zip" >/dev/null 2>&1 || die "$zip is damaged or not a zip." "Copy it to the VM again"
  tmp="$(mktemp -d "$REL/.unpack.XXXXXX")"
  unzip -q "$zip" -d "$tmp"
  [ -f "$tmp/package.json" ] && [ -f "$tmp/pnpm-lock.yaml" ] && [ -f "$tmp/scripts/systemcraft-vm.sh" ] || {
    rm -rf "$tmp"
    die "$zip is not a SystemCraft zip." "Make it on the laptop with ./scripts/make-zip.sh"
  }
  full="$(sed -n 's/^commit=//p' "$tmp/SOURCE_VERSION" 2>/dev/null | head -n 1)"
  [ -n "$full" ] || full="zip-$(sha256sum "$zip" | cut -c1-40)"
  SHA="${full:0:12}"
  RELEASE="$REL/$SHA"
  if [ -f "$RELEASE/.built" ]; then
    rm -rf "$tmp"
    ui_ok "Commit $SHA is already built; reusing it"
  else
    rm -rf "$RELEASE"
    mv "$tmp" "$RELEASE"
    printf 'BUILD_SHA=%s\nBUILD_TIME=%s\n' "$full" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >"$RELEASE/.build.env"
    ui_ok "Unpacked commit $SHA"
  fi
  # mktemp -d makes the folder 700; the app runs as the service user, which must be able to enter it.
  chmod 755 "$RELEASE"
}

toolchain() {
  local major pnpm_ver base sums line file tmp arch
  case "$(uname -m)" in
    x86_64) arch=x64 ;;
    aarch64) arch=arm64 ;;
    *) die "No Node build is used for $(uname -m)." ;;
  esac
  major="$(tr -d '[:space:]v' <"$RELEASE/.nvmrc")"
  pnpm_ver="$(sed -n 's/.*"packageManager": *"pnpm@\([^"]*\)".*/\1/p' "$RELEASE/package.json")"
  mkdir -p "$TC"
  if [ -x "$TC/node/bin/node" ] && [ "$("$TC/node/bin/node" -p 'process.versions.node.split(".")[0]')" = "$major" ]; then
    ui_ok "Node $("$TC/node/bin/node" --version)"
  else
    base="https://nodejs.org/dist/latest-v${major}.x"
    sums="$(curl -fsSL --retry 2 "$base/SHASUMS256.txt")" || die "Cannot download $base/SHASUMS256.txt"
    line="$(printf '%s\n' "$sums" | grep -E " node-v[0-9.]+-linux-$arch\.tar\.gz$" | head -n 1 || true)"
    [ -n "$line" ] || die "No Node $major build for linux-$arch on nodejs.org."
    file="${line##* }"
    tmp="$(mktemp -d "$TC/.node.XXXXXX")"
    curl -fsSL --retry 2 -o "$tmp/$file" "$base/$file" || die "Cannot download $file"
    printf '%s  %s\n' "${line%% *}" "$tmp/$file" | sha256sum -c --quiet - || die "Checksum mismatch for $file"
    tar -xzf "$tmp/$file" -C "$tmp"
    rm -rf "$TC/node"
    mv "$tmp/${file%.tar.gz}" "$TC/node"
    rm -rf "$tmp"
    ui_ok "Installed Node $("$TC/node/bin/node" --version) (SHA-256 verified)"
  fi
  printf 'registry=%s\n' "$REGISTRY" >"$TC/npmrc"
  tc_env
  if [ "$(pnpm --version 2>/dev/null || true)" = "$pnpm_ver" ]; then
    ui_ok "pnpm $pnpm_ver"
  else
    npm install --global --prefix "$TC/pnpm" --no-audit --no-fund --loglevel=error "pnpm@$pnpm_ver" ||
      die "Could not install pnpm $pnpm_ver from $REGISTRY"
    ui_ok "Installed pnpm $pnpm_ver"
  fi
}

build() {
  tc_env
  if [ -f "$RELEASE/.built" ]; then
    ui_ok "Already built"
    return
  fi
  (cd "$RELEASE" && pnpm install --frozen-lockfile) || die "pnpm install failed (see above)."
  (cd "$RELEASE" && pnpm build) || die "pnpm build failed (see above)."
  [ -f "$RELEASE/frontend/dist/index.html" ] && [ -f "$RELEASE/backend/dist/main.js" ] ||
    die "The build finished but backend/dist or frontend/dist is missing."
  touch "$RELEASE/.built"
  ui_ok "Built the server and the web app"
}

check_config() {
  with_env "$RELEASE/backend" "$TC/node/bin/node" dist/main.js --check-config >/dev/null ||
    die "The server rejected its configuration (rule names above, never values)." "Fix $ENV_FILE (sudo) and deploy again"
  ui_ok "Configuration accepted (--check-config)"
}

app_unit() { # (re)writes the app's systemd unit; reloads systemd only when it changed
  local tmp
  tmp="$(mktemp)"
  cat >"$tmp" <<EOF
# Written by systemcraft deploy (scripts/systemcraft-vm.sh); edits are overwritten on the next deploy.
[Unit]
Description=SystemCraft (port $PORT)
Wants=$DB_UNIT.service
After=network-online.target $DB_UNIT.service

[Service]
Type=simple
User=$APP_USER
WorkingDirectory=$CUR/backend
EnvironmentFile=$ENV_FILE
EnvironmentFile=$CUR/.build.env
ExecStart=$TC/node/bin/node dist/main.js
Restart=on-failure
RestartSec=5
TimeoutStopSec=20
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ProtectHome=true

[Install]
WantedBy=multi-user.target
EOF
  if sudo cmp -s "$tmp" "$UNIT_DIR/$APP_UNIT.service"; then
    rm -f "$tmp"
    return
  fi
  sudo install -m 644 "$tmp" "$UNIT_DIR/$APP_UNIT.service"
  rm -f "$tmp"
  sudo systemctl daemon-reload
  sudo systemctl enable "$APP_UNIT" >/dev/null 2>&1
  ui_ok "systemd service $APP_UNIT updated (starts at boot)"
}

db_up() {
  sudo systemctl start "$DB_UNIT"
  local i
  for i in $(seq 1 30); do
    with_env "$BASE" bash -c '"$1/pg_isready" -q -d "$DATABASE_URL"' _ "$PG_BIN" && return 0
    sleep 1
  done
  die "PostgreSQL is not accepting connections." "systemcraft logs db"
}

# The tables force row-level security (0002_tenancy), so even their owner, the app's role, cannot read
# every row. Backups and restores run as the PostgreSQL superuser over the local socket, which bypasses
# RLS; the dump still names `systemcraft` as the owner, so a restore hands the tables back to that role.
as_postgres() { # as_postgres <program> <args...>: with --port and --dbname from DATABASE_URL
  local program="$1"
  shift
  with_env / bash -c 'port=${DATABASE_URL##*:}; port=${port%%/*}; db=${DATABASE_URL##*/}; db=${db%%\?*}
    p="$1"; shift; exec sudo -u postgres "$p" --port="$port" --dbname="$db" "$@"' _ "$PG_BIN/$program" "$@"
}

do_backup() {
  local f
  mkdir -p "$BACKUPS"
  f="$BACKUPS/systemcraft-$(date -u +%Y%m%dT%H%M%SZ).dump"
  # Written by this user (the redirect), so the file is ours, mode 600, never the postgres user's.
  (umask 077 && as_postgres pg_dump --format=custom >"$f.partial") || {
    rm -f "$f.partial"
    die "Backup failed (pg_dump, see above)."
  }
  mv "$f.partial" "$f"
  "$PG_BIN/pg_restore" --list "$f" >/dev/null || die "The backup $f cannot be read back."
  find "$BACKUPS" -name 'systemcraft-*.dump' -mtime +"$KEEP_DAYS" -delete
  ui_ok "Backup $f ($(du -h "$f" | cut -f1))"
}

migrate() {
  with_env "$RELEASE/backend" "$TC/node/bin/node" dist/core/migrate.js ||
    die "Migrations failed; the running release was not changed." \
      "The backup above is the state before migrating: systemcraft restore <file>"
  ui_ok "Migrations applied"
}

# Who may create an account: the platform setting auth.signup (D-46). There is no administrator screen yet, so it
# is written here, in the shape modules/admin writes it; the running server hears the notification at once.
set_signup() { # set_signup <gate> [keep]: `keep` leaves a gate somebody already chose
  local change='UPDATE SET value = EXCLUDED.value, version = platform_settings.version + 1, updated_by = NULL, updated_at = now()'
  [ "${2:-}" != keep ] || change=NOTHING
  printf '%s\n' \
    "INSERT INTO platform_settings (key, value) VALUES ('auth.signup', '\"$1\"') ON CONFLICT (key) DO $change;" \
    "SELECT pg_notify('settings_changed', 'platform');" |
    as_postgres psql -v ON_ERROR_STOP=1 -q -o /dev/null || die "Could not change who may sign up."
}

cmd_signup() {
  local gate
  case "${1:-}" in
    open) gate=open ;;
    code) gate=invite_or_code ;;
    invite) gate=invite_only ;;
    *) die "Usage: systemcraft signup open | code | invite" ;;
  esac
  installed
  db_up
  set_signup "$gate"
  case "$gate" in
    open) ui_ok "Anyone who can open the site may create an account" ;;
    invite_or_code) ui_ok "Sign-up needs an invitation link or the team access code (systemcraft code)" ;;
    invite_only) ui_ok "Sign-up needs an invitation link from a workspace" ;;
  esac
}

wait_ready() {
  local i
  for i in $(seq 1 60); do
    curl -fsS -o /dev/null "$URL/readyz" 2>/dev/null && return 0
    sleep 1
  done
  return 1
}

activate() { # $1 = release dir: points current at it, restarts the app, waits for /readyz
  ln -sfn "$1" "$CUR.new"
  mv -T "$CUR.new" "$CUR"
  sudo systemctl restart "$APP_UNIT"
  wait_ready
}

prune() { # keeps the current and previous release and one more
  local keep_cur keep_prev d n=0
  keep_cur="$(readlink "$CUR" 2>/dev/null || true)"
  keep_prev="$(cat "$BASE/previous" 2>/dev/null || true)"
  for d in $(ls -1dt "$REL"/*/ 2>/dev/null); do
    d="${d%/}"
    [ "$d" = "$keep_cur" ] || [ "$d" = "$keep_prev" ] && continue
    n=$((n + 1))
    [ "$n" -gt 1 ] && rm -rf "$d"
  done
  find "$HOME" -maxdepth 1 -name 'systemcraft-*.zip' -mtime +"$KEEP_DAYS" -delete 2>/dev/null || true
}

refresh_command() { # installs this release's systemcraft command (atomic rename; the running copy is unaffected)
  local bin="$BASE/bin"
  mkdir -p "$bin/lib"
  install -m 755 "$RELEASE/scripts/systemcraft-vm.sh" "$bin/.systemcraft.new" && mv -f "$bin/.systemcraft.new" "$bin/systemcraft"
  install -m 644 "$RELEASE/scripts/lib/ui.sh" "$bin/lib/.ui.sh.new" && mv -f "$bin/lib/.ui.sh.new" "$bin/lib/ui.sh"
  install -m 755 "$RELEASE/scripts/setup-installation.sh" "$bin/.setup.new" && mv -f "$bin/.setup.new" "$bin/setup-installation.sh"
}

vm_ip() {
  hostname -I 2>/dev/null | awk '{print $1}' || true
}

# ── AI settings (D-50) ──────────────────────────────────────────────────────────────────────────────
# Values reach the root-only app.env through stdin, never the command line, and are never printed.

env_has() { sudo grep -q "^$1=" "$ENV_FILE"; }

# env_put NAME: replaces (or adds) NAME with the value read from stdin; NAME alone, no value, removes it.
env_put() {
  sudo sh -c 'umask 077 && { grep -v "^$1=" "$2" || true; IFS= read -r v && [ -n "$v" ] && printf "%s=%s\n" "$1" "$v"; true; } >"$2.new" && mv -f "$2.new" "$2"' _ "$1" "$ENV_FILE"
}

# Someone at the keyboard (a deploy over plain ssh without -t, or from a script, never asks).
interactive() { [ -t 0 ]; }

valid_origin() { printf '%s' "$1" | grep -Eq '^https://[A-Za-z0-9.-]+(:[0-9]+)?$'; }

CREST_SKIPPED='# CREST_GATEWAY_URL skipped at deploy; add it with: systemcraft crest <origin>'

# Every deploy: a key-encryption key for stored AI keys if there is none (keys sealed before it stay readable),
# and, once, the Crest gateway's origin when someone is at the keyboard.
ensure_settings() {
  if ! env_has PROVIDER_KEYS_KEK; then
    openssl rand -base64 32 | env_put PROVIDER_KEYS_KEK
    ui_ok "Generated PROVIDER_KEYS_KEK (encrypts the AI keys workspaces save)"
  fi
  if env_has CREST_GATEWAY_URL || sudo grep -qF "$CREST_SKIPPED" "$ENV_FILE"; then return 0; fi
  if ! interactive; then
    ui_info "Crest gateway not set; to offer it: systemcraft crest <origin>"
    return 0
  fi
  local origin
  printf '  Crest gateway origin from the invitation (https://host, no path), or Enter to skip: '
  IFS= read -r origin || origin=''
  origin="${origin%/}"
  if [ -z "$origin" ]; then
    printf '%s\n' "$CREST_SKIPPED" | sudo sh -c 'cat >>"$1"' _ "$ENV_FILE"
    ui_info "Skipped; workspaces can use OpenAI keys. Later: systemcraft crest <origin>"
  elif valid_origin "$origin"; then
    printf '%s\n' "$origin" | env_put CREST_GATEWAY_URL
    ui_ok "Crest LLM gateway offered to workspaces"
  else
    ui_warn "Not an https origin (https://host, no path); skipped. Later: systemcraft crest <origin>"
  fi
}

cmd_crest() {
  local origin="${1:-}"
  installed
  [ -n "$origin" ] || die "Usage: systemcraft crest <https://origin> | off"
  if [ "$origin" = off ]; then
    printf '' | env_put CREST_GATEWAY_URL
    ui_ok "Crest gateway removed; workspaces can still use OpenAI keys"
  else
    origin="${origin%/}"
    valid_origin "$origin" || die "Give the origin only: https://host (no path, no /v1)."
    printf '%s\n' "$origin" | env_put CREST_GATEWAY_URL
    sudo sed -i "\|^$CREST_SKIPPED\$|d" "$ENV_FILE"
    ui_ok "Crest LLM gateway offered to workspaces"
  fi
  sudo systemctl restart "$APP_UNIT"
  wait_ready && ui_ok "Ready on $URL" || die "Not ready after the change." "systemcraft logs app"
}

# Free reachability checks: GET /v1/models with no key answers 401 when the provider is reachable.
probe() { # probe <label> <url> [curl args...]
  local label="$1" url="$2" code rc
  shift 2
  code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 "$@" "$url" 2>/dev/null)" && rc=0 || rc=$?
  case "$rc:$code" in
    0:401 | 0:403 | 0:200) ui_ok "$label reachable (HTTP $code without a key, as expected)" ;;
    6:*) ui_error "$label: name not found (DNS). For Crest, add the gateway's host mapping from the SOP to /etc/hosts" ;;
    7:*) ui_error "$label: connection refused or blocked. Check the VPN (Crest) or the firewall (OpenAI)" ;;
    28:*) ui_error "$label: no answer in 10 s. Check the VPN, firewall or proxy" ;;
    35:* | 51:* | 58:* | 60:*) ui_error "$label: certificate not trusted. If a proxy inspects TLS, set PROVIDER_CA_BUNDLE in $ENV_FILE to its root CA" ;;
    *) ui_warn "$label: unexpected answer (curl $rc, HTTP $code)" ;;
  esac
}

cmd_ai_check() {
  installed
  local crest ca
  ca="$CUR/infra/certs/crest-gateway-ca.pem"
  probe "OpenAI" "https://api.openai.com/v1/models"
  crest="$(sudo sed -n 's/^CREST_GATEWAY_URL=//p' "$ENV_FILE" | tail -n 1)"
  if [ -z "$crest" ]; then
    ui_info "Crest gateway: not set (systemcraft crest <origin>)"
  elif [ -f "$ca" ]; then
    probe "Crest gateway" "$crest/v1/models" --cacert "$ca"
  else
    probe "Crest gateway" "$crest/v1/models"
  fi
}

cmd_deploy() {
  local zip="${1:-}" prev
  UI_TOTAL=7
  ui_banner "Deploy" "$BASE on port $PORT"
  installed
  lock
  if [ -z "$zip" ]; then
    zip="$(newest_zip)"
    [ -n "$zip" ] || die "No ~/systemcraft-*.zip found." "Copy the zip from ./scripts/make-zip.sh to $HOME, or pass its path"
  fi
  [ -f "$zip" ] || die "No zip at $zip."
  zip="$(readlink -f "$zip")"
  ui_step "Unpacking $(basename "$zip")"
  mkdir -p "$REL"
  unpack "$zip"
  # The deploy steps come from the zip being deployed, so a fix to them applies to this very deploy even
  # when the installed command is older (it is replaced only after a successful deploy).
  if [ -z "${SC_DEPLOY_FROM_ZIP:-}" ] && ! cmp -s "$RELEASE/scripts/systemcraft-vm.sh" "$SELF"; then
    local steps
    steps="$(mktemp -d)"
    cp "$RELEASE/scripts/systemcraft-vm.sh" "$steps/"
    cp -R "$RELEASE/scripts/lib" "$steps/"
    ui_info "Using the deploy steps from this zip"
    exec env SC_DEPLOY_FROM_ZIP=1 bash "$steps/systemcraft-vm.sh" deploy "$zip"
  fi
  ui_step "Node and pnpm (nodejs.org, registry.npmjs.org)"
  toolchain
  ui_step "Installing packages and building (a few minutes the first time)"
  build
  ensure_settings
  check_config
  ui_step "Backup before migrating"
  db_up
  do_backup
  ui_step "Migrations"
  migrate
  # On a public site, before the app first starts: nobody signs up without an invitation or the team code.
  [ -z "$SITE" ] || set_signup invite_or_code keep
  ui_step "Starting commit $SHA"
  app_unit
  prev="$(readlink "$CUR" 2>/dev/null || true)"
  if activate "$RELEASE"; then
    [ -n "$prev" ] && [ "$prev" != "$RELEASE" ] && echo "$prev" >"$BASE/previous"
    ui_ok "Ready on $URL"
  elif [ -n "$prev" ] && [ "$prev" != "$RELEASE" ] && [ -d "$prev" ]; then
    ui_error "Commit $SHA did not become ready; rolling back to $(basename "$prev")"
    sudo journalctl -u "$APP_UNIT" -n 30 --no-pager >&2 || true
    activate "$prev" || die "The previous release is not ready either." "systemcraft logs app"
    die "Deploy failed; $(basename "$prev") is running again." \
      "Migrations are not undone; if the schema changed, restore the backup above" "systemcraft logs app"
  else
    die "The app did not become ready on $URL/readyz." "systemcraft logs app"
  fi
  ui_step "Health check"
  bash "$RELEASE/scripts/health-check.sh" "$URL" || die "Health check failed." "systemcraft logs app"
  refresh_command
  prune
  if [ -z "$SITE" ]; then
    ui_box "Deployed $SHA" "Open http://$(vm_ip):$PORT from the VPN and create an account (email and password)"
    return
  fi
  public_check || true
  ui_box "Deployed $SHA" "Open https://$SITE and create an account" "The team access code for sign-up: systemcraft code"
}

public_check() { # the whole way in: name, network rules, certificate, Caddy and the app
  local i
  for i in 1 2 3 4 5 6; do
    curl -fsS -o /dev/null --max-time 10 "https://$SITE/readyz" 2>/dev/null && ui_ok "https://$SITE answers" && return 0
    [ "$i" = 6 ] || sleep 5
  done
  ui_warn "https://$SITE does not answer yet: check that the name points at this VM and that 80 and 443 are open (sudo journalctl -u caddy -n 50)"
  return 1
}

cmd_status() {
  local s
  for s in "$DB_UNIT" "$APP_UNIT"; do
    if systemctl is-active --quiet "$s"; then ui_ok "$s running"; else ui_warn "$s $(systemctl is-active "$s" 2>/dev/null || true)"; fi
  done
  ui_info "Release $(basename "$(readlink "$CUR" 2>/dev/null || echo none)"), previous $(basename "$(cat "$BASE/previous" 2>/dev/null || echo none)")"
  ui_info "Latest backup: $(ls -1t "$BACKUPS"/systemcraft-*.dump 2>/dev/null | head -n 1 || echo none)"
  [ -f "$CUR/scripts/health-check.sh" ] && bash "$CUR/scripts/health-check.sh" "$URL"
  [ -z "$SITE" ] || public_check
}

admin_sql() { # runs the statements on stdin as the superuser, outside the systemcraft database
  { echo "SET client_min_messages = warning;" && cat; } |
    as_postgres psql --dbname=postgres -X -q -v ON_ERROR_STOP=1 -o /dev/null
}

swap_db() { # swap_db <new> <kept>: <new> becomes the live database, the live one is kept as <kept>
  printf '%s\n' \
    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname IN ('systemcraft', '$1');" \
    "BEGIN;" \
    "ALTER DATABASE systemcraft RENAME TO $2;" \
    "ALTER DATABASE $1 RENAME TO systemcraft;" \
    "COMMIT;" | admin_sql
}

# The dump goes into a new database, which replaces the live one only when it is complete. `pg_restore --clean`
# into the live one cannot work: the job queue's tables are partitioned, and PostgreSQL refuses to drop a
# partition's inherited constraint, which left the data half replaced.
cmd_restore() {
  local dump="${1:-}" yes="${2:-}"
  [ -n "$dump" ] && [ -f "$dump" ] || die "Usage: systemcraft restore <file.dump>" "Backups: ls -lt $BACKUPS"
  dump="$(readlink -f "$dump")"
  "$PG_BIN/pg_restore" --list "$dump" >/dev/null || die "$dump is not a readable pg_dump file."
  if [ "$yes" != "--yes" ]; then
    printf '  This replaces all SystemCraft data with %s. Type yes to continue: ' "$(basename "$dump")"
    read -r answer
    [ "$answer" = yes ] || die "Cancelled; nothing changed."
  fi
  lock
  db_up
  do_backup
  printf '%s\n' \
    "DROP DATABASE IF EXISTS systemcraft_restore;" \
    "DROP DATABASE IF EXISTS systemcraft_replaced;" \
    "CREATE DATABASE systemcraft_restore OWNER systemcraft ENCODING 'UTF8' LOCALE 'C.UTF-8' TEMPLATE template0;" \
    "REVOKE ALL ON DATABASE systemcraft_restore FROM PUBLIC;" | admin_sql ||
    die "Could not create the database to restore into; nothing changed."
  as_postgres pg_restore --dbname=systemcraft_restore --exit-on-error <"$dump" || {
    echo "DROP DATABASE IF EXISTS systemcraft_restore;" | admin_sql || true
    die "pg_restore failed; nothing changed and the app is still running."
  }
  sudo systemctl stop "$APP_UNIT"
  swap_db systemcraft_restore systemcraft_replaced || {
    sudo systemctl start "$APP_UNIT"
    die "Could not switch to the restored database; the app runs on the data from before."
  }
  sudo systemctl start "$APP_UNIT"
  wait_ready || {
    sudo systemctl stop "$APP_UNIT"
    swap_db systemcraft_replaced systemcraft_restore || die "Not ready, and could not switch back." "systemcraft logs db"
    sudo systemctl start "$APP_UNIT"
    die "The app was not ready on the restored data, so it runs on the data from before." \
      "A backup from before a schema change needs its own release: systemcraft rollback, then restore"
  }
  echo "DROP DATABASE IF EXISTS systemcraft_replaced;" | admin_sql || ui_warn "The replaced database systemcraft_replaced is still there"
  ui_ok "Restored $(basename "$dump"); the app is ready"
}

cmd_rollback() {
  local prev cur
  prev="$(cat "$BASE/previous" 2>/dev/null || true)"
  cur="$(readlink "$CUR" 2>/dev/null || true)"
  [ -n "$prev" ] && [ -d "$prev" ] || die "No previous release to go back to."
  lock
  ui_warn "Migrations are not undone; if the schema changed, restore a backup from $BACKUPS"
  activate "$prev" || die "$(basename "$prev") did not become ready." "systemcraft logs app"
  [ -n "$cur" ] && echo "$cur" >"$BASE/previous"
  ui_ok "Running $(basename "$prev") (previous is now $(basename "$cur"))"
}

case "${1:-}" in
  deploy) shift && cmd_deploy "$@" ;;
  status) cmd_status ;;
  logs)
    follow=0
    for a in "${@:2}"; do [ "$a" = -f ] && follow=1; done
    if [ "${2:-app}" = db ]; then
      if [ "$follow" = 1 ]; then sudo tail -n 100 -f "$DB_LOG"; else sudo tail -n 200 "$DB_LOG"; fi
    elif [ "$follow" = 1 ]; then
      sudo journalctl -u "$APP_UNIT" -n 100 -f
    else
      sudo journalctl -u "$APP_UNIT" -n 200 --no-pager
    fi
    ;;
  code) sudo sed -n 's/^APP_ACCESS_CODE=//p' "$ENV_FILE" ;;
  signup) shift && cmd_signup "$@" ;;
  backup)
    installed
    lock
    db_up
    do_backup
    ;;
  restore) shift && cmd_restore "$@" ;;
  rollback) cmd_rollback ;;
  releases)
    for d in $(ls -1dt "$REL"/*/ 2>/dev/null); do
      d="${d%/}"
      mark=''
      [ "$d" = "$(readlink "$CUR" 2>/dev/null)" ] && mark=' (current)'
      [ "$d" = "$(cat "$BASE/previous" 2>/dev/null)" ] && mark=' (previous)'
      printf '  %s  %s%s\n' "$(basename "$d")" "$(sed -n 's/^BUILD_TIME=//p' "$d/.build.env" 2>/dev/null)" "$mark"
    done
    ;;
  restart | start)
    sudo systemctl start "$DB_UNIT"
    sudo systemctl "$1" "$APP_UNIT"
    wait_ready && ui_ok "Ready on $URL" || die "Not ready." "systemcraft logs app"
    ;;
  stop) sudo systemctl stop "$APP_UNIT" && ui_ok "Stopped the app (PostgreSQL and data kept)" ;;
  crest) shift && cmd_crest "$@" ;;
  ai-check) cmd_ai_check ;;
  *) sed -n '2,16p' "$SELF" | sed 's/^# \{0,1\}//' ;;
esac
