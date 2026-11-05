#!/usr/bin/env bash
# Which heavy CI jobs does this change need? Prints `ui=`, `stack=` and `cross=` as true|false
# (GITHUB_OUTPUT format) so the expensive jobs can be skipped when nothing they cover changed.
#
#   scripts/ci/changed-paths.sh <event> [diff-range]
#
# <event>   github.event_name. schedule and workflow_dispatch run everything; a push (to main) runs
#           nothing heavy because the pull request that produced it already ran those jobs on the
#           merged result; a pull_request diffs the pull request against its base.
# diff-range  default HEAD^1..HEAD: on pull_request actions/checkout builds a merge commit whose
#           first parent is the base branch tip, so this is exactly what the pull request changes.
#
# ui    = the browser suites (mocked e2e on chromium, webkit, mobile, and the accessibility scan):
#         frontend, tests, contracts, the root package files, the workflows themselves.
# stack = the real Keycloak + backend + Postgres run: ui plus backend, keycloak, terraform and the
#         CI stack scripts.
# cross = the other engines (the full webkit and mobile suites, about a third of the browser minutes): the
#         product code the browsers run (frontend, the root package files, the workflows, the Playwright config).
#         A change that only touches specs, fixtures or contracts is checked on chromium (ui) and leaves webkit
#         and mobile to the weekly run and to the next change of the product code.
# Anything else (docs, .planning, deploy/selfhost) only needs the unit and script tests.
set -euo pipefail

event="${1:?usage: changed-paths.sh <event> [diff-range]}"
range="${2:-HEAD^1..HEAD}"

emit() { printf 'ui=%s\nstack=%s\ncross=%s\n' "$1" "$2" "$3"; }

case "$event" in
  schedule | workflow_dispatch) emit true true true; exit 0 ;;
  push) emit false false false; exit 0 ;;
  pull_request) ;;
  *) emit true true true; exit 0 ;; # unknown event: be safe, run everything
esac

files="$(git diff --name-only "$range")"

UI_RE='^(frontend/|tests/|contracts/|package\.json$|package-lock\.json$|\.github/workflows/)'
STACK_RE='^(backend/|keycloak/|terraform/|scripts/ci/)'
CROSS_RE='^(frontend/|package\.json$|package-lock\.json$|\.github/workflows/|tests/playwright\.config\.ts$)'

if printf '%s\n' "$files" | grep -Eq "$UI_RE"; then ui=true; else ui=false; fi
if [ "$ui" = true ] || printf '%s\n' "$files" | grep -Eq "$STACK_RE"; then stack=true; else stack=false; fi
if printf '%s\n' "$files" | grep -Eq "$CROSS_RE"; then cross=true; else cross=false; fi
emit "$ui" "$stack" "$cross"
