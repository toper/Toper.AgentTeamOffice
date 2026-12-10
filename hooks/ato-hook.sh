#!/usr/bin/env bash
# ato-hook.sh - Toper.AgentTeamOffice hook for Claude Code (bash + curl; macOS / Linux).
#
# Registered as an async "command" hook in ~/.claude/settings.json. Reads the hook event JSON from stdin
# and sends ONLY allow-listed metadata (event, session id, agent id/type, tool name, notification type,
# last segment of cwd, git branch, session title) to POST $ATO_URL/api/v1/events.
# Prompts, tool_input, tool_response, paths and commands are never read into the payload.
#
# Environment: ATO_URL, ATO_KEY; ATO_DRY_RUN=1 prints the payload (one JSON line) instead of sending it;
# ATO_SEND_TITLE=0 leaves out the session title (it may summarize the first prompt).
# The key is sent only over https; plain http is allowed only for localhost / 127.0.0.1 / ::1.
# JSON is parsed and built with jq when available, otherwise python3; with neither, nothing is sent.
# Always exits 0 and prints nothing (outside dry-run). Request timeout 3 s.

CLIENT="sh/1.0.0"

# Prints "<hook_event_name>\n<cwd>" (non-string values become empty).
read_event_and_cwd() {
  if [ "$TOOL" = jq ]; then
    jq -r '(.hook_event_name | strings // ""), (.cwd | strings // "")'
  else
    python3 -c '
import json, sys
d = json.loads(sys.stdin.buffer.read().decode("utf-8"))
s = lambda v: v if isinstance(v, str) else ""
sys.stdout.buffer.write((s(d.get("hook_event_name")) + "\n" + s(d.get("cwd"))).encode("utf-8"))
'
  fi
}

# Builds the payload from the allow-list only. Args: ts folder branch send_title (0 = no title).
build_payload() {
  if [ "$TOOL" = jq ]; then
    jq -c --arg ts "$1" --arg folder "$2" --arg branch "$3" --arg sendTitle "$4" --arg client "$CLIENT" '
      def text: if type == "string" and length > 0 then . else null end;
      (.hook_event_name | text) as $e
      | {
          protocol: 1,
          event: $e,
          sessionId: (.session_id | text),
          agentId: (.agent_id | text),
          agentType: (.agent_type | text),
          tool: (.tool_name | text),
          notificationType: (if $e == "Notification" then (.notification_type | text) else null end),
          folder: ($folder | text),
          branch: ($branch | text),
          title: (if $e == "UserPromptSubmit" and $sendTitle != "0" then (.session_title | text) else null end),
          ts: $ts,
          client: $client
        }
      | with_entries(select(.value != null))'
  else
    python3 -c '
import json, sys
d = json.loads(sys.stdin.buffer.read().decode("utf-8"))
ts, folder, branch, send_title, client = sys.argv[1:6]
def text(v):
    return v if isinstance(v, str) and v else None
e = text(d.get("hook_event_name"))
p = {
    "protocol": 1,
    "event": e,
    "sessionId": text(d.get("session_id")),
    "agentId": text(d.get("agent_id")),
    "agentType": text(d.get("agent_type")),
    "tool": text(d.get("tool_name")),
    "notificationType": text(d.get("notification_type")) if e == "Notification" else None,
    "folder": text(folder),
    "branch": text(branch),
    "title": text(d.get("session_title")) if e == "UserPromptSubmit" and send_title != "0" else None,
    "ts": ts,
    "client": client,
}
print(json.dumps({k: v for k, v in p.items() if v is not None}, separators=(",", ":")))
' "$1" "$2" "$3" "$4" "$CLIENT"
  fi
}

# Succeeds when the URL in $1 may carry the key: https, or plain http to localhost / 127.0.0.1 / [::1].
secure_target() {
  local scheme rest host
  case "$1" in *://*) ;; *) return 1 ;; esac
  scheme=${1%%://*}
  case "$scheme" in [Hh][Tt][Tt][Pp][Ss]) return 0 ;; esac
  rest=${1#*://}
  # Authority ends at the first '/', '?' or '#'; only then strip userinfo, so "evil#@localhost" is not localhost.
  rest=${rest%%[/?#]*}
  rest=${rest##*@}
  case "$rest" in
    \[*) host="${rest%%]*}]" ;;
    *) host=${rest%%:*} ;;
  esac
  case "$host" in
    localhost | 127.0.0.1 | '[::1]') return 0 ;;
  esac
  return 1
}

# Prints the current branch of the repo in $1. git gets at most 1 s (it can hang on network drives):
# it runs in the background with output to a temp file (so a killed git cannot leave a pipe open)
# and a watchdog kills it on overrun. Works without coreutils `timeout` (absent on macOS).
read_branch() {
  local out pid watchdog rc
  out=$(mktemp) || return 1
  git -C "$1" branch --show-current >"$out" 2>/dev/null </dev/null &
  pid=$!
  ( trap 'kill "$nap" 2>/dev/null' TERM; sleep 1 & nap=$!; wait "$nap" && kill -9 "$pid" ) >/dev/null 2>&1 </dev/null &
  watchdog=$!
  wait "$pid"
  rc=$?
  kill "$watchdog" 2>/dev/null
  [ "$rc" = 0 ] && head -n 1 "$out"
  rm -f "$out"
  return "$rc"
}

main() {
  if command -v jq >/dev/null 2>&1; then
    TOOL=jq
  elif command -v python3 >/dev/null 2>&1; then
    TOOL=python3
  else
    return 0
  fi

  local input event_cwd event cwd folder branch ts payload
  input=$(cat) || return 0
  # The trailing "." keeps an empty cwd from being swallowed by $( ).
  event_cwd=$(printf '%s' "$input" | read_event_and_cwd && printf '.') || return 0
  event_cwd=${event_cwd%.}
  event=${event_cwd%%$'\n'*}
  cwd=${event_cwd#*$'\n'}
  cwd=${cwd%$'\n'}
  [ -n "$event" ] || return 0

  # folder = last non-empty segment of cwd, with \ and / both treated as separators
  folder=${cwd//\\//}
  while [ "${folder%/}" != "$folder" ]; do folder=${folder%/}; done
  folder=${folder##*/}

  branch=""
  if [ -n "$cwd" ] && { [ "$event" = SessionStart ] || [ "$event" = UserPromptSubmit ]; }; then
    branch=$(read_branch "$cwd") || branch=""
  fi

  ts=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  payload=$(printf '%s' "$input" | build_payload "$ts" "$folder" "$branch" "$ATO_SEND_TITLE") || return 0
  [ -n "$payload" ] || return 0

  if [ "$ATO_DRY_RUN" = 1 ]; then
    printf '%s\n' "$payload"
    return 0
  fi

  [ -n "$ATO_URL" ] && [ -n "$ATO_KEY" ] || return 0
  # The Bearer key must never travel in cleartext: plain http only to the local machine.
  secure_target "$ATO_URL" || return 0
  # The key reaches curl as config on stdin, so it does not show up in the process list.
  # -q (must be first) ignores ~/.curlrc and there is no -L, so redirects are never followed and the key
  # is never re-sent to another location.
  printf 'header = "Authorization: Bearer %s"\n' "$ATO_KEY" | curl -q --config - \
    --max-time 3 --connect-timeout 2 -sS -o /dev/null \
    -X POST -H "Content-Type: application/json; charset=utf-8" \
    --data-binary "$payload" "${ATO_URL%/}/api/v1/events"
}

main 2>/dev/null
exit 0
