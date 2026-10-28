#!/usr/bin/env bash
# One-screen summary of the backend's JSON logs (OBS-02). Read-only.
#
#   ./scripts/logs-report.sh                  # last 24h of the backend container
#   ./scripts/logs-report.sh --since 1h       # any `docker logs --since` value
#   ./scripts/logs-report.sh --file app.log   # a saved log, or `-` for stdin (no Docker needed)
#   ./scripts/logs-report.sh --json           # the same numbers as one JSON object (for scripts)
#
# Counts: 5xx responses and unhandled errors, 429s (rate limits), auth.jwt_rejected (with the
# most common reasons), slow requests, and use of the travelmap-recovery client
# (recovery.client_used / recovery.client_anomaly, docs/SELF-HOSTING.md "Recovery client alert").
# Request lines (5xx, 429, slow) exist only with LOG_REQUESTS=true; the other counts do not need it.
# Prints counts and names only: never a log line, an address, a token or a secret.
# Exit code 0 = report printed, 1 = at least one recovery.client_anomaly, 2 = bad arguments,
# 3 = the logs could not be read.
# Needs jq.
set -uo pipefail
# shellcheck source=SCRIPTDIR/lib/common.sh
. "$(dirname "$0")/lib/common.sh"

SINCE=24h
FILE=""
JSON=0
SLOW_MS="${LOGS_SLOW_MS:-1000}"
while [ $# -gt 0 ]; do
  case "$1" in
    --since) [ $# -ge 2 ] || { fail "--since needs a value"; exit 2; }; SINCE="$2"; shift 2 ;;
    --file) [ $# -ge 2 ] || { fail "--file needs a path (or -)"; exit 2; }; FILE="$2"; shift 2 ;;
    --json) JSON=1; shift ;;
    -h|--help) sed -n '2,/^set -uo/p' "$0" | sed '$d; s/^# \{0,1\}//'; exit 0 ;;
    *) fail "unknown argument '$1' (see --help)"; exit 2 ;;
  esac
done
case "$SINCE" in
  *[!0-9a-zA-Z]*|'') fail "--since must look like 30m, 24h or 2d (got '$SINCE')"; exit 2 ;;
esac
case "$SLOW_MS" in *[!0-9]*|'') SLOW_MS=1000 ;; esac
command -v jq >/dev/null 2>&1 || { fail "jq is not installed (apt install jq)"; exit 3; }

# One jq pass over the lines that are JSON objects ("docker compose logs" prefixes them with the
# service name; anything before the first brace is dropped, non-JSON lines are ignored).
# shellcheck disable=SC2016  # jq program, not shell
JQ_PROGRAM='
  [inputs | fromjson? | select(type == "object")] as $l
  | def n(f): [$l[] | select(f)] | length;
    def top(f): [$l[] | f] | group_by(.) | map({name: .[0], count: length}) | sort_by(-.count) | .[:5];
    def req: .event == "request";
    def code: ((.status | tonumber?) // 0);
  {
    lines: ($l | length),
    http_5xx: n(req and code >= 500),
    unhandled_errors: n(.event == "http.unhandled_error"),
    status_429: n(req and code == 429),
    ratelimit_exceeded: n(.event == "ratelimit.exceeded"),
    ratelimit_policies: top(select(.event == "ratelimit.exceeded") | (.policy // "unknown" | tostring)),
    jwt_rejected: n(.event == "auth.jwt_rejected"),
    jwt_reasons: top(select(.event == "auth.jwt_rejected") | (.reason // "unknown" | tostring | .[0:60])),
    slow_requests: n(req and ((.ms | tonumber?) // 0) >= $slow),
    recovery: {
      used: n(.event == "recovery.client_used"),
      by_operation: top(select(.event == "recovery.client_used") | (.operation // "unknown" | tostring)),
      anomalies: n(.event == "recovery.client_anomaly"),
      last_anomaly: ([$l[] | select(.event == "recovery.client_anomaly") | .ts] | max),
      token_failed: n(.event == "recovery.keycloak_token_failed")
    }
  }'

read_logs() {
  if [ -n "$FILE" ]; then
    if [ "$FILE" = "-" ]; then cat; else cat -- "$FILE"; fi
  else
    load_config >/dev/null 2>&1 || return 1
    compose logs --no-color --no-log-prefix --since "$SINCE" backend 2>&1
  fi
}

if [ -n "$FILE" ] && [ "$FILE" != "-" ] && [ ! -r "$FILE" ]; then
  fail "cannot read $FILE"; exit 3
fi
raw="$(read_logs)" || { fail "could not read the backend logs (is the stack configured and Docker running?)"; exit 3; }
report="$(printf '%s\n' "$raw" | sed 's/^[^{]*//' | jq -Rn --argjson slow "$SLOW_MS" "$JQ_PROGRAM")" \
  || { fail "could not parse the logs"; exit 3; }
source_label="$SINCE"; [ -z "$FILE" ] || source_label="file"
report="$(printf '%s' "$report" | jq -c --arg since "$source_label" '. + {source: $since}')"

anomalies="$(printf '%s' "$report" | jq -r '.recovery.anomalies')"

if [ "$JSON" = 1 ]; then
  printf '%s\n' "$report"
  [ "$anomalies" -eq 0 ] || exit 1
  exit 0
fi

g() { printf '%s' "$report" | jq -r "$1"; }
names() { printf '%s' "$report" | jq -r "$1 | map(\"\(.name) x\(.count)\") | join(\", \")"; }

if [ -n "$FILE" ]; then scope="from $FILE"; else scope="backend, last $SINCE"; fi
step "Log report ($scope; $(g .lines) JSON lines)"
if [ "$(g .lines)" -eq 0 ]; then
  warn "no JSON log lines found (nothing logged in that time, or the container has no output yet)"
fi
say "  5xx responses:          $(g .http_5xx)   (needs LOG_REQUESTS=true)"
say "  unhandled errors:       $(g .unhandled_errors)"
say "  429 responses:          $(g .status_429)   (needs LOG_REQUESTS=true)"
say "  rate limit hits:        $(g .ratelimit_exceeded)$([ "$(g .ratelimit_exceeded)" -eq 0 ] || printf '   (%s)' "$(names .ratelimit_policies)")"
say "  auth.jwt_rejected:      $(g .jwt_rejected)$([ "$(g .jwt_rejected)" -eq 0 ] || printf '   (%s)' "$(names .jwt_reasons)")"
say "  slow requests (>=${SLOW_MS} ms): $(g .slow_requests)   (needs LOG_REQUESTS=true)"
say "  recovery client used:   $(g .recovery.used)$([ "$(g .recovery.used)" -eq 0 ] || printf '   (%s)' "$(names .recovery.by_operation)")"
if [ "$(g .recovery.token_failed)" -gt 0 ]; then
  warn "recovery client token refused $(g .recovery.token_failed) time(s): rotated or wrong KEYCLOAK_RECOVERY_CLIENT_SECRET, or Keycloak down"
fi
if [ "$anomalies" -gt 0 ]; then
  fail "recovery client anomaly: $anomalies burst(s) above RECOVERY_ALERT_THRESHOLD, last at $(g .recovery.last_anomaly). Were those password resets yours? docs/SELF-HOSTING.md 'Recovery client alert'"
  exit 1
fi
ok "no recovery client anomaly"
exit 0
