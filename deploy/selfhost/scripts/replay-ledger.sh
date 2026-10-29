#!/usr/bin/env bash
# Delete again the accounts that were deleted after a backup was made (ACC-01).
#
#   ./scripts/replay-ledger.sh --app        # delete their app rows (the data goes by cascade)
#   ./scripts/replay-ledger.sh --keycloak   # delete their Keycloak users (Keycloak must be running)
#   ./scripts/replay-ledger.sh --app --keycloak
#   --dry-run   list how many ids would be replayed, change nothing
#
# restore.sh runs this after it restores a backup, so a person who deleted their account is not brought back
# by an older backup: --app right after the app database is restored (before the backend starts) and
# --keycloak once Keycloak is healthy (before the backend starts). Run by hand after a restore that did
# not use restore.sh. Idempotent: an id that is already gone changes nothing.
#
# The ledger is one line per deleted account, `<keycloak id> <UTC time>`, written by the backend into the
# `ledger` Docker volume, which no backup contains and no rotation touches (docs/SELF-HOSTING.md,
# "Deleting an account"). Nothing but random ids is read or printed: no e-mail, no name.
#
# Fail closed: if the ledger cannot be read, or one delete fails, the script stops with a non-zero exit and
# restore.sh leaves the backend stopped, because starting it would serve the people the ledger says are gone.
# Replaceable for tests:
#   LEDGER_READ_CMD        prints the ledger (default: from the backend container or the ledger volume)
#   LEDGER_DB_DELETE_CMD   deletes the app row of keycloak id "$1"
#   LEDGER_KC_DELETE_CMD   deletes the Keycloak user "$1" (404 must exit 0)
set -euo pipefail
# shellcheck source=SCRIPTDIR/lib/common.sh
. "$(dirname "$0")/lib/common.sh"

DO_APP=0; DO_KC=0
while [ $# -gt 0 ]; do
  case "$1" in
    --app) DO_APP=1; shift ;;
    --keycloak) DO_KC=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) sed -n '2,/^set -euo/p' "$0" | sed '$d; s/^# \{0,1\}//'; exit 0 ;;
    *) die "unknown argument '$1' (see --help)" ;;
  esac
done
[ "$DO_APP" = 1 ] || [ "$DO_KC" = 1 ] || die "Say what to replay: --app and/or --keycloak (see --help)."

load_config
PG="$COMPOSE_PROJECT_NAME-postgres"
BACKEND="$COMPOSE_PROJECT_NAME-backend"
VOLUME="${COMPOSE_PROJECT_NAME}_ledger"
LEDGER_ID_RE='^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$'  # a Keycloak id; anything else is not replayed

# The ledger text. Absent ledger (no account was ever deleted, or no volume) is an empty list, not an error;
# a ledger that exists and cannot be read is an error.
read_ledger() {
  if [ -n "${LEDGER_READ_CMD:-}" ]; then bash -c "$LEDGER_READ_CMD"; return; fi
  if docker inspect "$BACKEND" >/dev/null 2>&1; then
    # docker cp works on a stopped container. "No such file" = no deletion yet; any other failure is an error.
    local tmp rc=0
    tmp="$(mktemp)"
    docker cp "$BACKEND:/ledger/deleted-subs.log" "$tmp" 2>"$tmp.err" || rc=$?
    if [ "$rc" = 0 ]; then cat "$tmp"; rm -f "$tmp" "$tmp.err"; return 0; fi
    if grep -qiE 'could not find|no such file|not found' "$tmp.err"; then rm -f "$tmp" "$tmp.err"; return 0; fi
    rm -f "$tmp" "$tmp.err"
    return 1
  fi
  if docker volume inspect "$VOLUME" >/dev/null 2>&1; then
    docker run --rm --entrypoint sh -v "$VOLUME:/ledger:ro" "$COMPOSE_PROJECT_NAME-backend:local" \
      -c 'if [ -e /ledger/deleted-subs.log ]; then cat /ledger/deleted-subs.log; fi'
    return
  fi
  warn "No backend container and no $VOLUME volume: there is no deletion ledger to replay."
  return 0
}

text="$(read_ledger)" || die "The deletion ledger exists but could not be read: nothing was replayed. Do not start the backend until it is."
ids=()
while read -r id _rest; do
  [ -n "${id:-}" ] || continue
  if [[ "$id" =~ $LEDGER_ID_RE ]]; then ids+=("$id"); else warn "skipping a ledger line that is not a Keycloak id"; fi
done <<< "$text"
# One id once, however many lines.
mapfile -t ids < <(printf '%s\n' "${ids[@]+"${ids[@]}"}" | awk 'NF && !seen[$0]++')

say "Deletion ledger: ${#ids[@]} account(s) to delete again."
[ "${#ids[@]}" -gt 0 ] || { ok "Nothing to replay."; exit 0; }

db_delete() {
  if [ -n "${LEDGER_DB_DELETE_CMD:-}" ]; then bash -c "$LEDGER_DB_DELETE_CMD" _ "$1"; return; fi
  # The id travels as a psql variable (:'kid' is quoted by psql), never as SQL text.
  printf '%s\n' "DELETE FROM users WHERE keycloak_id = :'kid';" \
    | docker exec -i "$PG" psql -U postgres -d travelmap -v ON_ERROR_STOP=1 -q -v "kid=$1"
}

if [ "$DO_APP" = 1 ]; then
  step "Deleting their app rows"
  for id in "${ids[@]}"; do
    if [ "$DRY_RUN" = 1 ]; then say "  [dry-run] would delete the app row of $id"; continue; fi
    db_delete "$id" || die "Could not delete the app row of $id: stopped."
  done
  [ "$DRY_RUN" = 1 ] || ok "app rows of ${#ids[@]} account(s) deleted (or already gone)"
fi

if [ "$DO_KC" = 1 ]; then
  step "Deleting their Keycloak users"
  KC_LOCAL_URL="${KC_LOCAL_URL:-http://127.0.0.1:${KC_ADMIN_PORT}/auth}"
  REALM="$KEYCLOAK_REALM"
  AUTH_FILE=""
  kc_delete() {
    if [ -n "${LEDGER_KC_DELETE_CMD:-}" ]; then bash -c "$LEDGER_KC_DELETE_CMD" _ "$1"; return; fi
    local code
    code="$(curl -sS --noproxy '*' --max-time 30 -o /dev/null -w '%{http_code}' -X DELETE -H @"$AUTH_FILE" \
      "$KC_LOCAL_URL/admin/realms/$REALM/users/$1")" || return 1
    case "$code" in 204|404) return 0 ;; *) return 1 ;; esac
  }
  if [ "$DRY_RUN" != 1 ] && [ -z "${LEDGER_KC_DELETE_CMD:-}" ]; then
    require_secrets
    token="$(printf '%s' "$KC_ADMIN_PASSWORD" | curl -fsS --noproxy '*' --max-time 15 \
      --data-urlencode client_id=admin-cli --data-urlencode username=admin \
      --data-urlencode password@- --data-urlencode grant_type=password \
      "$KC_LOCAL_URL/realms/master/protocol/openid-connect/token" \
      | python3 -c 'import json,sys; print(json.load(sys.stdin)["access_token"])')" \
      || die "Could not get an admin token from $KC_LOCAL_URL (is Keycloak running?): nothing replayed in Keycloak."
    umask 077
    AUTH_FILE="$(mktemp)"
    trap 'rm -f "$AUTH_FILE"' EXIT
    printf 'Authorization: Bearer %s\n' "$token" > "$AUTH_FILE"
  fi
  for id in "${ids[@]}"; do
    if [ "$DRY_RUN" = 1 ]; then say "  [dry-run] would delete the Keycloak user $id"; continue; fi
    kc_delete "$id" || die "Keycloak refused to delete $id: stopped."
  done
  [ "$DRY_RUN" = 1 ] || ok "Keycloak users of ${#ids[@]} account(s) deleted (or already gone)"
fi
