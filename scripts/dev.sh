#!/usr/bin/env bash
# Starts SystemCraft for development with the project toolchain: the embedded PostgreSQL (unless
# DATABASE_URL is set in .env), the server on http://localhost:3000 and the web app on
# http://localhost:5173. Ctrl+C stops all of them. Extra arguments go to `pnpm dev`.
#
#   ./scripts/dev.sh                   start everything
#   ./scripts/dev.sh --run <command>   run any command with the project toolchain,
#                                      for example: ./scripts/dev.sh --run pnpm test
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=lib/ui.sh
. "$ROOT/scripts/lib/ui.sh"

case "${1:-}" in -h | --help)
  sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'
  exit 0
  ;;
esac

if [ ! -f "$ROOT/.toolchain/env.sh" ]; then
  ui_fail "The project toolchain is missing." "Run ./scripts/setup.sh first."
fi
# shellcheck source=/dev/null
. "$ROOT/.toolchain/env.sh"
cd "$ROOT"

if [ "${1:-}" = "--run" ]; then
  shift
  [ $# -gt 0 ] || ui_fail "--run needs a command, for example: ./scripts/dev.sh --run pnpm test"
  printf '%s%s %s%s\n' "$C_DIM" "$S_ARROW" "$*" "$C_RESET"
  exec "$@"
fi
trap - INT TERM # pnpm dev handles Ctrl+C and shuts everything down itself
exec pnpm dev "$@"
