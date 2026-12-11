#!/bin/sh
# Claude Code statusLine wrapper: saves the statusline JSON for rex-statusbar, then
# hands the same JSON to the next statusline command (its output is what Claude shows).
#
#   "statusLine": { "type": "command",
#     "command": "~/.config/rex/extensions/claude/statusline.sh wt list statusline --format=claude-code" }
#
# Writes (atomically) under ${REX_STATUSBAR_CACHE:-${XDG_CACHE_HOME:-~/.cache}/rex-statusbar}/claude/:
#   <REX_BLOCK>.json  the pane's last payload (only inside a Rex pane)
#   latest.json       the newest payload with rate_limits, from any pane
set -u

payload=$(cat)
dir=${REX_STATUSBAR_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/rex-statusbar}/claude

save() {
  tmp="$dir/.$1.$$"
  printf '%s\n' "$payload" >"$tmp" 2>/dev/null && mv -f "$tmp" "$dir/$1" 2>/dev/null || rm -f "$tmp"
}

if [ -n "$payload" ] && [ -z "${CLAUDE_JOB_DIR:-}" ] && mkdir -p "$dir" 2>/dev/null; then
  case "${REX_BLOCK:-}" in
    '' | *[!A-Za-z0-9:._-]*) ;;
    *) save "$REX_BLOCK.json" ;;
  esac
  case "$payload" in
    *'"rate_limits"'*) save latest.json ;;
  esac
fi

[ $# -gt 0 ] || exit 0
printf '%s' "$payload" | "$@"
