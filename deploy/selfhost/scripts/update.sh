#!/usr/bin/env bash
# Update to the latest code: backup -> git pull -> deploy -> Keycloak plan -> smoke test.
#
#   ./scripts/update.sh            # pull the current branch and redeploy
#   ./scripts/update.sh --no-pull  # redeploy the code already checked out
#   ./scripts/update.sh --dry-run  # show what would happen
#   ./scripts/update.sh --no-smoke # skip the final ./scripts/smoke.sh
#
# With FRONTEND_MODE=selfhost the frontend is part of the update: it is rebuilt and served by the proxy.
# The smoke test checks the live site end to end. If it fails, this script prints
# the failures and exits 1; it never rolls back by itself.
# Rollback: git checkout <previous commit> && ./scripts/deploy.sh. The
# database is never rolled back automatically (migrations only go forward);
# if a release broke data, use ./scripts/restore.sh with the backup taken here.
set -euo pipefail
# shellcheck source=SCRIPTDIR/lib/common.sh
. "$(dirname "$0")/lib/common.sh"

PULL=1
SMOKE=1
while [ $# -gt 0 ]; do
  case "$1" in
    --no-pull) PULL=0; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    --no-smoke) SMOKE=0; shift ;;
    -h|--help) sed -n '2,14p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "unknown argument '$1' (see --help)" ;;
  esac
done
load_config
extra=()
[ "$DRY_RUN" = 1 ] && extra+=(--dry-run)
# FRONTEND_MODE=selfhost: deploy.sh rebuilds the frontend into the proxy image from the pulled code
# (a cache hit when frontend/ did not change) and recreates the proxy only when the image changed.
[ "$FRONTEND_MODE" != selfhost ] || say "Frontend: FRONTEND_MODE=selfhost, rebuilt from this checkout by deploy.sh."

step "Backup before updating"
"$SELFHOST_DIR/scripts/backup.sh" "${extra[@]}"

if [ "$PULL" = 1 ]; then
  step "Pulling new code"
  [ -z "$(git -C "$REPO_DIR" status --porcelain --untracked-files=no)" ] \
    || die "The checkout has local changes (git -C $REPO_DIR status). Commit or revert them first."
  before="$(git -C "$REPO_DIR" rev-parse --short HEAD)"
  run git -C "$REPO_DIR" pull --ff-only
  after="$(git -C "$REPO_DIR" rev-parse --short HEAD)"
  if [ "$before" = "$after" ]; then ok "Already at the latest commit ($after)"; else ok "Updated $before -> $after"; fi
fi

# The smoke test runs once, at the end of this script (after the Keycloak plan).
"$SELFHOST_DIR/scripts/deploy.sh" --no-smoke "${extra[@]}"

step "Keycloak configuration changes in this update (plan only)"
"$SELFHOST_DIR/scripts/keycloak-apply.sh" --dry-run || warn "Keycloak plan failed; see the output above."
say "If the plan lists changes, apply them with: ./scripts/keycloak-apply.sh"

if [ "$SMOKE" = 0 ]; then
  say "Smoke test skipped (--no-smoke). Run it later: ./scripts/smoke.sh"
elif [ "$DRY_RUN" = 1 ]; then
  say "[dry-run] would run ./scripts/smoke.sh"
else
  step "Smoke test of the live site"
  if ! "$SELFHOST_DIR/scripts/smoke.sh"; then
    fail "UPDATE FINISHED BUT THE LIVE SITE FAILED ITS SMOKE TEST (details and fixes above)."
    say "Nothing was rolled back. Fix what is listed (often: ./scripts/keycloak-apply.sh), then re-run ./scripts/smoke.sh."
    say "To go back to the previous code: git checkout <previous commit> && ./scripts/deploy.sh"
    exit 1
  fi
fi
