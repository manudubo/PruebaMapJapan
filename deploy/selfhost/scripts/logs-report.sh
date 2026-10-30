#!/usr/bin/env bash
# One-screen summary of the backend's JSON logs (OBS-02, RECOVERY-ALERT-01). Read-only: changes nothing.
#
#   ./scripts/logs-report.sh                  # the last 24h of `docker compose logs backend`
#   ./scripts/logs-report.sh --since 7d       # any `docker compose logs --since` value
#   ./scripts/logs-report.sh backend.log      # a saved log: one JSON object per line (a `docker compose logs`
#   ./scripts/logs-report.sh --file backend.log   # capture with its "backend-1  | " prefix works too)
#   ./scripts/logs-report.sh - < backend.log  # standard input (also: --file -)
#   ./scripts/logs-report.sh --json           # the counts as one JSON object (for scripts, alert-hook.sh)
#
# Prints the counts (5xx and unhandled errors, 429s, rate limit hits, auth.jwt_rejected with the most common
# reasons, slow requests, use of the travelmap-recovery client: docs/SELF-HOSTING.md "Recovery client alert"),
# then 5xx, 429 and 401/403 by route, ratelimit.exceeded by policy and the slowest routes (n, p50, p95, max).
# Only counters, route patterns (":id", never real ids), status codes, policy names, operation names and
# rejection reasons are printed: never e-mail addresses, tokens, IP addresses, query strings or request ids.
# Lines that are not JSON are ignored. Needs jq.
# Exit code 0 = report printed, 1 = at least one recovery.client_anomaly, 2 = bad arguments,
# 3 = the logs could not be read.
set -uo pipefail
# shellcheck source=SCRIPTDIR/lib/common.sh
. "$(dirname "$0")/lib/common.sh"

SINCE=24h
FILE=""
JSON=0
SLOW_MS="${LOGS_SLOW_MS:-1000}"
while [ $# -gt 0 ]; do
  case "$1" in
    --since) [ $# -ge 2 ] || { fail "--since needs a value (for example 24h or 7d)"; exit 2; }; SINCE="$2"; shift 2 ;;
    --since=*) SINCE="${1#--since=}"; shift ;;
    --file) [ $# -ge 2 ] || { fail "--file needs a path (or -)"; exit 2; }; FILE="$2"; shift 2 ;;
    --json) JSON=1; shift ;;
    -h|--help) sed -n '2,/^set -uo/p' "$0" | sed '$d; s/^# \{0,1\}//'; exit 0 ;;
    -) FILE="-"; shift ;;
    -*) fail "unknown option '$1' (see --help)"; exit 2 ;;
    *) [ -z "$FILE" ] || { fail "only one log file at a time"; exit 2; }; FILE="$1"; shift ;;
  esac
done
case "$SINCE" in
  ''|*[!0-9A-Za-z.:+-]*) fail "--since '$SINCE' is not a duration or a timestamp (for example 30m, 24h or 2d)"; exit 2 ;;
esac
case "$SLOW_MS" in *[!0-9]*|'') SLOW_MS=1000 ;; esac
command -v jq >/dev/null 2>&1 || { fail "jq is not installed (apt install jq)"; exit 3; }

# One jq pass over the lines that are JSON objects ("docker compose logs" prefixes them with the
# service name; anything before the first brace is dropped, non-JSON lines are ignored).
# shellcheck disable=SC2016  # jq program, not shell
JQ_PROGRAM='
  [inputs | fromjson? | select(type == "object")] as $l
  | def n(f): [$l[] | select(f)] | length;
    def top(f): [$l[] | f | tostring | gsub("[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+"; "[email]") | gsub("eyJ[A-Za-z0-9_.-]+"; "[jwt]")] | group_by(.) | map({name: .[0], count: length}) | sort_by(-.count) | .[:5];
    def req: .event == "request" or .event == "http.request";
    def code: ((.status | tonumber?) // 0);
  {
    lines: ($l | length),
    http_5xx: n(req and code >= 500),
    unhandled_errors: n(.event == "http.unhandled_error"),
    status_429: n(req and code == 429),
    ratelimit_exceeded: n(.event == "ratelimit.exceeded"),
    ratelimit_policies: top(select(.event == "ratelimit.exceeded") | (.policy // "unknown")),
    jwt_rejected: n(.event == "auth.jwt_rejected"),
    jwt_reasons: top(select(.event == "auth.jwt_rejected") | ((.reason // "unknown") | tostring | .[0:60])),
    slow_requests: n(req and (((.ms // .duration_ms) | tonumber?) // 0) >= $slow),
    recovery: {
      used: n(.event == "recovery.client_used"),
      by_operation: top(select(.event == "recovery.client_used") | (.operation // "unknown")),
      anomalies: n(.event == "recovery.client_anomaly"),
      last_anomaly: ([$l[] | select(.event == "recovery.client_anomaly") | .ts] | max),
      token_failed: n(.event == "recovery.keycloak_token_failed")
    }
  }'

# The detail sections (by route, by policy, slowest routes). Constant program: log content never reaches a command line.
read -r -d '' PROGRAM <<'JQ' || true
def pct($p): if length == 0 then null else .[((length * $p) | ceil) - 1] end;
# Defence in depth: the backend already scrubs its fields, this keeps a stray address or token out of the report.
def safe: tostring | gsub("[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+"; "[email]") | gsub("eyJ[A-Za-z0-9_.-]+"; "[jwt]") | .[0:80];
def counts(f): [ .[] | f | safe ] | group_by(.) | map({key: .[0], n: length}) | sort_by(-.n) | .[0:10];
def section($title; $rows):
  "", $title, (if ($rows | length) == 0 then "  none" else ($rows[] | "  \(.n)\t\(.key)") end);
[ inputs | fromjson? | select(type == "object") ] as $all
| ($all | map(select(.event == "http.request" and (.status | type) == "number"))) as $req
| "Backend log summary",
  "  JSON lines read: \($all | length), http.request lines: \($req | length)",
  section("5xx responses (count, method route status)";
    $req | map(select(.status >= 500)) | counts("\(.method) \(.route) \(.status)")),
  section("429 responses (count, method route)";
    $req | map(select(.status == 429)) | counts("\(.method) \(.route)")),
  section("401 and 403 responses (count, method route status)";
    $req | map(select(.status == 401 or .status == 403)) | counts("\(.method) \(.route) \(.status)")),
  section("auth.jwt_rejected (count, reason)";
    $all | map(select(.event == "auth.jwt_rejected")) | counts((.reason // "unknown") | tostring)),
  section("ratelimit.exceeded (count, policy / bucket kind)";
    $all | map(select(.event == "ratelimit.exceeded")) | counts("\(.policy // "unknown") / \(.bucket // "?")")),
  "",
  "ratelimit.store_error lines: \($all | map(select(.event == "ratelimit.store_error")) | length)",
  "",
  "Slowest routes by p95 (n, p50 ms, p95 ms, max ms, method route)",
  ( $req | map(select((.duration_ms | type) == "number"))
    | group_by("\(.method) \(.route)")
    | map(. as $g | ($g | map(.duration_ms) | sort) as $d
          | {key: ("\($g[0].method) \($g[0].route)" | safe), n: ($d | length), p50: ($d | pct(0.5)), p95: ($d | pct(0.95)), max: $d[-1]})
    | sort_by(-.p95) | .[0:10][]
    | "  \(.n)\t\(.p50)\t\(.p95)\t\(.max)\t\(.key)" )
JQ

# Drop the `docker compose logs` prefix ("backend-1  | ") and everything that is not a JSON object line.
strip_prefix() { sed -e 's/^[^{]*{/{/' -e '/^{/!d'; }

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
lines="$(printf '%s\n' "$raw" | strip_prefix)"
report="$(printf '%s\n' "$lines" | jq -Rn --argjson slow "$SLOW_MS" "$JQ_PROGRAM")" \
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

if [ -n "$FILE" ]; then scope="from a log file"; else scope="backend, last $SINCE"; fi
step "Log report ($scope; $(g .lines) JSON lines)"
if [ "$(g .lines)" -eq 0 ]; then
  warn "no JSON log lines found (nothing logged in that time, or the container has no output yet)"
fi
say "  5xx responses:          $(g .http_5xx)"
say "  unhandled errors:       $(g .unhandled_errors)"
say "  429 responses:          $(g .status_429)"
say "  rate limit hits:        $(g .ratelimit_exceeded)$([ "$(g .ratelimit_exceeded)" -eq 0 ] || printf '   (%s)' "$(names .ratelimit_policies)")"
say "  auth.jwt_rejected:      $(g .jwt_rejected)$([ "$(g .jwt_rejected)" -eq 0 ] || printf '   (%s)' "$(names .jwt_reasons)")"
say "  slow requests (>=${SLOW_MS} ms): $(g .slow_requests)"
say "  recovery client used:   $(g .recovery.used)$([ "$(g .recovery.used)" -eq 0 ] || printf '   (%s)' "$(names .recovery.by_operation)")"
if [ "$(g .recovery.token_failed)" -gt 0 ]; then
  warn "recovery client token refused $(g .recovery.token_failed) time(s): rotated or wrong KEYCLOAK_RECOVERY_CLIENT_SECRET, or Keycloak down"
fi

printf '%s\n' "$lines" | jq -n -r -R "$PROGRAM" || { fail "could not parse the logs"; exit 3; }

if [ "$anomalies" -gt 0 ]; then
  fail "recovery client anomaly: $anomalies burst(s) above RECOVERY_ALERT_THRESHOLD, last at $(g .recovery.last_anomaly). Were those password resets yours? docs/SELF-HOSTING.md 'Recovery client alert'"
  exit 1
fi
ok "no recovery client anomaly"
exit 0
