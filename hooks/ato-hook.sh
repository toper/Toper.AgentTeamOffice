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
#
# Plugin mode (Claude Code plugin "biuro"): on only when CLAUDE_PLUGIN_DATA is not empty; without it everything
# above holds unchanged. On Windows (OS=Windows_NT) plugin mode does nothing: the plugin runs ato-hook.ps1 there.
# Usage: ato-hook.sh [mode]
#   (no mode)    hook event, sent with the key from $CLAUDE_PLUGIN_DATA/klucz (no key file = nothing is sent);
#                401 deletes the key file (only if it still holds that key), so the next SessionStart enrolls again
#   enroll       SessionStart: without a key file, POST /api/v1/enroll and store the key; prints at most one
#                JSON line {"systemMessage": "..."} (nothing on a network error or timeout)
#   open         /biuro:otworz - asks for a one-time login link and opens it in the default browser; the link
#                is never printed (the output reaches the model's context); prints one line of text
#   name <name>  /biuro:imie - PUT /api/v1/me/name, stores the name, then (best effort, 3 s) updates the
#                plugin option: claude plugin configure <id> --values-stdin (id: biuro@<marketplace> when installed from
#                a marketplace, else biuro); prints one or two lines of text
# Configuration: JSON {"url": "https://...", "enrollCode": "..."} from $ATO_PLUGIN_CONFIG, by default
# <script dir>/../config.json; missing or unreadable = exit 0 without output.
# Files in CLAUDE_PLUGIN_DATA (mode 600, the dir 700): klucz (the key, one line), imie (the registered name).
# Environment: CLAUDE_PLUGIN_OPTION_DISPLAY_NAME (name for the first enrollment only; later the stored one wins),
# CLAUDE_PLUGIN_OPTION_SEND_TITLE (false / 0 = no session title, like ATO_SEND_TITLE=0), ATO_DRY_RUN=1 as above,
# ATO_OPEN_WITH (tests only: program that gets the link as its only argument instead of the browser).
# The manual setup wins: with ATO_URL or ATO_KEY set, plugin mode exits 0 without network and without output
# (open / name print one line pointing to the office page). Enrollment waits at most 2 s for the server,
# other requests 3 s.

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

# Prints the allow-listed payload of the hook event on stdin (nothing without an event name).
# Arg: send_title (0 = no title).
event_payload() {
  local input event_cwd event cwd folder branch ts
  input=$(cat) || return 1
  # The trailing "." keeps an empty cwd from being swallowed by $( ).
  event_cwd=$(printf '%s' "$input" | read_event_and_cwd && printf '.') || return 1
  event_cwd=${event_cwd%.}
  event=${event_cwd%%$'\n'*}
  cwd=${event_cwd#*$'\n'}
  cwd=${cwd%$'\n'}
  [ -n "$event" ] || return 1

  # folder = last non-empty segment of cwd, with \ and / both treated as separators
  folder=${cwd//\\//}
  while [ "${folder%/}" != "$folder" ]; do folder=${folder%/}; done
  folder=${folder##*/}

  branch=""
  if [ -n "$cwd" ] && { [ "$event" = SessionStart ] || [ "$event" = UserPromptSubmit ]; }; then
    branch=$(read_branch "$cwd") || branch=""
  fi

  ts=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  printf '%s' "$input" | build_payload "$ts" "$folder" "$branch" "$1"
}

# ---- Plugin mode ----------------------------------------------------------------------------------------------

MSG_NO_NAME='Biuro: ustaw imię w /plugin → biuro → Configure options'
MSG_BAD_CODE='Biuro: zły kod zespołu – zaktualizuj plugin'
MSG_BLOCKED='Biuro: konto zablokowane – skontaktuj się z administratorem'
MSG_DISABLED='Biuro: rejestracja jest wyłączona na serwerze'
MSG_BAD_NAME='Biuro: nieprawidłowe imię – zmień je w /plugin'
MSG_OPENED='Otworzyłem biuro w przeglądarce'
MSG_NO_KEY='Brak rejestracji w biurze – zacznij nową sesję Claude Code'
MSG_OPEN_FAILED='Nie udało się otworzyć biura – spróbuj ponownie'
MSG_NAME_HINT='Zmień też imię w /plugin → biuro → Configure options.'
MSG_NAME_TAKEN='To imię jest zajęte – wybierz inne'
MSG_NAME_DENIED='Zmiana imienia działa tylko dla kont z pluginu'
MSG_NAME_USAGE='Podaj nowe imię: /biuro:imie <nowe imię>'
MSG_NAME_FAILED='Nie udało się zmienić imienia – spróbuj ponownie'
MSG_MANUAL='Biuro działa przez ręczną konfigurację hooków – użyj strony biura.'

say() {
  printf '%s\n' "$1"
}

# Prints the string field $1 of the JSON file $2 (nothing when it is absent or not a string).
json_field() {
  if [ "$TOOL" = jq ]; then
    jq -r --arg f "$1" 'if type == "object" then (.[$f] | strings) else empty end' "$2"
  else
    python3 -c '
import json, sys
try:
    d = json.loads(open(sys.argv[2], "rb").read().decode("utf-8-sig"))
except Exception:
    sys.exit(1)
v = d.get(sys.argv[1]) if isinstance(d, dict) else None
if isinstance(v, str):
    sys.stdout.buffer.write(v.encode("utf-8"))
' "$1" "$2"
  fi
}

# Prints a compact JSON object of string values. Args: name value [name value ...].
# Values reach jq / python3 only through the environment (ATO_JSON_<n>), never as arguments: the command line
# is visible to other local users (ps, /proc/*/cmdline) and a value may be the team code. Only the field names
# are arguments. Runs in a subshell, so the variables do not outlive the call.
json_object() (
  names=()
  i=0
  while [ $# -ge 2 ]; do
    names+=("$1")
    export "ATO_JSON_$i=$2"
    i=$((i + 1))
    shift 2
  done
  if [ "$TOOL" = jq ]; then
    jq -nc '$ARGS.positional as $n | reduce range(0; $n | length) as $i ({}; .[$n[$i]] = env["ATO_JSON_\($i)"])' --args "${names[@]}"
  else
    python3 -c '
import json, os, sys
text = lambda s: s.encode("utf-8", "surrogateescape").decode("utf-8", "replace")
d = {text(n): text(os.environ["ATO_JSON_%d" % i]) for i, n in enumerate(sys.argv[1:])}
sys.stdout.buffer.write(json.dumps(d, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
' "${names[@]}"
  fi
)

system_message() {
  local line
  line=$(json_object systemMessage "$1") && printf '%s\n' "$line"
}

trim() {
  local s=$1
  s=${s#"${s%%[![:space:]]*}"}
  s=${s%"${s##*[![:space:]]}"}
  printf '%s' "$s"
}

valid_key() {
  case "$1" in ato_?*) ;; *) return 1 ;; esac
  case "$1" in *[!A-Za-z0-9_-]*) return 1 ;; esac
  return 0
}

# Prints the stored key (nothing when there is none or it is malformed).
read_key() {
  local key
  [ -r "$KEY_FILE" ] || return 0
  key=$(head -n 1 "$KEY_FILE" | tr -d '\r')
  valid_key "$key" && printf '%s' "$key"
}

# Writes $2 to the file $1 in the plugin data dir, readable only by the user. umask covers only newly created
# files and dirs, so the modes are also set explicitly (an existing file keeps its old mode on redirection);
# chmod is best effort and never fails the write.
write_data() {
  (
    umask 077 && mkdir -p "$CLAUDE_PLUGIN_DATA" || exit 1
    chmod 700 "$CLAUDE_PLUGIN_DATA" 2>/dev/null
    # Before writing too, so new content never sits in a file others can read.
    [ -e "$CLAUDE_PLUGIN_DATA/$1" ] && chmod 600 "$CLAUDE_PLUGIN_DATA/$1" 2>/dev/null
    printf '%s' "$2" >"$CLAUDE_PLUGIN_DATA/$1" || exit 1
    chmod 600 "$CLAUDE_PLUGIN_DATA/$1" 2>/dev/null
    exit 0
  )
}

# Sets CFG_URL / CFG_CODE from config.json; fails when it is missing, unreadable or its url may not carry secrets.
load_config() {
  local file=${ATO_PLUGIN_CONFIG:-$(dirname "${BASH_SOURCE[0]}")/../config.json}
  [ -r "$file" ] || return 1
  CFG_URL=$(json_field url "$file") || return 1
  CFG_CODE=$(json_field enrollCode "$file")
  [ -n "$CFG_URL" ] && secure_target "$CFG_URL" || return 1
  while [ "${CFG_URL%/}" != "$CFG_URL" ]; do CFG_URL=${CFG_URL%/}; done
}

# Request to the office. Args: method path body max_time [key]. Prints the HTTP status ("000" when no response
# came in time); the response body goes to $RESP.
request() {
  local auth=""
  [ -n "$5" ] && auth=$(printf 'header = "Authorization: Bearer %s"' "$5")
  # The body (it may hold the team code) goes through the private temp file $REQ, not the process list.
  printf '%s' "$3" >"$REQ" || return 0
  # As for events: the key reaches curl as config on stdin, -q ignores ~/.curlrc and redirects are never followed.
  printf '%s\n' "$auth" | curl -q --config - \
    --max-time "$4" --connect-timeout 2 -sS -o "$RESP" -w '%{http_code}' \
    -X "$1" -H "Content-Type: application/json; charset=utf-8" \
    --data-binary @"$REQ" "$CFG_URL$2"
}

plugin_event() {
  local send_title=$ATO_SEND_TITLE key payload status
  case "$CLAUDE_PLUGIN_OPTION_SEND_TITLE" in [Ff][Aa][Ll][Ss][Ee] | 0) send_title=0 ;; esac
  if [ "$ATO_DRY_RUN" != 1 ]; then
    load_config || return 0
    key=$(read_key)
    # No key yet (enrollment happens at SessionStart): nothing is sent.
    [ -n "$key" ] || return 0
  fi
  payload=$(event_payload "$send_title") || return 0
  [ -n "$payload" ] || return 0
  if [ "$ATO_DRY_RUN" = 1 ]; then
    printf '%s\n' "$payload"
    return 0
  fi
  status=$(request POST /api/v1/events "$payload" 3 "$key")
  # 401 = the key was revoked: drop it (unless a newer one was written meanwhile); by design re-enrollment
  # happens only at the next SessionStart (enroll mode), so tool hooks are never slowed down.
  if [ "$status" = 401 ] && [ "$(read_key)" = "$key" ]; then
    rm -f "$KEY_FILE"
  fi
}

plugin_enroll() {
  local name machine body status key registered
  [ -z "$(read_key)" ] || return 0
  load_config && [ -n "$CFG_CODE" ] || return 0
  # The stored name wins over the plugin option: the option is only for the first enrollment.
  name=$(trim "$(cat "$NAME_FILE" 2>/dev/null)")
  [ -n "$name" ] || name=$(trim "$CLAUDE_PLUGIN_OPTION_DISPLAY_NAME")
  if [ -z "$name" ]; then
    system_message "$MSG_NO_NAME"
    return 0
  fi
  machine=$(uname -n 2>/dev/null)
  machine=${machine%%.*}
  machine=${machine:0:40}

  body=$(json_object code "$CFG_CODE" displayName "$name" machine "$machine") || return 0
  status=$(request POST /api/v1/enroll "$body" 2)
  case "$status" in
    000 | "") ;; # no response in time: silent, the next session tries again
    2??)
      key=$(json_field key "$RESP")
      if valid_key "$key"; then
        registered=$(json_field displayName "$RESP")
        [ -n "$registered" ] || registered=$name
        write_data klucz "$key"$'\n' && write_data imie "$registered" || return 0
        system_message "Zarejestrowano w biurze jako $registered"
      else
        system_message "Biuro: rejestracja nie powiodła się (HTTP $status), spróbuję przy następnej sesji"
      fi
      ;;
    403)
      case "$(json_field error "$RESP")" in
        bad_code) system_message "$MSG_BAD_CODE" ;;
        blocked) system_message "$MSG_BLOCKED" ;;
        *) system_message "Biuro: rejestracja nie powiodła się (HTTP $status), spróbuję przy następnej sesji" ;;
      esac
      ;;
    409) system_message "Biuro: imię $name jest zajęte przez konto z hasłem – zmień je w /plugin" ;;
    404) system_message "$MSG_DISABLED" ;;
    400) system_message "$MSG_BAD_NAME" ;;
    *) system_message "Biuro: rejestracja nie powiodła się (HTTP $status), spróbuję przy następnej sesji" ;;
  esac
}

open_url() {
  if [ -n "$ATO_OPEN_WITH" ]; then
    "$ATO_OPEN_WITH" "$1"
  elif [ "$(uname -s)" = Darwin ]; then
    open "$1"
  else
    xdg-open "$1"
  fi >/dev/null 2>&1 </dev/null
}

plugin_open() {
  local key status url=""
  load_config || return 0
  key=$(read_key)
  if [ -z "$key" ]; then
    say "$MSG_NO_KEY"
    return 0
  fi
  status=$(request POST /api/v1/login-link '{}' 3 "$key")
  [ "$status" = 200 ] && url=$(json_field url "$RESP")
  case "$url" in http://* | https://*) ;; *) url="" ;; esac
  case "$url" in *[[:space:]\"]*) url="" ;; esac
  # The link carries a one-time login token: it is never printed (the output lands in the model's context).
  if [ -n "$url" ] && open_url "$url"; then
    say "$MSG_OPENED"
  else
    say "$MSG_OPEN_FAILED"
  fi
}

# "<plugin>@<marketplace>" when the script runs from an installed copy
# (<...>/plugins/cache/<marketplace>/<plugin>/<version>/scripts): newer Claude Code wants the full id.
# Anywhere else (a repository checkout) the plain name "biuro".
plugin_id() {
  local dir version plugin market cache p m
  dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" 2>/dev/null && pwd) || { printf 'biuro'; return 0; }
  version=${dir%/*}
  plugin=${version%/*}
  market=${plugin%/*}
  cache=${market%/*}
  p=${plugin##*/}
  m=${market##*/}
  if [ "${cache##*/}" = cache ] && [ "$(basename "${cache%/*}")" = plugins ] && [ -n "$p" ] && [ -n "$m" ]; then
    case "$p$m" in
      *[!A-Za-z0-9._-]*) ;;
      *) printf '%s@%s' "$p" "$m"; return 0 ;;
    esac
  fi
  printf 'biuro'
}

# Best effort: claude plugin configure <id> --values-stdin, given at most 3 s (watchdog as in read_branch).
configure_plugin() {
  local values pid watchdog rc
  command -v claude >/dev/null 2>&1 || return 1
  values=$(mktemp) || return 1
  json_object display_name "$1" >"$values" || { rm -f "$values"; return 1; }
  claude plugin configure "$(plugin_id)" --values-stdin <"$values" >/dev/null 2>&1 &
  pid=$!
  ( trap 'kill "$nap" 2>/dev/null' TERM; sleep 3 & nap=$!; wait "$nap" && kill -9 "$pid" ) >/dev/null 2>&1 </dev/null &
  watchdog=$!
  wait "$pid"
  rc=$?
  kill "$watchdog" 2>/dev/null
  rm -f "$values"
  return "$rc"
}

plugin_name() {
  local new key body status stored
  new=$(trim "$*")
  if [ -z "$new" ]; then
    say "$MSG_NAME_USAGE"
    return 0
  fi
  load_config || return 0
  key=$(read_key)
  if [ -z "$key" ]; then
    say "$MSG_NO_KEY"
    return 0
  fi
  body=$(json_object displayName "$new") || return 0
  status=$(request PUT /api/v1/me/name "$body" 3 "$key")
  case "$status" in
    200)
      stored=$(json_field displayName "$RESP")
      [ -n "$stored" ] || stored=$new
      write_data imie "$stored"
      say "Zmieniono imię w biurze na $stored"
      configure_plugin "$stored" || say "$MSG_NAME_HINT"
      ;;
    409) say "$MSG_NAME_TAKEN" ;;
    403) say "$MSG_NAME_DENIED" ;;
    *) say "$MSG_NAME_FAILED" ;;
  esac
}

plugin_main() {
  local mode=$1
  [ $# -gt 0 ] && shift
  if [ -n "$ATO_URL" ] || [ -n "$ATO_KEY" ]; then
    # The manual setup (settings.json) wins: its own hook entries send the events.
    case "$mode" in open | name) say "$MSG_MANUAL" ;; esac
    return 0
  fi
  KEY_FILE="$CLAUDE_PLUGIN_DATA/klucz"
  NAME_FILE="$CLAUDE_PLUGIN_DATA/imie"
  # mktemp creates both files readable only by the user.
  RESP=$(mktemp) || return 0
  REQ=$(mktemp) || { rm -f "$RESP"; return 0; }
  case "$mode" in
    "") plugin_event ;;
    enroll) plugin_enroll ;;
    open) plugin_open ;;
    name) plugin_name "$@" ;;
  esac
  rm -f "$RESP" "$REQ"
}

detect_tool() {
  if command -v jq >/dev/null 2>&1; then
    TOOL=jq
  elif command -v python3 >/dev/null 2>&1; then
    TOOL=python3
  else
    return 1
  fi
}

main() {
  if [ -n "$CLAUDE_PLUGIN_DATA" ]; then
    # On Windows the plugin runs the ps1 variant; this one stays silent there.
    if [ "$OS" != Windows_NT ] && detect_tool; then
      plugin_main "$@"
    fi
    # Hook modes (event, enroll) read stdin to the end on every path, so Claude Code never writes into a
    # closed pipe. open / name are slash commands, not hooks: their stdin is left alone.
    case "$1" in "" | enroll) [ -t 0 ] || cat >/dev/null ;; esac
    return 0
  fi

  detect_tool || return 0

  local payload
  payload=$(event_payload "$ATO_SEND_TITLE") || return 0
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

main "$@" 2>/dev/null
exit 0
