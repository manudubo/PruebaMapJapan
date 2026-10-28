#!/usr/bin/env bash
# Summary of the backend JSON logs (OBS-02). Read-only: changes nothing.
#
#   ./scripts/logs-report.sh                  # the last 24h of `docker compose logs backend`
#   ./scripts/logs-report.sh --since 7d       # another window (any `docker compose logs --since` value)
#   ./scripts/logs-report.sh backend.log      # a file with one JSON object per line (a `docker compose logs`
#                                             # capture with its "backend-1  | " prefix works too)
#   ./scripts/logs-report.sh - < backend.log  # standard input
#
# Prints the lines read, then 5xx, 429 and 401/403 by route, auth.jwt_rejected by reason,
# ratelimit.exceeded by policy and the slowest routes (n, p50, p95, max of duration_ms).
# Only counters, route patterns (":id", never real ids), status codes, policy names and rejection
# reasons are printed: never e-mail addresses, tokens, IP addresses, query strings or request ids.
# Lines that are not JSON are ignored. Needs jq. Exit code 0: a report is not a check.
set -uo pipefail
# shellcheck source=SCRIPTDIR/lib/common.sh
. "$(dirname "$0")/lib/common.sh"

SINCE="24h"; SRC=""
while [ $# -gt 0 ]; do
  case "$1" in
    -h|--help) sed -n '2,14p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    --since) [ $# -ge 2 ] || die "--since needs a value (for example 24h or 7d)."; SINCE="$2"; shift 2 ;;
    --since=*) SINCE="${1#--since=}"; shift ;;
    -) SRC="-"; shift ;;
    -*) die "unknown option '$1' (see --help)." ;;
    *) [ -z "$SRC" ] || die "only one log file at a time."; SRC="$1"; shift ;;
  esac
done
command -v jq >/dev/null 2>&1 || die "jq is needed (apt install jq, brew install jq)."
case "$SINCE" in ''|*[!0-9A-Za-z.:+-]*) die "--since '$SINCE' is not a duration or a timestamp (for example 24h, 7d)." ;; esac

# Constant program: log content never reaches a command line.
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

if [ -z "$SRC" ]; then
  load_config
  logs="$(compose logs --no-color --since "$SINCE" backend 2>/dev/null)" \
    || die "could not read the backend logs (is the stack up? ./scripts/status.sh)."
  printf '%s\n' "$logs" | strip_prefix | jq -n -r -R "$PROGRAM"
elif [ "$SRC" = "-" ]; then
  strip_prefix | jq -n -r -R "$PROGRAM"
else
  [ -r "$SRC" ] || die "cannot read '$SRC'."
  strip_prefix < "$SRC" | jq -n -r -R "$PROGRAM"
fi
