#!/usr/bin/env bash
# Tests for port-lock.sh: a second job waits while the first holds the lock and gets it after `release`.
set -uo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
lock="$(dirname "$here")/ci/port-lock.sh"
work="$(mktemp -d)"
trap 'RUNNER_TEMP="$work/a" PORT_LOCK_FILE="$work/lock" "$lock" release; RUNNER_TEMP="$work/b" PORT_LOCK_FILE="$work/lock" "$lock" release; rm -rf "$work"' EXIT

fail=0
ok() { echo "ok - $1"; }
bad() { echo "not ok - $1" >&2; fail=1; }

job_a() { RUNNER_TEMP="$work/a" PORT_LOCK_FILE="$work/lock" PORT_LOCK_TIMEOUT="${PORT_LOCK_TIMEOUT:-20}" "$lock" "$@"; }
job_b() { RUNNER_TEMP="$work/b" PORT_LOCK_FILE="$work/lock" PORT_LOCK_TIMEOUT="${PORT_LOCK_TIMEOUT:-20}" "$lock" "$@"; }

mkdir -p "$work/a" "$work/b"

if job_a acquire >/dev/null 2>&1; then ok "first job gets the lock"; else bad "first job gets the lock"; fi

if PORT_LOCK_TIMEOUT=2 job_b acquire >/dev/null 2>&1; then bad "second job waits while the first holds"; else ok "second job waits while the first holds"; fi

job_a release
if job_b acquire >/dev/null 2>&1; then ok "second job gets the lock after release"; else bad "second job gets the lock after release"; fi

job_b release
job_b release
ok "release is idempotent"

exit "$fail"
