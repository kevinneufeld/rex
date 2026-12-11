#!/bin/sh
# Claude Code hook: reports the agent's state to Rex with the Program Status
# Protocol (OSC 7501), so tab headers and the session picker show working / needs
# you / done, and saves it for rex-statusbar.
#
#   hook.sh working   UserPromptSubmit, PreToolUse
#   hook.sh blocked   Notification (permission_prompt)
#   hook.sh done      Stop
#   hook.sh clear     SessionEnd
#
# Does nothing outside a Rex pane (no REX_BLOCK). Always exits 0 so it never
# blocks Claude.
set -u
state=${1:-}
cat >/dev/null 2>&1 || :

case "${REX_BLOCK:-}" in
  '' | *[!A-Za-z0-9:._-]*) exit 0 ;;
esac
case "$state" in
  working | blocked | done | idle | error | clear) ;;
  *) exit 0 ;;
esac

b64() { printf '%s' "$1" | base64 | tr -d '\n'; }

pairs="state=$state:app=claude-code"
case "$state" in
  blocked) pairs="$pairs:kind=permission:msg=$(b64 'Claude Code needs permission')" ;;
  done) pairs="$pairs:msg=$(b64 'Claude Code finished')" ;;
esac

# The hook has no terminal on stdout; write to the controlling terminal instead.
{ printf '\033]7501;%s\033\\' "$pairs" >/dev/tty; } 2>/dev/null || :

dir=${REX_STATUSBAR_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/rex-statusbar}/claude
if mkdir -p "$dir" 2>/dev/null; then
  if [ "$state" = clear ]; then
    rm -f "$dir/$REX_BLOCK.state" "$dir/$REX_BLOCK.json"
  else
    tmp="$dir/.$REX_BLOCK.state.$$"
    printf '{"state":"%s","at":%s}\n' "$state" "$(date +%s)" >"$tmp" && mv -f "$tmp" "$dir/$REX_BLOCK.state"
  fi
fi
exit 0
