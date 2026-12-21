#!/usr/bin/env bash
# One-command developer setup for macOS, Linux and WSL2 (PLT-13). Safe to re-run: every step is skipped when done.
#
#   ./scripts/setup.sh                    Node + pnpm if missing, then the setup tool (install, .env, database, doctor)
#   ./scripts/setup.sh --with-openai      also asks for your own OpenAI key (never the team's Crest key)
#   ./scripts/setup.sh --toolchain-only   only installs the pinned Node and pnpm
#
# This script only gets the runtime: Node at the major in .nvmrc and pnpm at the version in package.json
# "packageManager". With fnm on PATH it uses fnm; otherwise it installs both into the git-ignored .toolchain/ folder,
# without admin rights. Everything after that is tools/setup/index.mjs, the same on every OS.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

TOOLCHAIN="$ROOT/.toolchain"
REGISTRY="https://registry.npmjs.org/"
NODE_MAJOR="$(tr -d ' \r\n' < .nvmrc)"
PNPM_VERSION="$(sed -n 's/.*"packageManager": *"pnpm@\([^"]*\)".*/\1/p' package.json)"
TOOLCHAIN_ONLY=0
SETUP_ARGS=()
for arg in "$@"; do
  case "$arg" in
    --toolchain-only) TOOLCHAIN_ONLY=1 ;;
    -h | --help)
      sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) SETUP_ARGS+=("$arg") ;;
  esac
done

say() { printf '==> %s\n' "$*"; }
fail() {
  printf 'setup: %s\n' "$*" >&2
  exit 1
}

[ -n "$NODE_MAJOR" ] || fail ".nvmrc is empty"
[ -n "$PNPM_VERSION" ] || fail "package.json has no \"packageManager\": \"pnpm@<version>\""
command -v curl > /dev/null 2>&1 || fail "curl is required (macOS has it; on Linux: sudo apt-get install curl)"
command -v tar > /dev/null 2>&1 || fail "tar is required"

# The virtual environment: everything the tools download, cache or record stays in .toolchain/ (git-ignored), and the
# global npm and pnpm configuration is never read or changed (REPO §2). Deleting .toolchain/ and node_modules/ removes it
# all. env.sh activates it in later terminals:  . ./.toolchain/env.sh
mkdir -p "$TOOLCHAIN"
printf 'registry=%s\n' "$REGISTRY" > "$TOOLCHAIN/npmrc"
write_env() {
  {
    printf '# SystemCraft virtual environment, written by scripts/setup.sh. Activate it in every new terminal:\n'
    printf '#   . ./.toolchain/env.sh\n'
    printf '# Node, pnpm and every cache live in .toolchain/; nothing is written to your home folder or system settings.\n'
    printf 'SC_TOOLCHAIN=%q\n' "$TOOLCHAIN"
    printf 'export PATH="$SC_TOOLCHAIN/node/bin:$SC_TOOLCHAIN/pnpm/bin:$PATH"\n'
    printf 'export npm_config_userconfig="$SC_TOOLCHAIN/npmrc"\n'
    printf 'export npm_config_registry=%s\n' "$REGISTRY"
    printf 'export npm_config_cache="$SC_TOOLCHAIN/npm-cache"\n'
    printf 'export npm_config_update_notifier=false\n'
    printf 'export pnpm_config_registry=%s\n' "$REGISTRY"
    printf 'export pnpm_config_store_dir="$SC_TOOLCHAIN/pnpm-store"\n'
    printf 'export pnpm_config_cache_dir="$SC_TOOLCHAIN/pnpm-cache"\n'
    printf 'export pnpm_config_state_dir="$SC_TOOLCHAIN/pnpm-state"\n'
    printf 'export PLAYWRIGHT_BROWSERS_PATH="$SC_TOOLCHAIN/playwright"\n'
    printf 'export TURBO_TELEMETRY_DISABLED=1 DO_NOT_TRACK=1\n'
    printf 'if [ -f "$SC_TOOLCHAIN/certs/corporate-root.pem" ]; then export NODE_EXTRA_CA_CERTS="$SC_TOOLCHAIN/certs/corporate-root.pem"; fi\n'
  } > "$TOOLCHAIN/env.sh"
}
write_env
# shellcheck source=/dev/null
. "$TOOLCHAIN/env.sh"

node_ok() {
  command -v node > /dev/null 2>&1 && [ "$(node -p 'process.versions.node.split(".")[0]' 2> /dev/null)" = "$NODE_MAJOR" ]
}
pnpm_ok() {
  command -v pnpm > /dev/null 2>&1 && [ "$(pnpm --version 2> /dev/null)" = "$PNPM_VERSION" ]
}
sha256_of() {
  if command -v sha256sum > /dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  else
    shasum -a 256 "$1" | awk '{print $1}'
  fi
}

install_local_node() {
  local os arch base sums file expected actual
  case "$(uname -s)" in
    Darwin) os=darwin ;;
    Linux) os=linux ;;
    *) fail "unsupported OS $(uname -s); on Windows run scripts/setup.ps1" ;;
  esac
  case "$(uname -m)" in
    x86_64 | amd64) arch=x64 ;;
    arm64 | aarch64) arch=arm64 ;;
    *) fail "unsupported CPU $(uname -m)" ;;
  esac
  base="https://nodejs.org/dist/latest-v${NODE_MAJOR}.x"
  sums="$(curl -fsSL --retry 3 "$base/SHASUMS256.txt")" ||
    fail "cannot reach nodejs.org; check your network or proxy (TLS checks are never disabled)"
  file="$(printf '%s\n' "$sums" | awk -v suffix="-${os}-${arch}.tar.gz" 'substr($2, length($2) - length(suffix) + 1) == suffix { print $2; exit }')"
  expected="$(printf '%s\n' "$sums" | awk -v name="$file" '$2 == name { print $1; exit }')"
  [ -n "$file" ] && [ -n "$expected" ] || fail "no Node ${NODE_MAJOR} build for ${os}-${arch} on nodejs.org"
  say "Downloading ${file} into .toolchain/ (no admin rights needed)"
  curl -fsSL --retry 3 "$base/$file" -o "$TOOLCHAIN/$file"
  actual="$(sha256_of "$TOOLCHAIN/$file")"
  if [ "$actual" != "$expected" ]; then
    rm -f "$TOOLCHAIN/$file"
    fail "checksum mismatch for $file"
  fi
  rm -rf "$TOOLCHAIN/node"
  mkdir -p "$TOOLCHAIN/node"
  tar -xzf "$TOOLCHAIN/$file" -C "$TOOLCHAIN/node" --strip-components 1
  rm -f "$TOOLCHAIN/$file"
}

if node_ok; then
  say "Node $(node --version) found"
elif command -v fnm > /dev/null 2>&1; then
  say "Installing Node ${NODE_MAJOR} with fnm"
  fnm install "$NODE_MAJOR"
  eval "$(fnm env --shell bash)"
  fnm use "$NODE_MAJOR" > /dev/null
else
  install_local_node
  hash -r
fi
node_ok || fail "Node ${NODE_MAJOR} is still not on PATH"

if pnpm_ok; then
  say "pnpm $(pnpm --version) found"
else
  say "Installing pnpm ${PNPM_VERSION} into .toolchain/ from the public npm registry"
  rm -rf "$TOOLCHAIN/pnpm"
  npm install --global --prefix "$TOOLCHAIN/pnpm" --no-audit --no-fund --loglevel=error "pnpm@${PNPM_VERSION}" > /dev/null
  hash -r
fi
pnpm_ok || fail "pnpm ${PNPM_VERSION} is still not on PATH"

if [ "$TOOLCHAIN_ONLY" = 1 ]; then
  say "Toolchain ready: Node $(node --version), pnpm $(pnpm --version)"
  say "Activate the virtual environment in every new terminal:  . ./.toolchain/env.sh"
  exit 0
fi

exec node tools/setup/index.mjs "${SETUP_ARGS[@]+"${SETUP_ARGS[@]}"}"
