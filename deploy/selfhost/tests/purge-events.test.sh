#!/usr/bin/env bash
# Tests for deploy/selfhost/scripts/purge-events.sh against a stub database command
# (EVENTS_SQL_CMD reads SQL on stdin). No Docker or Postgres needed. The real SQL is
# exercised against Postgres by backend/src/observability/app-events-retention.test.ts.
#
#   bash deploy/selfhost/tests/purge-events.test.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPT="$HERE/../scripts/purge-events.sh"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
export NO_COLOR=1
export SELFHOST_ENV_FILE="$WORK/.env"
pass=0; failn=0
t_ok() { printf 'ok   %s\n' "$1"; pass=$((pass + 1)); }
t_fail() { printf 'FAIL %s\n' "$1"; [ -n "${2:-}" ] && printf '     %s\n' "$2"; failn=$((failn + 1)); }
expect_eq() { if [ "$2" = "$3" ]; then t_ok "$1"; else t_fail "$1" "expected '$2', got '$3'"; fi; }
expect_has() { case "$3" in *"$2"*) t_ok "$1" ;; *) t_fail "$1" "missing '$2' in: $3" ;; esac; }
expect_not_has() { case "$3" in *"$2"*) t_fail "$1" "unexpected '$2' in: $3" ;; *) t_ok "$1" ;; esac; }

cat > "$WORK/.env" <<EOF
HOST_MODE=single-host
PUBLIC_HOST=box.tail1234.ts.net
EMAIL_FROM=TravelMap <login@example.com>
POSTGRES_SUPERUSER_PASSWORD=x1
APP_DB_PASSWORD=x2
KC_DB_PASSWORD=x3
KC_ADMIN_PASSWORD=x5
OTP_SECRET=x4
EOF
chmod 600 "$WORK/.env"

# Stub database: logs every statement; answers the existence check with $STUB_EXISTS and
# the count/delete statements with $STUB_COUNT.
cat > "$WORK/db.sh" <<'STUB'
#!/usr/bin/env bash
sql="$(cat)"
printf '%s\n' "$sql" >> "$STUB_DIR/sql.log"
[ "${STUB_DB_FAIL:-0}" = 1 ] && { echo "psql: connection refused" >&2; exit 2; }
case "$sql" in
  *to_regclass*) printf '%s\n' "${STUB_EXISTS:-t}" ;;
  *) printf '%s\n' "${STUB_COUNT:-7}" ;;
esac
STUB
chmod +x "$WORK/db.sh"

new_case() {
  STUB_DIR="$WORK/case-$((pass + failn))-$RANDOM"; mkdir -p "$STUB_DIR"; : > "$STUB_DIR/sql.log"
  export STUB_DIR
  export EVENTS_SQL_CMD="$WORK/db.sh"
  unset STUB_DB_FAIL STUB_EXISTS STUB_COUNT EVENTS_RETENTION_DAYS
}
purge() { "$SCRIPT" "$@" 2>&1; }

# 1. Dry run (default): counts, never deletes.
new_case
out="$(purge)"; rc=$?
expect_eq "dry run exits 0" 0 "$rc"
expect_has "dry run reports the count and the default 90 days" "app_events: 7 row(s) older than 90 days [dry-run]" "$out"
expect_has "browser errors share the retention" "client_errors: 7 row(s) older than 90 days [dry-run]" "$out"
expect_not_has "dry run issues no DELETE" "DELETE" "$(cat "$STUB_DIR/sql.log")"

# 2. --apply deletes with the 90-day cutoff.
new_case
out="$(purge --apply)"; rc=$?
expect_eq "apply exits 0" 0 "$rc"
expect_has "apply deletes by created_at" "DELETE FROM app_events WHERE created_at < now() - interval '90 days'" "$(cat "$STUB_DIR/sql.log")"
expect_has "apply deletes browser errors too" "DELETE FROM client_errors WHERE created_at < now() - interval '90 days'" "$(cat "$STUB_DIR/sql.log")"
expect_has "apply reports the count" "app_events: deleted 7 row(s)" "$out"
expect_has "apply reports the total" "Purged 14 event row(s)" "$out"

# 3. --days and EVENTS_RETENTION_DAYS.
new_case
purge --apply --days 30 >/dev/null
expect_has "--days 30 is used" "interval '30 days'" "$(cat "$STUB_DIR/sql.log")"
new_case
EVENTS_RETENTION_DAYS=45 purge --apply >/dev/null
expect_has "EVENTS_RETENTION_DAYS is used" "interval '45 days'" "$(cat "$STUB_DIR/sql.log")"

# 4. Arguments are validated before anything touches the database (no SQL injection through --days).
new_case
for bad in 0 abc "1; DROP TABLE users" "-5" ""; do
  out="$(purge --apply --days "$bad")"; rc=$?
  expect_eq "--days '$bad' refused" 1 "$rc"
done
expect_eq "refused arguments never reach the database" "" "$(cat "$STUB_DIR/sql.log")"
out="$(purge --bogus)"; rc=$?
expect_eq "unknown argument refused" 1 "$rc"

# 5. A table that is not there yet is skipped, not an error.
new_case
export STUB_EXISTS=f
out="$(purge --apply)"; rc=$?
expect_eq "missing table exits 0" 0 "$rc"
expect_has "missing table is reported" "does not exist yet" "$out"
expect_not_has "missing table is not deleted from" "DELETE" "$(cat "$STUB_DIR/sql.log")"

# 6. Fail closed when the database cannot be asked.
new_case
export STUB_DB_FAIL=1
out="$(purge --apply)"; rc=$?
expect_eq "database failure exits non-zero" 1 "$rc"
expect_has "database failure explains" "Nothing deleted" "$out"

# 7. Default command: psql in the compose postgres container, SQL on stdin.
src="$(cat "$SCRIPT")"
expect_has "default command is psql in the compose postgres container" "compose exec -T postgres psql -U postgres -d travelmap -v ON_ERROR_STOP=1 -tA" "$src"

# 8. The timer script installs the events units (dry run prints them).
out="$(SYSTEMD_UNIT_DIR="$WORK/units" "$HERE/../scripts/purge-timer.sh" install events --dry-run 2>&1)"
expect_has "events service runs purge-events.sh --apply" "purge-events.sh --apply" "$out"
expect_has "events timer is daily" "OnCalendar=daily" "$out"
expect_not_has "events target leaves the unverified purge alone" "purge-unverified" "$out"

printf '\n%d passed, %d failed\n' "$pass" "$failn"
[ "$failn" -eq 0 ]
