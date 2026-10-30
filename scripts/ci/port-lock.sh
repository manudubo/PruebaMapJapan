#!/usr/bin/env bash
# Serialise the CI jobs that need the fixed local ports (preview :5173, Keycloak :8080, Mailpit :1025, backend :8787).
#
# The heavy and the light self-hosted runners share one host, and the Keycloak realm registers
# http://localhost:5173 as a redirect URI, so those ports cannot move. Two such jobs at once made one job's
# `vite preview` vanish under the other ("ERR_CONNECTION_REFUSED" on :5173) or reuse a server built by another run.
#
#   port-lock.sh acquire   wait for the host-wide lock, then keep holding it until `release` or until the job ends
#   port-lock.sh release   let go (idempotent; run it from an `if: always()` step)
#
# The lock is an flock(1) held by a background process, so it also goes away when the runner kills the job's
# orphan processes (cancelled job, crashed step). Environment:
#   PORT_LOCK_FILE      lock file shared by every runner on the host (default $HOME/.travelmap-ci-ports.lock)
#   PORT_LOCK_TIMEOUT   seconds to wait for the lock (default 3000)
#   RUNNER_TEMP         where the holder's pid and "ready" marker live (default /tmp)
set -euo pipefail

die() { echo "ERROR: $*" >&2; exit 1; }

lock_file="${PORT_LOCK_FILE:-${HOME:-/tmp}/.travelmap-ci-ports.lock}"
timeout_s="${PORT_LOCK_TIMEOUT:-3000}"
state_dir="${RUNNER_TEMP:-/tmp}/port-lock"
pid_file="$state_dir/holder.pid"
ready_file="$state_dir/ready"

cmd_acquire() {
  command -v flock >/dev/null || die "flock is not installed"
  mkdir -p "$state_dir"
  cmd_release
  echo "Waiting for the port lock ($lock_file), at most ${timeout_s}s"
  # The holder records its own pid, takes the lock, signals "ready" and then just sleeps with the lock open.
  # shellcheck disable=SC2016  # the script is for the child shell, which expands $$ and $1..$4
  setsid bash -c 'echo $$ > "$1"; exec 9>"$2"; flock -w "$3" 9 || exit 1; : > "$4"; exec sleep 14400' \
    _ "$pid_file" "$lock_file" "$timeout_s" "$ready_file" >/dev/null 2>&1 &
  local waited=0
  while [ ! -e "$ready_file" ]; do
    if [ -s "$pid_file" ] && ! kill -0 "$(cat "$pid_file")" 2>/dev/null; then
      die "gave up waiting for the port lock after ${timeout_s}s"
    fi
    [ "$waited" -le $((timeout_s + 30)) ] || die "gave up waiting for the port lock"
    sleep 1
    waited=$((waited + 1))
  done
  echo "Port lock held after ${waited}s"
}

cmd_release() {
  if [ -s "$pid_file" ]; then
    kill "$(cat "$pid_file")" 2>/dev/null || true
  fi
  rm -f "$pid_file" "$ready_file"
}

case "${1:-}" in
  acquire) cmd_acquire ;;
  release) cmd_release ;;
  *) die "usage: port-lock.sh acquire|release" ;;
esac
