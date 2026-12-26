#!/usr/bin/env bash
# One-time setup of the SystemCraft preview on an Ubuntu VM, natively without Docker (D-45, SETUP-GUIDE §6).
# Run it on the VM as the deploy user (not root; it uses sudo), from the scripts/ folder of a make-zip.sh zip:
#
#   unzip -o ~/systemcraft-<commit>.zip 'scripts/*' -d ~/systemcraft-setup
#   bash ~/systemcraft-setup/scripts/setup-installation.sh [zip]     zip defaults to the newest ~/systemcraft-*.zip
#
# It checks the machine and the download sources, installs PostgreSQL 16 from the PostgreSQL apt
# repository (signing key fingerprint checked), creates the service user, folders, generated secrets and
# the database role, opens the app port in ufw, installs the `systemcraft` command and a nightly backup
# timer, then deploys the zip. Safe to run again: it keeps existing secrets and data.
set -euo pipefail
# Releases and the toolchain must stay readable by the service user even when the login umask is 027 or
# 077; secrets, backups and dumps get 600/700 explicitly.
umask 022
# Ubuntu always has C.UTF-8; a login locale such as en_US.UTF-8 may not be generated, and PostgreSQL's
# cluster tools (Perl) refuse to run with an invalid locale. sudo passes LC_ALL on.
export LC_ALL=C.UTF-8 LANG=C.UTF-8
unset LANGUAGE

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
UI_TOTAL=9
# shellcheck source=lib/ui.sh
. "$HERE/lib/ui.sh"

BASE="${SC_BASE:-/srv/systemcraft/native}"
PORT="${SC_PORT:-8080}"
APP_USER="${SC_APP_USER:-systemcraft}"
ETC="${SC_ETC:-/etc/systemcraft}"
ENV_FILE="$ETC/app.env"
UNIT_DIR="${SC_UNIT_DIR:-/etc/systemd/system}"
PG_MAJOR=16
PGDG_KEY_URL="https://www.postgresql.org/media/keys/ACCC4CF8.asc"
PGDG_KEY_FPR="B97B0AFCAA1A47F044F244A07FCC7D46ACCC4CF8"
PGDG_KEY="/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc"
ME="$(id -un)"

die() { ui_fail "$@"; }

check_machine() {
  [ "$(uname -s)" = Linux ] || die "Run this on the Linux VM, not on the laptop."
  [ "$(uname -m)" = x86_64 ] || die "Expected an x86_64 VM, found $(uname -m)."
  [ "$(id -u)" != 0 ] || die "Run it as your normal user, not root; it uses sudo where needed."
  . /etc/os-release
  [ "${ID:-}" = ubuntu ] || die "Expected Ubuntu, found ${PRETTY_NAME:-unknown}."
  CODENAME="${VERSION_CODENAME:?}"
  local t
  for t in curl tar unzip sha256sum openssl gpg flock systemctl apt-get; do
    command -v "$t" >/dev/null || die "$t is required but missing." "sudo apt-get install -y curl tar unzip openssl gnupg util-linux"
  done
  sudo -n true 2>/dev/null || die "Passwordless sudo is needed (apt, /srv, /etc and systemd)."
  [ "$(df -Pk / | awk 'NR == 2 {print $4}')" -ge 5242880 ] || die "Less than 5 GB free on /."
  ui_ok "$PRETTY_NAME, x86_64, sudo, $(df -Ph / | awk 'NR == 2 {print $4}') free"
  if [ "$(timedatectl show -p NTPSynchronized --value 2>/dev/null || echo unknown)" = yes ]; then
    ui_ok "Clock synchronised"
  else
    ui_warn "The clock is not NTP-synchronised; HTTPS downloads fail if it drifts by minutes"
  fi
  local url
  for url in https://nodejs.org/dist/ https://registry.npmjs.org/pnpm https://apt.postgresql.org/pub/repos/apt/ "$PGDG_KEY_URL"; do
    curl -fsS -o /dev/null --max-time 15 -r 0-0 "$url" ||
      die "Cannot reach $url." "The VM needs nodejs.org, registry.npmjs.org and apt.postgresql.org (run dist/vm-diagnose.sh)"
  done
  ui_ok "nodejs.org, registry.npmjs.org and apt.postgresql.org reachable"
}

find_zip() {
  ZIP="${1:-}"
  [ -n "$ZIP" ] || ZIP="$(ls -1t "$HOME"/systemcraft-*.zip 2>/dev/null | head -n 1 || true)"
  [ -n "$ZIP" ] && [ -f "$ZIP" ] || die "No zip to deploy." "Copy the zip from ./scripts/make-zip.sh to $HOME, or pass its path"
  ZIP="$(readlink -f "$ZIP")"
  ui_ok "Will deploy $ZIP"
}

install_postgres() {
  local tmp fpr list="/etc/apt/sources.list.d/pgdg.list"
  if [ ! -f "$PGDG_KEY" ]; then
    tmp="$(mktemp)"
    curl -fsSL --retry 2 -o "$tmp" "$PGDG_KEY_URL" || die "Cannot download the PostgreSQL signing key."
    fpr="$(gpg --show-keys --with-colons "$tmp" 2>/dev/null | awk -F: '$1 == "fpr" {print $10; exit}')"
    [ "$fpr" = "$PGDG_KEY_FPR" ] || {
      rm -f "$tmp"
      die "The PostgreSQL signing key has an unexpected fingerprint ($fpr)." "Expected $PGDG_KEY_FPR; do not continue"
    }
    sudo install -d -m 755 "$(dirname "$PGDG_KEY")"
    sudo install -m 644 "$tmp" "$PGDG_KEY"
    rm -f "$tmp"
    ui_ok "PostgreSQL signing key installed (fingerprint checked)"
  fi
  echo "deb [signed-by=$PGDG_KEY] https://apt.postgresql.org/pub/repos/apt $CODENAME-pgdg main" | sudo tee "$list.new" >/dev/null
  sudo mv "$list.new" "$list"
  if dpkg -s "postgresql-$PG_MAJOR" >/dev/null 2>&1; then
    ui_ok "postgresql-$PG_MAJOR already installed"
  else
    ui_spin "apt-get update" sudo apt-get update -q || die "apt-get update failed."
    ui_spin "Installing postgresql-$PG_MAJOR" sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -q "postgresql-$PG_MAJOR" ||
      die "Could not install postgresql-$PG_MAJOR."
  fi
  if ! pg_lsclusters -h 2>/dev/null | awk -v v="$PG_MAJOR" '$1 == v && $2 == "main"' | grep -q .; then
    sudo LC_ALL=C.UTF-8 pg_createcluster --locale C.UTF-8 "$PG_MAJOR" main >/dev/null || die "Could not create the PostgreSQL $PG_MAJOR cluster."
  fi
  PG_PORT="$(pg_lsclusters -h | awk -v v="$PG_MAJOR" '$1 == v && $2 == "main" {print $3}')"
  sudo systemctl enable --now "postgresql@$PG_MAJOR-main" >/dev/null 2>&1
  local listen
  listen="$(cd / && sudo -u postgres psql -p "$PG_PORT" -Atqc 'SHOW listen_addresses' 2>/dev/null || true)"
  [ "$listen" = localhost ] || [ "$listen" = 127.0.0.1 ] ||
    die "PostgreSQL listens on '$listen', not only on this machine." "Set listen_addresses = 'localhost' in /etc/postgresql/$PG_MAJOR/main/postgresql.conf"
  ui_ok "PostgreSQL $PG_MAJOR running on 127.0.0.1:$PG_PORT (started at boot)"
}

service_user() {
  if id "$APP_USER" >/dev/null 2>&1; then
    ui_ok "Service user $APP_USER exists"
  else
    sudo useradd --system --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "$APP_USER"
    ui_ok "Created the service user $APP_USER (no login, no home)"
  fi
}

folders() {
  sudo install -d -o "$ME" -g "$ME" -m 755 "$BASE"
  mkdir -p "$BASE/releases" "$BASE/toolchain" "$BASE/bin/lib"
  install -d -m 700 "$BASE/backups"
  sudo install -d -o root -g root -m 755 "$ETC"
  ui_ok "$BASE (releases, toolchain, backups mode 700) and $ETC"
}

secrets() {
  if sudo test -f "$ENV_FILE"; then
    ui_ok "Keeping the existing $ENV_FILE"
  else
    local tmp
    tmp="$(mktemp)"
    chmod 600 "$tmp"
    cat >"$tmp" <<EOF
# SystemCraft preview on this VM (scripts/setup-installation.sh). Root only, mode 600: never print or copy it.
APP_ENV=preview
ROLE=all
NODE_ENV=production
HOST=0.0.0.0
PORT=$PORT
HOST_ID=preview
LOG_LEVEL=info
LLM_TRANSPORT=fixture
REVIEW_AUTORUN=true
# No proxy in front: rate limits use the connecting address, never X-Forwarded-For.
TRUST_PROXY=false
APP_ACCESS_CODE=$(openssl rand -hex 16)
SESSION_SECRET=$(openssl rand -base64 32)
# Encrypts the AI provider keys workspaces save (D-50).
PROVIDER_KEYS_KEK=$(openssl rand -base64 32)
DATABASE_URL=postgres://systemcraft:$(openssl rand -hex 24)@127.0.0.1:$PG_PORT/systemcraft
EOF
    sudo install -o root -g root -m 600 "$tmp" "$ENV_FILE"
    rm -f "$tmp"
    ui_ok "Generated $ENV_FILE (team code, session secret, database password; root only, mode 600)"
  fi
  # The role's password always follows app.env, so a regenerated file never locks the app out.
  # The SQL goes through stdin, never the command line, so the password is not visible in ps.
  local pw
  pw="$(sudo sed -n 's|^DATABASE_URL=postgres://systemcraft:\([0-9a-f]*\)@.*|\1|p' "$ENV_FILE")"
  [ -n "$pw" ] || die "DATABASE_URL in $ENV_FILE is not the generated form." "Fix it, or delete the file and run this again"
  printf '%s\n' \
    "SELECT format('CREATE ROLE systemcraft LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE') WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'systemcraft') \\gexec" \
    "ALTER ROLE systemcraft PASSWORD '$pw';" \
    "SELECT 'CREATE DATABASE systemcraft OWNER systemcraft ENCODING ''UTF8'' LOCALE ''C.UTF-8'' TEMPLATE template0' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'systemcraft') \\gexec" \
    "REVOKE ALL ON DATABASE systemcraft FROM PUBLIC;" |
    (cd / && sudo -u postgres psql -p "$PG_PORT" -v ON_ERROR_STOP=1 -q -o /dev/null >/dev/null) ||
    die "Could not create the systemcraft role and database."
  ui_ok "Database systemcraft (UTF-8) owned by the least-privilege role systemcraft"
}

firewall() {
  local fw
  fw="$(sudo ufw status 2>/dev/null || true)"
  if ! printf '%s' "$fw" | grep -q 'Status: active'; then
    ui_info "ufw is not active; make sure port $PORT/tcp is reachable from the VPN"
  elif printf '%s' "$fw" | grep -qE "^$PORT(/tcp)?[[:space:]]+ALLOW"; then
    ui_ok "ufw already allows $PORT/tcp"
  else
    sudo ufw allow "$PORT/tcp" comment 'SystemCraft' >/dev/null
    ui_ok "ufw: opened $PORT/tcp (other rules untouched)"
  fi
}

install_command() {
  local tmp
  if [ "$HERE" != "$BASE/bin" ]; then # running again from the installed copy keeps it
    install -m 755 "$HERE/systemcraft-vm.sh" "$BASE/bin/systemcraft"
    install -m 644 "$HERE/lib/ui.sh" "$BASE/bin/lib/ui.sh"
    install -m 755 "$HERE/setup-installation.sh" "$BASE/bin/setup-installation.sh"
  fi
  sudo ln -sfn "$BASE/bin/systemcraft" /usr/local/bin/systemcraft
  tmp="$(mktemp)"
  printf 'SC_BASE=%s\nSC_PORT=%s\nSC_APP_USER=%s\nSC_ENV_FILE=%s\n' "$BASE" "$PORT" "$APP_USER" "$ENV_FILE" >"$tmp"
  sudo install -o root -g root -m 644 "$tmp" "$ETC/vm.conf"
  rm -f "$tmp"
  ui_ok "Installed the systemcraft command (/usr/local/bin/systemcraft)"
}

backup_timer() {
  local tmp
  tmp="$(mktemp)"
  cat >"$tmp" <<EOF
[Unit]
Description=SystemCraft nightly database backup (pg_dump, kept 7 days)
After=postgresql@$PG_MAJOR-main.service

[Service]
Type=oneshot
User=$ME
ExecStart=/usr/local/bin/systemcraft backup
EOF
  sudo install -m 644 "$tmp" "$UNIT_DIR/systemcraft-backup.service"
  cat >"$tmp" <<EOF
[Unit]
Description=SystemCraft nightly database backup

[Timer]
OnCalendar=*-*-* 02:30:00
Persistent=true

[Install]
WantedBy=timers.target
EOF
  sudo install -m 644 "$tmp" "$UNIT_DIR/systemcraft-backup.timer"
  rm -f "$tmp"
  sudo systemctl daemon-reload
  sudo systemctl enable --now systemcraft-backup.timer >/dev/null 2>&1
  ui_ok "Nightly backup at 02:30 into $BASE/backups (systemcraft-backup.timer)"
}

ui_banner "VM setup" "Native preview: PostgreSQL $PG_MAJOR (PGDG), Node from nodejs.org, port $PORT"
ui_step "Checking this VM"
check_machine
find_zip "${1:-}"
ui_step "PostgreSQL $PG_MAJOR from apt.postgresql.org"
install_postgres
ui_step "Service user"
service_user
ui_step "Folders"
folders
ui_step "Secrets and database"
secrets
ui_step "Firewall"
firewall
ui_step "The systemcraft command"
install_command
ui_step "Nightly backups"
backup_timer
ui_step "First deploy"
exec /usr/local/bin/systemcraft deploy "$ZIP"
