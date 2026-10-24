#!/usr/bin/env bash
# Tests for deploy/selfhost/scripts/stats.sh against a stub database command (STATS_SQL_CMD reads SQL on
# stdin). No Docker or Postgres needed. The queries themselves run on real Postgres in
# backend/src/observability/stats-sql.test.ts.
#
#   bash deploy/selfhost/tests/stats.test.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPT="$HERE/../scripts/stats.sh"
SQL_DIR="$HERE/../sql"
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

write_env() { # $1 = EVENTS_HMAC_SECRET value
  cat > "$WORK/.env" <<EOF
HOST_MODE=single-host
PUBLIC_HOST=box.tail1234.ts.net
EMAIL_FROM=TravelMap <login@example.com>
POSTGRES_SUPERUSER_PASSWORD=x1
APP_DB_PASSWORD=x2
KC_DB_PASSWORD=x3
KC_ADMIN_PASSWORD=x5
OTP_SECRET=x4
EVENTS_HMAC_SECRET=$1
EOF
  chmod 600 "$WORK/.env"
}
SECRET="$(printf 'k%.0s' $(seq 1 40))"

# Stub database: logs every statement with the variables it was given; answers the existence checks.
cat > "$WORK/db.sh" <<'STUB'
#!/usr/bin/env bash
sql="$(cat)"
printf 'days=%s weeks=%s :: %s\n' "$days" "$weeks" "$(printf '%s' "$sql" | grep -v '^--' | tr '\n' ' ')" >> "$STUB_DIR/sql.log"
[ "${STUB_DB_FAIL:-0}" = 1 ] && { echo "psql: connection refused" >&2; exit 2; }
case "$sql" in
  *"to_regclass('public.app_events')"*) printf '%s\n' "${STUB_APP_EVENTS:-t}" ;;
  *"to_regclass('public.client_errors')"*) printf '%s\n' "${STUB_CLIENT_ERRORS:-t}" ;;
  *) printf 'table-from-%s\n' "$(printf '%s' "$sql" | grep -o 'FROM [a-z_]*' | head -1 | tr ' ' '-')" ;;
esac
STUB
chmod +x "$WORK/db.sh"

new_case() {
  STUB_DIR="$WORK/case-$((pass + failn))-$RANDOM"; mkdir -p "$STUB_DIR"; : > "$STUB_DIR/sql.log"
  export STUB_DIR
  export STATS_SQL_CMD="$WORK/db.sh"
  unset STUB_DB_FAIL STUB_APP_EVENTS STUB_CLIENT_ERRORS
  write_env "$SECRET"
}
stats() { "$SCRIPT" "$@" 2>&1; }

# 1. Default run: the three sections, default windows, exit 0.
new_case
out="$(stats)"; rc=$?
expect_eq "default run exits 0" 0 "$rc"
expect_has "events section" "== Events per day, last 14 days (UTC) ==" "$out"
expect_has "active users section" "== Active users per week, last 8 weeks (ISO weeks, UTC) ==" "$out"
expect_has "errors section" "== Browser errors per day, last 14 days (UTC) ==" "$out"
expect_has "top errors section" "== Most frequent browser errors, last 14 days ==" "$out"
expect_has "events query ran" "FROM generate_series" "$(cat "$STUB_DIR/sql.log")"
expect_has "windows reach the queries as variables" "days=14 weeks=8" "$(cat "$STUB_DIR/sql.log")"
expect_has "ends read-only" "Done (read only)" "$out"
expect_not_has "no warning with a secret set" "EVENTS_HMAC_SECRET is not set" "$out"

# 2. Windows.
new_case
stats --days 30 --weeks 12 >/dev/null
expect_has "--days and --weeks are passed on" "days=30 weeks=12" "$(cat "$STUB_DIR/sql.log")"
new_case
for bad in "--days 0" "--days 91" "--days abc" "--weeks 0" "--weeks 14" "--weeks x" "--days" "--bogus"; do
  # shellcheck disable=SC2086
  out="$(stats $bad)"; rc=$?
  expect_eq "refused: $bad" 1 "$rc"
done
expect_eq "refused arguments never reach the database" "" "$(cat "$STUB_DIR/sql.log")"

# 3. Migrations not applied.
new_case
export STUB_APP_EVENTS=f
out="$(stats)"; rc=$?
expect_eq "no app_events: exit 1" 1 "$rc"
expect_has "no app_events: says to migrate" "migration 0015" "$out"
new_case
export STUB_CLIENT_ERRORS=f
out="$(stats)"; rc=$?
expect_eq "no client_errors: still exit 0" 0 "$rc"
expect_has "no client_errors: says so" "table client_errors does not exist yet" "$out"
expect_not_has "no client_errors: the error queries are not run" "client_errors c" "$(cat "$STUB_DIR/sql.log")"

# 4. Database down: fail with a clear message.
new_case
export STUB_DB_FAIL=1
out="$(stats)"; rc=$?
expect_eq "database failure exits non-zero" 1 "$rc"
expect_has "database failure explains" "Could not ask the database" "$out"

# 5. No secret: the active-user column cannot work, and the output says why.
new_case
write_env ""
out="$(stats)"
expect_has "warns that actors need the secret" "EVENTS_HMAC_SECRET is not set" "$out"
write_env "short"
out="$(stats)"
expect_has "a short secret also warns" "EVENTS_HMAC_SECRET is not set" "$out"
expect_not_has "the secret value is never printed" "short" "$(printf '%s' "$out" | grep -v 'EVENTS_HMAC_SECRET')"

# 6. The default command is read-only psql in the compose postgres container; the queries only read.
src="$(cat "$SCRIPT")"
expect_has "default command is psql in the compose postgres container" "postgres \\
      psql -U postgres -d travelmap -v ON_ERROR_STOP=1 -v \"days=\$DAYS\" -v \"weeks=\$WEEKS\"" "$src"
expect_has "the session is read-only" "default_transaction_read_only=on" "$src"
for f in "$SQL_DIR"/stats-*.sql; do
  body="$(grep -v '^--' "$f")"
  if printf '%s' "$body" | grep -qiE '\b(insert|update|delete|drop|alter|truncate|create|grant)\b'; then
    t_fail "$(basename "$f") only reads" "$(printf '%s' "$body" | grep -iE '\b(insert|update|delete|drop|alter|truncate|create|grant)\b' | head -2)"
  else
    t_ok "$(basename "$f") only reads"
  fi
  # An actor hash may be counted, never selected.
  rest="$(printf '%s' "$body" | sed -e 's/count(DISTINCT e\.actor)//g' -e 's/e\.actor IS NULL//g' -e 's/events_without_actor//g')"
  case "$rest" in *actor*) t_fail "$(basename "$f") never selects an actor" "$rest" ;; *) t_ok "$(basename "$f") never selects an actor" ;; esac
done

printf '\n%d passed, %d failed\n' "$pass" "$failn"
[ "$failn" -eq 0 ]
