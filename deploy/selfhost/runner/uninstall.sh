#!/usr/bin/env bash
# Remove the CI runner installed by install.sh: stop and delete the service, deregister the
# runner from GitHub, remove the user's files and (with PURGE_USER=1) the user itself.
#
#   sudo RUNNER_REMOVE_TOKEN=<removal token> ./uninstall.sh
#
# The removal token (repository Settings > Actions > Runners > the runner > Remove) is read
# from the environment only. Without it the runner is removed locally and you delete the
# offline entry in GitHub by hand. Rollback of the workflows needs no script: delete the
# repository variable RUNNER. The production stack is never touched.
#   RUNNER_USER (default gh-runner), PURGE_USER=1 (also delete the user and its home), DRY_RUN=1
set -euo pipefail
# shellcheck source=SCRIPTDIR/../scripts/lib/common.sh
. "$(dirname "${BASH_SOURCE[0]}")/../scripts/lib/common.sh"

RUNNER_USER="${RUNNER_USER:-gh-runner}"
UNIT_DIR="${SYSTEMD_UNIT_DIR:-/etc/systemd/system}"
RUNNER_INSTANCE="${RUNNER_INSTANCE:-}"
SERVICE="travelmap-runner${RUNNER_INSTANCE:+-$RUNNER_INSTANCE}.service"

main() {
  [[ "$RUNNER_USER" =~ ^[a-z_][a-z0-9_-]{0,30}$ ]] && [ "$RUNNER_USER" != root ] || die "RUNNER_USER must be a plain, non-root user name."
  [ "$DRY_RUN" = 1 ] || [ "$(id -u)" = 0 ] || die "Run as root: sudo ./uninstall.sh"
  [[ "$RUNNER_INSTANCE" =~ ^([a-z0-9]+)?$ ]] || die "RUNNER_INSTANCE: lowercase letters and digits only."
  local dir="/home/$RUNNER_USER/actions-runner${RUNNER_INSTANCE:+-$RUNNER_INSTANCE}"

  step "Stop and remove $SERVICE"
  run systemctl disable --now "$SERVICE" || true
  run rm -f "$UNIT_DIR/$SERVICE"
  run rm -f "$UNIT_DIR/$SERVICE.d/10-wait-rootless-docker.conf"
  run rmdir "$UNIT_DIR/$SERVICE.d" || true
  run systemctl daemon-reload

  step "Deregister from GitHub"
  if [ -n "${RUNNER_REMOVE_TOKEN:-}" ] && [ -x "$dir/config.sh" ]; then
    if [ "$DRY_RUN" = 1 ]; then
      say "[dry-run] $dir/config.sh remove --unattended (token from the environment)"
    else
      ACTIONS_RUNNER_INPUT_TOKEN="$RUNNER_REMOVE_TOKEN" HOME="/home/$RUNNER_USER" \
        runuser -m -u "$RUNNER_USER" -- "$dir/config.sh" remove --unattended > /dev/null || warn "Deregistration failed: delete the runner in GitHub settings."
    fi
  else
    warn "No RUNNER_REMOVE_TOKEN (or runner not installed): delete the runner by hand in GitHub, Settings > Actions > Runners."
  fi
  unset RUNNER_REMOVE_TOKEN

  step "Remove the runner files"
  run rm -rf "$dir"

  if [ "${PURGE_USER:-0}" = 1 ] && { [ "$DRY_RUN" = 1 ] || id "$RUNNER_USER" > /dev/null 2>&1; }; then
    step "Remove user $RUNNER_USER and its rootless Docker data"
    run runuser -u "$RUNNER_USER" -- env "XDG_RUNTIME_DIR=/run/user/$(id -u "$RUNNER_USER" 2> /dev/null || echo 0)" systemctl --user disable --now diag-keep.timer docker-tidy.timer || true
    run loginctl disable-linger "$RUNNER_USER"
    run loginctl terminate-user "$RUNNER_USER" || true
    run userdel --remove "$RUNNER_USER"
  fi
  ok "Runner removed. Also delete the repository variable RUNNER so jobs go back to GitHub-hosted runners."
}

if [ "${BASH_SOURCE[0]}" = "$0" ]; then main "$@"; fi
