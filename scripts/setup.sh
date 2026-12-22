#!/usr/bin/env bash
# One-command developer setup for macOS and Linux (PLT-13). Safe to re-run.
#
# Installs the pinned Node and pnpm into .toolchain/ inside this repository, never globally: no sudo,
# no Homebrew, no shell profile edits, no change to ~/.npmrc or nvm. Then hands over to
# tools/setup/index.mjs, which installs dependencies, writes .env, prepares the local database and
# runs the doctor. Remove everything again with ./scripts/teardown.sh.
#
#   ./scripts/setup.sh             full setup
#   ./scripts/setup.sh --skip-db   skip the embedded PostgreSQL
#
# Behind a proxy that re-signs TLS: SYSTEMCRAFT_EXTRA_CA=/path/to/root.pem ./scripts/setup.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TC="$ROOT/.toolchain"
REGISTRY="https://registry.npmjs.org/"
# shellcheck source=lib/ui.sh
. "$ROOT/scripts/lib/ui.sh"

case "${1:-}" in -h | --help)
  sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'
  exit 0
  ;;
esac

# Four steps here, four more in tools/setup/index.mjs (it continues the numbering).
UI_TOTAL=8
ui_banner "Developer setup" "Everything goes into $(basename "$ROOT")/.toolchain — nothing is installed globally."

ui_step "Checking this machine"
[ -f "$ROOT/package.json" ] && [ -f "$ROOT/pnpm-workspace.yaml" ] || ui_fail "Run this from a SystemCraft clone."
NODE_MAJOR="$(tr -d '[:space:]v' <"$ROOT/.nvmrc")"
PNPM_VERSION="$(sed -n 's/.*"packageManager": *"pnpm@\([^"]*\)".*/\1/p' "$ROOT/package.json")"
[ -n "$NODE_MAJOR" ] && [ -n "$PNPM_VERSION" ] ||
  ui_fail "Cannot read the pinned versions." "Node comes from .nvmrc, pnpm from package.json packageManager."
for tool in curl tar; do command -v "$tool" >/dev/null || ui_fail "$tool is required but not installed."; done

case "$(uname -s)" in
  Darwin) os=darwin ;;
  Linux) os=linux ;;
  *) ui_fail "Unsupported OS $(uname -s)." "On Windows run .\\scripts\\setup.ps1 in PowerShell." ;;
esac
case "$(uname -m)" in
  arm64 | aarch64) arch=arm64 ;;
  x86_64 | amd64) arch=x64 ;;
  *) ui_fail "Unsupported CPU $(uname -m)." ;;
esac
ui_ok "Platform $os-$arch"
ui_ok "Pinned versions: Node $C_BOLD$NODE_MAJOR$C_RESET, pnpm $C_BOLD$PNPM_VERSION$C_RESET"

mkdir -p "$TC"
chmod 700 "$TC"

# Corporate root certificate: added to Node's trusted roots (never replaces them, never disables TLS).
if [ -n "${SYSTEMCRAFT_EXTRA_CA:-}" ]; then
  [ -r "$SYSTEMCRAFT_EXTRA_CA" ] || ui_fail "SYSTEMCRAFT_EXTRA_CA is not a readable file."
  mkdir -p "$TC/certs"
  cp "$SYSTEMCRAFT_EXTRA_CA" "$TC/certs/extra-ca.pem"
fi
EXTRA_CA_LINE=""
if [ -f "$TC/certs/extra-ca.pem" ]; then
  EXTRA_CA_LINE="export NODE_EXTRA_CA_CERTS=\"$TC/certs/extra-ca.pem\""
  ui_ok "Corporate root certificate added to Node's trusted roots"
fi

curl_get() {
  if [ -f "$TC/certs/extra-ca.pem" ]; then
    curl -fsSL --retry 2 --cacert "$TC/certs/extra-ca.pem" "$@" || curl -fsSL --retry 2 "$@"
  else
    curl -fsSL --retry 2 "$@"
  fi
}

ui_step "Checking the public npm registry"
if curl_get -o /dev/null "$REGISTRY"; then
  ui_ok "$REGISTRY is reachable over verified TLS"
else
  ui_fail "Cannot reach $REGISTRY over verified TLS." \
    "Behind a proxy that re-signs TLS: SYSTEMCRAFT_EXTRA_CA=/path/to/corporate-root.pem ./scripts/setup.sh" \
    "Never disable certificate checks or switch to a mirror (docs/SETUP-GUIDE.md §9)."
fi

# --- Node -------------------------------------------------------------------------------------------
ui_step "Node $NODE_MAJOR"
node_ok() {
  [ -x "$TC/node/bin/node" ] &&
    [ "$("$TC/node/bin/node" -p 'process.versions.node.split(".")[0]' 2>/dev/null)" = "$NODE_MAJOR" ]
}
if node_ok; then
  ui_ok "Node $("$TC/node/bin/node" --version) already in .toolchain/node"
else
  base="https://nodejs.org/dist/latest-v${NODE_MAJOR}.x"
  sums="$(curl_get "$base/SHASUMS256.txt")" || ui_fail "Cannot download $base/SHASUMS256.txt"
  line="$(printf '%s\n' "$sums" | grep -E " node-v[0-9.]+-$os-$arch\.tar\.gz$" | head -n 1 || true)"
  [ -n "$line" ] || ui_fail "No Node $NODE_MAJOR build for $os-$arch."
  expected="${line%% *}"
  file="${line##* }"
  tmp="$(mktemp -d "$TC/node-download.XXXXXX")"
  trap 'rm -rf "$tmp"' EXIT
  ui_info "Downloading $C_BOLD$file$C_RESET from nodejs.org"
  if [ "$UI_TTY" = 1 ]; then
    curl_get --progress-bar -o "$tmp/$file" "$base/$file" || ui_fail "Cannot download $file"
  else
    curl_get -o "$tmp/$file" "$base/$file" || ui_fail "Cannot download $file"
  fi
  if command -v shasum >/dev/null; then
    actual="$(shasum -a 256 "$tmp/$file" | cut -d ' ' -f 1)"
  else
    actual="$(sha256sum "$tmp/$file" | cut -d ' ' -f 1)"
  fi
  [ "$actual" = "$expected" ] || ui_fail "Checksum mismatch for $file; not installing it."
  ui_ok "SHA-256 checksum verified"
  ui_spin "Unpacking into .toolchain/node" tar -xzf "$tmp/$file" -C "$tmp"
  rm -rf "$TC/node"
  mv "$tmp/${file%.tar.gz}" "$TC/node"
  rm -rf "$tmp"
  trap - EXIT
  ui_ok "Installed Node $C_BOLD$("$TC/node/bin/node" --version)$C_RESET"
fi

# --- Project environment ----------------------------------------------------------------------------
printf 'registry=%s\n' "$REGISTRY" >"$TC/npmrc"
cat >"$TC/env.sh" <<EOF
# Generated by scripts/setup.sh. Source it to use the project toolchain in this shell only:
#   source .toolchain/env.sh
export SYSTEMCRAFT_TOOLCHAIN="$TC"
export PATH="$TC/node/bin:$TC/pnpm/bin:\$PATH"
export npm_config_userconfig="$TC/npmrc"
export npm_config_registry="$REGISTRY"
export pnpm_config_registry="$REGISTRY"
export npm_config_cache="$TC/npm-cache"
export pnpm_config_store_dir="$TC/pnpm-store"
export pnpm_config_cache_dir="$TC/pnpm-cache"
export pnpm_config_state_dir="$TC/pnpm-state"
export PNPM_HOME="$TC/pnpm-home"
export PLAYWRIGHT_BROWSERS_PATH="$TC/ms-playwright"
export TURBO_TELEMETRY_DISABLED=1
$EXTRA_CA_LINE
EOF
# shellcheck source=/dev/null
. "$TC/env.sh"

# --- pnpm -------------------------------------------------------------------------------------------
ui_step "pnpm $PNPM_VERSION"
if [ -x "$TC/pnpm/bin/pnpm" ] && [ "$(pnpm --version 2>/dev/null)" = "$PNPM_VERSION" ]; then
  ui_ok "pnpm $PNPM_VERSION already in .toolchain/pnpm"
else
  ui_spin "Installing pnpm $PNPM_VERSION into .toolchain/pnpm" \
    npm install --global --prefix "$TC/pnpm" --no-audit --no-fund --loglevel=error "pnpm@$PNPM_VERSION" ||
    ui_fail "Could not install pnpm." "Check the registry step above, then re-run ./scripts/setup.sh."
fi
ui_ok "Project environment written to .toolchain/env.sh"

cd "$ROOT"
export SYSTEMCRAFT_UI_STEP="$UI_STEP" SYSTEMCRAFT_UI_TOTAL="$UI_TOTAL" SYSTEMCRAFT_UI_START="$UI_START"
exec node tools/setup/index.mjs "$@"
