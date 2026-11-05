#!/usr/bin/env bash
# Tests for actions-minutes.sh against a fixture (--input): no network, no gh.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPT="$HERE/actions-minutes.sh"
FIXTURE="$HERE/fixtures/actions-minutes-runs.json"
fail=0; n=0
ok() { n=$((n + 1)); printf 'ok   %s\n' "$1"; }
bad() { n=$((n + 1)); fail=$((fail + 1)); printf 'FAIL %s\n     expected: %s\n     got:      %s\n' "$1" "$2" "$3"; }
expect() { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1" "$2" "$3"; fi; }
expect_has() { case "$3" in *"$2"*) ok "$1" ;; *) bad "$1" "contains '$2'" "$3" ;; esac; }

json="$("$SCRIPT" --input "$FIXTURE" --month 2026-11 --json)"
# e2e 7m10s -> 8, typecheck 20s -> 1, idp-flow 12m -> 12; the October job is another month; the server job is not billed.
expect "hosted minutes: each job rounded up, only the month"  "21"  "$(printf '%s' "$json" | jq '.hosted_minutes')"
expect "hosted jobs counted"                                  "3"   "$(printf '%s' "$json" | jq '.hosted_jobs')"
expect "server minutes kept apart (3m30s)"                    "3.5" "$(printf '%s' "$json" | jq '.server_minutes')"
expect "by workflow, biggest first"                           "Keycloak flow,CI" "$(printf '%s' "$json" | jq -r '[.by_workflow[].workflow] | join(",")')"
expect "weeks of the month"                                   "2"   "$(printf '%s' "$json" | jq '.by_week | length')"
expect "October is its own month"                             "19"  "$("$SCRIPT" --input "$FIXTURE" --month 2026-10 --json | jq '.hosted_minutes')"

with="$("$SCRIPT" --input "$FIXTURE" --month 2026-11 --allowance 2000 --json)"
expect "allowance: minutes left"                              "1979" "$(printf '%s' "$with" | jq '.left')"
expect "allowance: percent used"                              "1"    "$(printf '%s' "$with" | jq '.percent_used | floor')"

text="$("$SCRIPT" --input "$FIXTURE" --month 2026-11 --allowance 2000)"
expect_has "text output names the month and the minutes"      "GitHub-hosted 21 min billed in 3 jobs" "$text"
expect_has "text output has the projection line"              "at this pace the month ends near" "$text"

if "$SCRIPT" --month 2026-13 --input "$FIXTURE" >/dev/null 2>&1; then bad "bad month is refused" "non-zero" 0; else ok "bad month is refused"; fi
if "$SCRIPT" --allowance abc --input "$FIXTURE" >/dev/null 2>&1; then bad "bad allowance is refused" "non-zero" 0; else ok "bad allowance is refused"; fi
if "$SCRIPT" --input /no/such/file >/dev/null 2>&1; then bad "missing input is refused" "non-zero" 0; else ok "missing input is refused"; fi

printf '\n%s passed, %s failed\n' "$((n - fail))" "$fail"
[ "$fail" -eq 0 ]
