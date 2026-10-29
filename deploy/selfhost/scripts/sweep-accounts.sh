#!/usr/bin/env bash
# Finish half-done account deletions and find the app rows of accounts that were deleted by hand in the
# Keycloak console (ACC-01). DRY RUN by default: prints counts and changes nothing.
#
#   ./scripts/sweep-accounts.sh                  # what would be done (dry run)
#   ./scripts/sweep-accounts.sh --apply          # do it
#   ./scripts/sweep-accounts.sh --apply --max 5  # lower the safety cap (default 20)
#
# An account the owner deletes in the Keycloak console leaves its trips in the database. This finds those
# rows (the Keycloak user is gone) and erases them like a requested deletion: trips, codes and events, the id
# into the deletion ledger. It fails closed and erases NOTHING when Keycloak cannot list its users, when the
# realm looks empty, or when more rows than --max look orphaned: a Keycloak restored from an older backup
# looks exactly like that, and the dry run lets you check first. The backend also finishes the deletions
# people asked for by itself every ACCOUNT_SWEEP_INTERVAL_MIN minutes; this command does that too.
#
# Runs the backend image's own code in a throwaway container with the current .env (same database, same
# Keycloak service account, same ledger volume). Prints counts only: no e-mail, no name, no id.
# Exit 0 = done or nothing to do, 1 = aborted, 2 = bad arguments.
set -euo pipefail
# shellcheck source=SCRIPTDIR/lib/common.sh
. "$(dirname "$0")/lib/common.sh"

args=()
mode="dry run"
while [ $# -gt 0 ]; do
  case "$1" in
    --apply) args+=(--apply); mode="apply"; shift ;;
    --dry-run) shift ;;
    --max)
      [[ "${2:-}" =~ ^[0-9]+$ ]] || { fail "--max needs a whole number"; exit 2; }
      args+=(--max "$2"); shift 2 ;;
    -h|--help) sed -n '2,/^set -euo/p' "$0" | sed '$d; s/^# \{0,1\}//'; exit 0 ;;
    *) fail "unknown argument '$1' (see --help)"; exit 2 ;;
  esac
done

load_config
step "Account sweep ($mode)"
run compose run --rm --no-deps -T backend node /app/sweep-accounts.mjs "${args[@]+"${args[@]}"}"
