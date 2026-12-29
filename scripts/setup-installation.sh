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
#
# On a VM that is open to the internet (SETUP-GUIDE §6.7), name its host and it also installs Caddy:
#
#   SC_SITE=<host name> bash ~/systemcraft-setup/scripts/setup-installation.sh
#
# The app then listens on 127.0.0.1 only, Caddy serves it over HTTPS with a Let's Encrypt certificate, and
# sign-up needs an invitation or the team access code.
set -euo pipefail
# Releases and the toolchain must stay readable by the service user even when the login umask is 027 or
# 077; secrets, backups and dumps get 600/700 explicitly.
umask 022
# Ubuntu always has C.UTF-8; a login locale such as en_US.UTF-8 may not be generated, and PostgreSQL's
# cluster tools (Perl) refuse to run with an invalid locale. sudo passes LC_ALL on.
export LC_ALL=C.UTF-8 LANG=C.UTF-8
unset LANGUAGE

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/ui.sh
. "$HERE/lib/ui.sh"

# Running again without SC_SITE keeps the host name of the first run.
CONF="${SC_ETC:-/etc/systemcraft}/vm.conf"
SITE="${SC_SITE-$(sed -n 's/^SC_SITE=//p' "$CONF" 2>/dev/null || true)}"
[ -n "$SITE" ] && UI_TOTAL=10 || UI_TOTAL=9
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
CADDY_REPO_URL="https://dl.cloudsmith.io/public/caddy/stable"
CADDY_KEY_FPR="65760C51EDEA2017CEA2CA15155B6D79CA56EA34"
CADDY_KEY="/usr/share/keyrings/caddy-stable-archive-keyring.asc"
CADDY_FILE="${SC_CADDY_FILE:-/etc/caddy/Caddyfile}"
ME="$(id -un)"

die() { ui_fail "$@"; }

valid_host() { printf '%s' "$1" | grep -Eq '^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$'; }

check_machine() {
  [ "$(uname -s)" = Linux ] || die "Run this on the Linux VM, not on the laptop."
  case "$(uname -m)" in
    x86_64 | aarch64) ;;
    *) die "Expected an x86_64 or aarch64 (arm64) VM, found $(uname -m)." ;;
  esac
  [ -z "$SITE" ] || valid_host "$SITE" || die "SC_SITE must be a host name only, such as craft.example.org (got '$SITE')."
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
  ui_ok "$PRETTY_NAME, $(uname -m), sudo, $(df -Ph / | awk 'NR == 2 {print $4}') free"
  if [ "$(timedatectl show -p NTPSynchronized --value 2>/dev/null || echo unknown)" = yes ]; then
    ui_ok "Clock synchronised"
  else
    ui_warn "The clock is not NTP-synchronised; HTTPS downloads fail if it drifts by minutes"
  fi
  local url
  if [ -n "$SITE" ]; then
    curl -fsS -o /dev/null --max-time 15 "$CADDY_REPO_URL/gpg.key" || die "Cannot reach $CADDY_REPO_URL (Caddy)."
    getent hosts "$SITE" >/dev/null || die "$SITE does not resolve yet." "Point the name at this VM's public IP address first"
  fi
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
  if [ -n "$SITE" ]; then
    # Behind Caddy: only this machine reaches the app, and the client address comes from the proxy.
    sudo sed -i -e 's/^HOST=.*/HOST=127.0.0.1/' -e 's/^TRUST_PROXY=.*/TRUST_PROXY=true/' \
      -e 's/^# No proxy in front:.*/# Behind Caddy on this machine: rate limits use the address it forwards./' "$ENV_FILE"
    sudo grep -qx 'HOST=127.0.0.1' "$ENV_FILE" && sudo grep -qx 'TRUST_PROXY=true' "$ENV_FILE" ||
      die "$ENV_FILE has no HOST or TRUST_PROXY line." "Add HOST=127.0.0.1 and TRUST_PROXY=true (sudo), then run this again"
    ui_ok "The app listens on 127.0.0.1 only, behind Caddy"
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
  local fw port ports="$PORT"
  [ -z "$SITE" ] || ports="80 443"
  fw="$(sudo ufw status 2>/dev/null || true)"
  if printf '%s' "$fw" | grep -q 'Status: active'; then
    for port in $ports; do
      if printf '%s' "$fw" | grep -qE "^$port(/tcp)?[[:space:]]+ALLOW"; then
        ui_ok "ufw already allows $port/tcp"
      else
        sudo ufw allow "$port/tcp" comment 'SystemCraft' >/dev/null
        ui_ok "ufw: opened $port/tcp (other rules untouched)"
      fi
    done
  elif [ -n "$SITE" ]; then
    open_iptables
  else
    ui_info "ufw is not active; make sure port $PORT/tcp is reachable from the VPN"
  fi
}

# Oracle's Ubuntu images use no ufw: their INPUT chain ends in a REJECT rule, saved in /etc/iptables. The new
# rules go just above it, and only they are added to the saved file, so nothing else at runtime is persisted.
open_iptables() {
  local port line saved=/etc/iptables/rules.v4
  line="$(sudo iptables -L INPUT -n --line-numbers 2>/dev/null | awk '$2 == "REJECT" || $2 == "DROP" {print $1; exit}' || true)"
  if [ -z "$line" ]; then
    ui_info "No host firewall blocks 80 and 443; open them in the cloud provider's network rules"
    return
  fi
  for port in 80 443; do
    sudo iptables -C INPUT -p tcp -m tcp --dport "$port" -j ACCEPT 2>/dev/null ||
      sudo iptables -I INPUT "$line" -p tcp -m tcp --dport "$port" -j ACCEPT
    if sudo test -f "$saved" && ! sudo grep -qxF -- "-A INPUT -p tcp -m tcp --dport $port -j ACCEPT" "$saved"; then
      sudo sed -i "0,/^-A INPUT .*-j \\(REJECT\\|DROP\\)/s//-A INPUT -p tcp -m tcp --dport $port -j ACCEPT\\n&/" "$saved"
    fi
  done
  ui_ok "iptables: opened 80/tcp and 443/tcp above the reject rule"
  if sudo test -f "$saved"; then ui_ok "Saved in $saved (kept after a reboot)"; else ui_warn "No $saved: these rules are lost at a reboot"; fi
}

# HTTPS for SC_SITE: Caddy from its own apt repository gets and renews the certificate by itself.
https_proxy_server() {
  local tmp fpr
  if [ ! -f "$CADDY_KEY" ]; then
    tmp="$(mktemp)"
    curl -fsSL --retry 2 -o "$tmp" "$CADDY_REPO_URL/gpg.key" || die "Cannot download the Caddy signing key."
    fpr="$(gpg --show-keys --with-colons "$tmp" 2>/dev/null | awk -F: '$1 == "fpr" {print $10; exit}')"
    [ "$fpr" = "$CADDY_KEY_FPR" ] || {
      rm -f "$tmp"
      die "The Caddy signing key has an unexpected fingerprint ($fpr)." "Expected $CADDY_KEY_FPR; do not continue"
    }
    sudo install -D -m 644 "$tmp" "$CADDY_KEY"
    rm -f "$tmp"
  fi
  echo "deb [signed-by=$CADDY_KEY] $CADDY_REPO_URL/deb/debian any-version main" |
    sudo tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  if ! dpkg -s caddy >/dev/null 2>&1; then
    ui_spin "apt-get update" sudo apt-get update -q || die "apt-get update failed."
    ui_spin "Installing Caddy" sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -q caddy || die "Could not install Caddy."
  fi
  tmp="$(mktemp)"
  cat >"$tmp" <<EOF
# Written by scripts/setup-installation.sh (SETUP-GUIDE §6.7); running it again overwrites edits.
# Job events are never compressed or buffered, as in infra/Caddyfile.
$SITE {
	@events path_regexp events ^/api/jobs/[^/]+/events$
	handle @events {
		reverse_proxy 127.0.0.1:$PORT {
			flush_interval -1
		}
	}

	handle {
		encode zstd gzip
		reverse_proxy 127.0.0.1:$PORT
	}
}
EOF
  caddy validate --adapter caddyfile --config "$tmp" >/dev/null 2>&1 || die "Caddy rejected the generated Caddyfile ($tmp)."
  sudo install -D -m 644 "$tmp" "$CADDY_FILE"
  rm -f "$tmp"
  sudo systemctl enable --now caddy >/dev/null 2>&1
  sudo systemctl reload-or-restart caddy || die "Caddy did not start." "sudo journalctl -u caddy -n 50"
  ui_ok "Caddy serves https://$SITE (certificate requested and renewed automatically)"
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
  [ -z "$SITE" ] || printf 'SC_SITE=%s\n' "$SITE" >>"$tmp"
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

ui_banner "VM setup" "Native preview: PostgreSQL $PG_MAJOR (PGDG), Node from nodejs.org, ${SITE:-port $PORT}"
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
if [ -n "$SITE" ]; then
  ui_step "HTTPS with Caddy"
  https_proxy_server
fi
ui_step "The systemcraft command"
install_command
ui_step "Nightly backups"
backup_timer
ui_step "First deploy"
exec /usr/local/bin/systemcraft deploy "$ZIP"
