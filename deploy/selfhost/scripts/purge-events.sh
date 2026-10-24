#!/usr/bin/env bash
# Delete product events older than the retention period (default 90 days).
# DRY RUN by default: counts what would go and changes nothing.
#
#   ./scripts/purge-events.sh                  # count what is past retention (dry run)
#   ./scripts/purge-events.sh --apply          # delete it
#   ./scripts/purge-events.sh --days 30        # shorter retention (default 90, EVENTS_RETENTION_DAYS)
#
# Tables covered (same retention for all): app_events (migration 0015, APPEV-01) and
# client_errors (migration 0016, CLIENTERR-01).
# A table that does not exist yet (backend not migrated) is skipped with a warning.
# The events hold no IP, e-mail or free text (docs/SELF-HOSTING.md "Product events and
# statistics"); the retention is still a hard upper bound, enforced here.
#
# The database step is a command, replaceable for tests or another database:
#   EVENTS_SQL_CMD   reads SQL on stdin, prints plain rows (default: psql in the compose
#                    postgres container)
# Logs: journalctl -u travelmap-purge-events.service (with purge-timer.sh install events).
set -euo pipefail
# shellcheck source=SCRIPTDIR/lib/common.sh
. "$(dirname "$0")/lib/common.sh"

APPLY=0
DAYS="${EVENTS_RETENTION_DAYS:-90}"
while [ $# -gt 0 ]; do
  case "$1" in
    --apply) APPLY=1; shift ;;
    --dry-run) APPLY=0; shift ;;
    --days) DAYS="${2:-}"; shift 2 ;;
    -h|--help) sed -n '2,18p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "unknown argument '$1' (see --help)" ;;
  esac
done
[[ "$DAYS" =~ ^[0-9]+$ ]] && [ "$DAYS" -ge 1 ] || die "--days must be a whole number >= 1 (got '$DAYS')."

load_config
require_secrets

# Table names are fixed here, never read from input; DAYS is validated as an integer above.
TABLES=(app_events client_errors)

sql() {
  if [ -n "${EVENTS_SQL_CMD:-}" ]; then
    bash -c "$EVENTS_SQL_CMD"
  else
    compose exec -T postgres psql -U postgres -d travelmap -v ON_ERROR_STOP=1 -tA
  fi
}

total=0
for table in "${TABLES[@]}"; do
  exists="$(printf "SELECT to_regclass('public.%s') IS NOT NULL;\n" "$table" | sql)" \
    || die "Could not ask the database (is the stack up? see ./scripts/status.sh). Nothing deleted."
  if [ "$exists" != t ]; then
    warn "table $table does not exist yet (run ./scripts/deploy.sh to migrate); skipped."
    continue
  fi
  if [ "$APPLY" = 1 ]; then
    n="$(printf "WITH gone AS (DELETE FROM %s WHERE created_at < now() - interval '%s days' RETURNING 1) SELECT count(*) FROM gone;\n" "$table" "$DAYS" | sql)" \
      || die "Deleting from $table failed."
    say "  $table: deleted ${n:-0} row(s) older than ${DAYS} days"
  else
    n="$(printf "SELECT count(*) FROM %s WHERE created_at < now() - interval '%s days';\n" "$table" "$DAYS" | sql)" \
      || die "Counting $table failed."
    say "  $table: ${n:-0} row(s) older than ${DAYS} days [dry-run]"
  fi
  [[ "${n:-0}" =~ ^[0-9]+$ ]] && total=$((total + n))
done
if [ "$APPLY" = 1 ]; then
  ok "Purged $total event row(s) older than ${DAYS} days."
else
  ok "Dry run: nothing deleted ($total past retention). Re-run with --apply."
fi
