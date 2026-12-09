#!/usr/bin/env bash
# External uptime signal (RESILIENCE-03). The server runs behind one Tailscale Funnel, so when the server, the
# Funnel or the network is down NOTHING on the server can tell you. This script is the "dead man's switch" half:
# every few minutes it checks the PUBLIC site and pings a free external monitor (healthchecks.io, Uptime Kuma push
# monitor, or any URL that accepts a GET). The monitor alerts you (mail, push, Telegram...) when the pings STOP,
# which is exactly what happens when the machine or the Funnel is down. OFF unless HEALTHCHECK_PING_URL is set;
# it installs nothing; no account, URL or secret is stored in the repository.
#
#   ./scripts/healthcheck-ping.sh              # check the public site, then ping success or failure
#   ./scripts/healthcheck-ping.sh --dry-run    # check the site, print what would be pinged, ping nothing
#   ./scripts/healthcheck-ping.sh --check-only # check the site only (exit code), no ping at all
#
# Settings (.env or environment; all optional):
#   HEALTHCHECK_PING_URL=https://hc-ping.com/<uuid>   the monitor's ping URL. A SECRET: never printed.
#                           A failed check pings "<URL>/fail" (the healthchecks.io convention; Uptime Kuma push
#                           monitors take "?status=down", set HEALTHCHECK_FAIL_SUFFIX='?status=down' for those).
#   HEALTHCHECK_FAIL_SUFFIX=/fail   appended to the ping URL on failure (default /fail)
#   HEALTHCHECK_URL=        what to check; default <API_PUBLIC_URL>/health/ready (the API, through the Funnel)
#   HEALTHCHECK_TIMEOUT=15  seconds per request
#
# Exit code 0 = site OK (and ping sent when configured), 1 = site check failed, 2 = bad settings,
# 3 = the site is OK but the ping could not be delivered.
# Free options and the 5-minute timer: docs/SELF-HOSTING.md "Uptime alert" and
# deploy/selfhost/systemd/examples/travelmap-healthcheck.{service,timer}.example (no script installs them).
set -uo pipefail
# shellcheck source=SCRIPTDIR/lib/common.sh
. "$(dirname "$0")/lib/common.sh"

CHECK_ONLY=0
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=1; shift ;;
    --check-only) CHECK_ONLY=1; shift ;;
    -h|--help) sed -n '2,/^set -uo/p' "$0" | sed '$d; s/^# \{0,1\}//'; exit 0 ;;
    *) fail "unknown argument '$1' (see --help)"; exit 2 ;;
  esac
done

load_env_file "$ENV_FILE" || true
PING="${HEALTHCHECK_PING_URL:-}"
FAIL_SUFFIX="${HEALTHCHECK_FAIL_SUFFIX-/fail}"
TIMEOUT="${HEALTHCHECK_TIMEOUT:-15}"
case "$TIMEOUT" in *[!0-9]*|'') fail "HEALTHCHECK_TIMEOUT must be a whole number of seconds"; exit 2 ;; esac
if [ -n "$PING" ]; then
  [[ "$PING" =~ ^https?://[^[:space:]/]+(/[^[:space:]]*)?$ ]] || { fail "HEALTHCHECK_PING_URL must be a http(s) URL (the value is not shown)"; exit 2; }
  [[ "$FAIL_SUFFIX" =~ ^[^[:space:]]*$ ]] || { fail "HEALTHCHECK_FAIL_SUFFIX must not contain spaces"; exit 2; }
elif [ "$CHECK_ONLY" = 0 ]; then
  say "HEALTHCHECK_PING_URL is not set: checking only, nothing will be pinged (docs/SELF-HOSTING.md 'Uptime alert')."
  CHECK_ONLY=1
fi

TARGET="${HEALTHCHECK_URL:-}"
if [ -z "$TARGET" ]; then
  # Same derivation as every other script (HOST_MODE, PUBLIC_HOST, DOMAIN); needs no running Docker.
  derive_config >/dev/null 2>&1 || { fail "could not derive the public URL from $ENV_FILE (set HEALTHCHECK_URL instead)"; exit 2; }
  TARGET="${API_PUBLIC_URL:-}/health/ready"
fi
[[ "$TARGET" =~ ^https?://[^[:space:]]+$ ]] || { fail "HEALTHCHECK_URL must be a http(s) URL"; exit 2; }

# The check: a real GET through the public path, body not read. Only the status code is judged.
code="$(curl -s -o /dev/null -w '%{http_code}' --max-time "$TIMEOUT" "$TARGET" 2>/dev/null || true)"
code="${code:-000}"
healthy=0
[ "$code" = 200 ] && healthy=1
[ "$healthy" = 1 ] && ok "$TARGET answers 200" || fail "$TARGET answers $code (000 = no connection: server, Funnel or network down)"

[ "$CHECK_ONLY" = 1 ] && { [ "$healthy" = 1 ] && exit 0 || exit 1; }

url="$PING"; what="success"
if [ "$healthy" = 0 ]; then url="$PING$FAIL_SUFFIX"; what="failure"; fi
host="${PING#*://}"; host="${host%%/*}"
if [ "$DRY_RUN" = 1 ]; then
  say "[dry-run] would ping $what to $host (the URL is a secret and is not shown)"
  [ "$healthy" = 1 ] && exit 0 || exit 1
fi
# -f: an HTTP error from the monitor is a delivery failure too. The URL is never printed.
if curl -fsS --max-time "$TIMEOUT" -o /dev/null "$url" 2>/dev/null; then
  ok "pinged $what to $host"
else
  fail "the $what ping was NOT delivered (host $host; the URL is not shown)"
  [ "$healthy" = 1 ] && exit 3 || exit 1
fi
[ "$healthy" = 1 ] && exit 0 || exit 1
