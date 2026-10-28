#!/usr/bin/env bash
# systemd timers for the two purges. Default target "unverified": hourly purge of
# never-verified self-registered accounts (purge-unverified.sh --apply), only useful with
# open sign-up (REGISTRATION_ENABLED). Target "events": daily purge of product events past
# their 90-day retention (purge-events.sh --apply), useful on every install.
#
#   ./scripts/purge-timer.sh install            # unverified accounts; needs sudo; runs as the current user
#   ./scripts/purge-timer.sh install events     # product-events retention
#   ./scripts/purge-timer.sh install all        # both
#   ./scripts/purge-timer.sh status [events|all]
#   ./scripts/purge-timer.sh remove [events|all]
#   add --dry-run to print the unit files instead of installing them
#
# Logs: journalctl -u travelmap-purge-unverified.service  /  travelmap-purge-events.service
set -euo pipefail
# shellcheck source=SCRIPTDIR/lib/common.sh
. "$(dirname "$0")/lib/common.sh"

ACTION="${1:-status}"; shift || true
TARGET=unverified
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=1 ;;
    unverified|events|all) TARGET="$1" ;;
    *) die "usage: purge-timer.sh install|status|remove [unverified|events|all] [--dry-run]" ;;
  esac
  shift
done
UNIT_DIR="${SYSTEMD_UNIT_DIR:-/etc/systemd/system}"
SUDO=(); [ "$(id -u)" = 0 ] || SUDO=(sudo)
user="$(id -un)"
case "$TARGET" in
  unverified) NAMES=(purge-unverified) ;;
  events) NAMES=(purge-events) ;;
  all) NAMES=(purge-unverified purge-events) ;;
esac
UNITS=()
for n in "${NAMES[@]}"; do UNITS+=("travelmap-$n.service" "travelmap-$n.timer"); done

render() {
  sed -e "s#@SELFHOST_DIR@#$SELFHOST_DIR#g" -e "s#@USER@#$user#g" "$SELFHOST_DIR/systemd/$1"
}

case "$ACTION" in
  install)
    id -nG "$user" | grep -qw docker || [ "$user" = root ] \
      || warn "User $user is not in the docker group; the purge would fail. Fix: sudo usermod -aG docker $user (then log out and in)."
    for unit in "${UNITS[@]}"; do
      if [ "$DRY_RUN" = 1 ]; then say "--- $UNIT_DIR/$unit"; render "$unit"; continue; fi
      render "$unit" | "${SUDO[@]}" tee "$UNIT_DIR/$unit" >/dev/null
    done
    run "${SUDO[@]}" systemctl daemon-reload
    for n in "${NAMES[@]}"; do run "${SUDO[@]}" systemctl enable --now "travelmap-$n.timer"; done
    for n in "${NAMES[@]}"; do ok "Timer installed: travelmap-$n.timer. Preview what it deletes: ./scripts/$n.sh"; done ;;
  status)
    for n in "${NAMES[@]}"; do
      systemctl list-timers "travelmap-$n.timer" --all --no-pager || true
      systemctl status "travelmap-$n.service" --no-pager -n 5 || true
    done ;;
  remove)
    for n in "${NAMES[@]}"; do run "${SUDO[@]}" systemctl disable --now "travelmap-$n.timer" || true; done
    for unit in "${UNITS[@]}"; do run "${SUDO[@]}" rm -f "$UNIT_DIR/$unit"; done
    run "${SUDO[@]}" systemctl daemon-reload
    ok "Purge timer(s) removed ($TARGET)." ;;
  -h|--help) sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//' ;;
  *) die "usage: purge-timer.sh install|status|remove [unverified|events|all] [--dry-run]" ;;
esac
