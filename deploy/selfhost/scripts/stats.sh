#!/usr/bin/env bash
# Owner statistics: product events per day, active users per week, browser errors. READ ONLY.
#
#   ./scripts/stats.sh                   # last 14 days of events and errors, last 8 weeks of active users
#   ./scripts/stats.sh --days 30 --weeks 12
#
# Run it ON THE SERVER (ssh, or a terminal on it). It asks the local Postgres container through
# `docker compose exec` with the session set read-only, and prints tables. There is deliberately NO
# HTTP endpoint for this: nothing new is reachable from Funnel or from the tailnet, so there is no
# route to gate, no header to trust and nothing to forget to close (docs/SELF-HOSTING.md,
# "Product events and statistics").
#
# What it shows (UTC days and ISO weeks):
#   1. events per day by type: signup_verified, trip_created, trip_shared, trip_deleted, otp_failed, ratelimit
#   2. active users per week: distinct pseudonymous actors (HMAC hashes, never printed), plus the events
#      that carry no actor and so cannot be attributed
#   3. browser errors per day and the ten most frequent ones (needs migration 0016; skipped before it)
# The queries are the files in deploy/selfhost/sql/ (:days and :weeks are psql variables).
#
# The database step is a command, replaceable for tests or another database:
#   STATS_SQL_CMD   reads SQL on stdin, gets the variables as `days=N weeks=N` in the environment
#                   (default: psql in the compose postgres container, read-only session)
set -euo pipefail
# shellcheck source=SCRIPTDIR/lib/common.sh
. "$(dirname "$0")/lib/common.sh"

DAYS=14
WEEKS=8
while [ $# -gt 0 ]; do
  case "$1" in
    --days) DAYS="${2:-}"; shift 2 ;;
    --weeks) WEEKS="${2:-}"; shift 2 ;;
    -h|--help) sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "unknown argument '$1' (see --help)" ;;
  esac
done
[[ "$DAYS" =~ ^[0-9]+$ ]] && [ "$DAYS" -ge 1 ] && [ "$DAYS" -le 90 ] || die "--days must be a whole number from 1 to 90 (got '$DAYS'): events are kept 90 days."
[[ "$WEEKS" =~ ^[0-9]+$ ]] && [ "$WEEKS" -ge 1 ] && [ "$WEEKS" -le 13 ] || die "--weeks must be a whole number from 1 to 13 (got '$WEEKS'): events are kept 90 days."

load_config
require_secrets

SQL_DIR="$SELFHOST_DIR/sql"

# psql: aligned tables, stop at the first error, read-only session (a typo here cannot change data).
sql() {
  if [ -n "${STATS_SQL_CMD:-}" ]; then
    days="$DAYS" weeks="$WEEKS" bash -c "$STATS_SQL_CMD"
  else
    compose exec -T -e PGOPTIONS='-c default_transaction_read_only=on' postgres \
      psql -U postgres -d travelmap -v ON_ERROR_STOP=1 -v "days=$DAYS" -v "weeks=$WEEKS" -P footer=off
  fi
}
run_file() { sql < "$SQL_DIR/$1"; }
sql_plain() {
  if [ -n "${STATS_SQL_CMD:-}" ]; then
    days="$DAYS" weeks="$WEEKS" bash -c "$STATS_SQL_CMD"
  else
    compose exec -T -e PGOPTIONS='-c default_transaction_read_only=on' postgres \
      psql -U postgres -d travelmap -v ON_ERROR_STOP=1 -tA
  fi
}

ASKED="Could not ask the database (is the stack up? see ./scripts/status.sh)."
table_exists() {
  local answer
  answer="$(printf "SELECT to_regclass('public.%s') IS NOT NULL;\n" "$1" | sql_plain)" || die "$ASKED"
  [ "$answer" = t ]
}

say ""
say "== Events per day, last $DAYS days (UTC) =="
table_exists app_events || die "table app_events does not exist: run ./scripts/deploy.sh (migration 0015) first."
run_file stats-events-daily.sql || die "$ASKED"

say ""
say "== Active users per week, last $WEEKS weeks (ISO weeks, UTC) =="
run_file stats-active-weekly.sql || die "$ASKED"
if ! grep -q '^EVENTS_HMAC_SECRET=.\{32,\}' "$ENV_FILE" 2>/dev/null; then
  warn "EVENTS_HMAC_SECRET is not set (or shorter than 32 characters) in .env: events carry no actor, so active_users stays 0."
fi

say ""
say "== Browser errors per day, last $DAYS days (UTC) =="
if table_exists client_errors; then
  run_file stats-errors-daily.sql || die "$ASKED"
  say ""
  say "== Most frequent browser errors, last $DAYS days =="
  run_file stats-errors-top.sql || die "$ASKED"
else
  say "(table client_errors does not exist yet: run ./scripts/deploy.sh to migrate)"
fi
say ""
ok "Done (read only)."
