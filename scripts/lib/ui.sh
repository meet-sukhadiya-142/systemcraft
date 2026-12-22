# Terminal styling shared by scripts/*.sh (source it; it defines functions only).
# Colours appear only on a terminal, and never when NO_COLOR is set (https://no-color.org).
# shellcheck shell=bash

if [ -t 1 ] && [ -z "${NO_COLOR:-}" ] && [ "${TERM:-}" != "dumb" ]; then
  C_RESET=$'\033[0m' C_BOLD=$'\033[1m' C_DIM=$'\033[2m'
  C_RED=$'\033[31m' C_GREEN=$'\033[32m' C_YELLOW=$'\033[33m'
  C_BLUE=$'\033[34m' C_MAGENTA=$'\033[35m' C_CYAN=$'\033[36m'
  UI_TTY=1
else
  C_RESET='' C_BOLD='' C_DIM='' C_RED='' C_GREEN='' C_YELLOW='' C_BLUE='' C_MAGENTA='' C_CYAN=''
  UI_TTY=0
fi
case "${LC_ALL:-${LC_CTYPE:-${LANG:-}}}" in
  *UTF-8* | *utf8* | *UTF8* | *utf-8*) S_OK='✔' S_FAIL='✖' S_WARN='▲' S_INFO='●' S_ARROW='➜' S_LINE='─' S_BRAND='◆' ;;
  *) S_OK='ok' S_FAIL='x' S_WARN='!' S_INFO='*' S_ARROW='->' S_LINE='-' S_BRAND='*' ;;
esac

UI_STEP=0
UI_TOTAL=${UI_TOTAL:-0}
UI_START=$(date +%s)

ui_rule() {
  local width=60 line=''
  for ((i = 0; i < width; i++)); do line+="$S_LINE"; done
  printf '%s%s%s\n' "$C_DIM" "$line" "$C_RESET"
}

# ui_banner "Title" "subtitle"
ui_banner() {
  printf '\n'
  ui_rule
  printf '  %s%s%s SystemCraft%s  %s%s%s\n' "$C_BOLD" "$C_MAGENTA" "$S_BRAND" "$C_RESET" "$C_BOLD" "$1" "$C_RESET"
  [ -n "${2:-}" ] && printf '  %s%s%s\n' "$C_DIM" "$2" "$C_RESET"
  ui_rule
}

# ui_step "Doing something": a numbered heading, "[2/8] Doing something"
ui_step() {
  UI_STEP=$((UI_STEP + 1))
  local counter="$UI_STEP"
  [ "$UI_TOTAL" -gt 0 ] && counter="$UI_STEP/$UI_TOTAL"
  printf '\n%s%s[%s]%s %s%s%s\n' "$C_BOLD" "$C_BLUE" "$counter" "$C_RESET" "$C_BOLD" "$1" "$C_RESET"
}

ui_ok() { printf '  %s%s%s %s\n' "$C_GREEN" "$S_OK" "$C_RESET" "$*"; }
ui_info() { printf '  %s%s%s %s\n' "$C_CYAN" "$S_INFO" "$C_RESET" "$*"; }
ui_warn() { printf '  %s%s %s%s\n' "$C_YELLOW" "$S_WARN" "$*" "$C_RESET"; }
ui_hint() { printf '    %s%s %s%s\n' "$C_DIM" "$S_ARROW" "$*" "$C_RESET"; }
ui_error() { printf '  %s%s%s %s%s%s\n' "$C_RED" "$S_FAIL" "$C_RESET" "$C_RED" "$*" "$C_RESET" >&2; }

# ui_fail "message" ["hint" ...]: prints the error and its hints, then exits 1.
ui_fail() {
  ui_error "$1"
  shift
  local hint
  for hint in "$@"; do ui_hint "$hint" >&2; done
  printf '\n' >&2
  exit 1
}

# ui_spin "message" command args...: runs the command with a spinner and keeps its output in a log,
# which is shown only when the command fails. Without a terminal it prints a plain line instead.
ui_spin() {
  local message="$1" log status pid i=0
  local frames=('⠋' '⠙' '⠹' '⠸' '⠼' '⠴' '⠦' '⠧' '⠇' '⠏')
  shift
  log="$(mktemp "${TMPDIR:-/tmp}/systemcraft.XXXXXX")"
  if [ "$UI_TTY" = 1 ] && [ "$S_OK" = '✔' ]; then
    "$@" >"$log" 2>&1 &
    pid=$!
    printf '\033[?25l' # hide the cursor
    while kill -0 "$pid" 2>/dev/null; do
      printf '\r  %s%s%s %s' "$C_CYAN" "${frames[i % ${#frames[@]}]}" "$C_RESET" "$message"
      i=$((i + 1))
      sleep 0.08
    done
    set +e
    wait "$pid"
    status=$?
    set -e
    printf '\r\033[K\033[?25h'
  else
    set +e
    "$@" >"$log" 2>&1
    status=$?
    set -e
  fi
  if [ "$status" -eq 0 ]; then
    ui_ok "$message"
  else
    ui_error "$message failed (exit $status). Last lines of its output:"
    tail -n 20 "$log" | sed 's/^/      /' >&2
  fi
  rm -f "$log"
  return "$status"
}

ui_elapsed() { printf '%ss' "$(($(date +%s) - UI_START))"; }

# ui_box "Title" "line" ...: a highlighted closing summary
ui_box() {
  local colour="$C_GREEN" title="$1"
  shift
  printf '\n'
  ui_rule
  printf '  %s%s%s%s\n' "$C_BOLD" "$colour" "$title" "$C_RESET"
  local line
  for line in "$@"; do printf '  %s\n' "$line"; done
  ui_rule
  printf '\n'
}

# Restore the cursor if a spinner is interrupted, then stop as usual.
ui_interrupted() {
  [ "$UI_TTY" = 1 ] && printf '\r\033[K\033[?25h'
  printf '\n  %s%s Interrupted.%s\n\n' "$C_YELLOW" "$S_WARN" "$C_RESET" >&2
  exit 130
}
trap ui_interrupted INT TERM
