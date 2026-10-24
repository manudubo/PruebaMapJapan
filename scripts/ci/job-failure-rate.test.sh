#!/usr/bin/env bash
# Tests for job-failure-rate.sh. No network and no gh auth: the offline path reads a fixture
# (--input), and the API path runs against a stub `gh` that serves canned responses.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPT="$HERE/job-failure-rate.sh"
FIXTURE="$HERE/fixtures/job-failure-rate-runs.json"
fail=0; n=0
ok() { n=$((n + 1)); printf 'ok   %s\n' "$1"; }
bad() { n=$((n + 1)); fail=$((fail + 1)); printf 'FAIL %s\n     expected: %s\n     got:      %s\n' "$1" "$2" "$3"; }
expect() { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1" "$2" "$3"; fi; }
expect_has() { case "$3" in *"$2"*) ok "$1" ;; *) bad "$1" "contains '$2'" "$3" ;; esac; }
expect_not_has() { case "$3" in *"$2"*) bad "$1" "no '$2'" "$3" ;; *) ok "$1" ;; esac; }

tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin"

# A gh that must never run when --input is used.
cat > "$tmp/bin/gh-forbidden" <<EOF
#!/usr/bin/env bash
echo "gh called: \$*" >> "$tmp/gh-called.log"
exit 99
EOF
chmod +x "$tmp/bin/gh-forbidden"

# --- offline: the fixture --------------------------------------------------------------------
cp "$tmp/bin/gh-forbidden" "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH"

row() { LC_NUMERIC=C printf '%-9s %-28s %5s %7s %6.1f%%' "$@"; }
rows="$(bash "$SCRIPT" --input "$FIXTURE" --job idp-flow --json | jq -c '[.[] | [.week, .job, .runs, .failed, .rate]]')"
expect "rows per ISO week and job: cancelled, skipped and unfinished attempts are left out; a job matches by name prefix" \
  '[["2026-W01","idp-flow",1,1,100],["2026-W43","idp-flow",4,2,50],["2026-W44","idp-flow",2,0,0],["2026-W44","idp-flow-extra",1,1,100],["2026-W53","idp-flow",1,0,0]]' \
  "$rows"

text="$(bash "$SCRIPT" --input "$FIXTURE" --job idp-flow)"
expect_has "table has a header" "week      job" "$text"
expect_has "ISO week at the year start: 2025-12-29 is 2026-W01" "$(row 2026-W01 idp-flow 1 1 100)" "$text"
expect_has "Sunday 23:59:59 stays in the old week: 2 failures of 4 attempts, 50 percent" "$(row 2026-W43 idp-flow 4 2 50)" "$text"
expect_has "Monday 00:00:00 opens the next week" "$(row 2026-W44 idp-flow 2 0 0)" "$text"
expect_has "the last day of an ISO year (2027-01-03) is 2026-W53" "$(row 2026-W53 idp-flow 1 0 0)" "$text"
expect_has "total line" "total: 4 failed of 9 attempts (44.4%)" "$text"
expect_not_has "other jobs are not listed" "changes" "$text"
default="$(bash "$SCRIPT" --input "$FIXTURE")"
expect "idp-flow is the default job" "$text" "$default"

all="$(bash "$SCRIPT" --input "$FIXTURE" --all-jobs --json | jq -r '[.[] | .job] | unique | join(",")')"
expect "--all-jobs lists every job" "changes,idp-flow,idp-flow-extra" "$all"

one="$(bash "$SCRIPT" --input "$FIXTURE" --job changes --json | jq -c '[.[] | [.week, .runs, .failed]]')"
expect "--job changes" '[["2026-W01",1,0],["2026-W43",6,1],["2026-W44",1,0]]' "$one"

none="$(bash "$SCRIPT" --input "$FIXTURE" --job no-such-job)"
expect_has "an unknown job prints a message, not an error" "No completed attempts" "$none"

expect "--input never calls gh" "" "$(cat "$tmp/gh-called.log" 2>/dev/null)"

# --- arguments -------------------------------------------------------------------------------
for bad_args in "--runs 0" "--runs abc" "--runs 5000" "--attempts some" "--workflow ../x" "--bogus"; do
  # shellcheck disable=SC2086
  out="$(bash "$SCRIPT" --input "$FIXTURE" $bad_args 2>&1)"; rc=$?
  expect "refused: $bad_args" 1 "$rc"
done
out="$(bash "$SCRIPT" --input "$tmp/missing.json" 2>&1)"; rc=$?
expect "a missing --input file is an error" 1 "$rc"
expect_has "--help documents that gh auth is needed" "NEEDS gh AUTH" "$(bash "$SCRIPT" --help)"

# --- API path against a stub gh --------------------------------------------------------------
cat > "$tmp/bin/gh" <<'EOF'
#!/usr/bin/env bash
# Serves canned Actions API responses; applies --jq like the real gh does.
printf '%s\n' "$*" >> "$STUB_DIR/gh.log"
[ "$1" = api ] || exit 98
endpoint="$2"; shift 2
jq_expr="."
while [ $# -gt 0 ]; do case "$1" in --jq|-q) jq_expr="$2"; shift 2 ;; *) shift ;; esac; done
case "$endpoint" in
  repos/o/r/actions/workflows/keycloak-flow.yml/runs\?*page=1*) body="$(cat "$STUB_DIR/runs-1.json")" ;;
  repos/o/r/actions/runs/*/jobs\?*)
    id="${endpoint#repos/o/r/actions/runs/}"; id="${id%%/*}"
    body="$(cat "$STUB_DIR/jobs-$id.json" 2>/dev/null)" || { echo "HTTP 404" >&2; exit 1; } ;;
  *) echo "unexpected endpoint $endpoint" >&2; exit 97 ;;
esac
printf '%s' "$body" | jq -c "$jq_expr"
EOF
chmod +x "$tmp/bin/gh"
export STUB_DIR="$tmp/stub"; mkdir -p "$STUB_DIR"
cat > "$STUB_DIR/runs-1.json" <<'EOF'
{"workflow_runs": [
  {"id": 11, "created_at": "2026-10-20T09:00:00Z", "name": "Keycloak flow"},
  {"id": 12, "created_at": "2026-10-21T09:00:00Z", "name": "Keycloak flow"},
  {"id": 13, "created_at": "2026-10-27T09:00:00Z", "name": "Keycloak flow"}
]}
EOF
echo '{"jobs": [{"name": "idp-flow", "conclusion": "failure"}, {"name": "idp-flow", "conclusion": "success"}, {"name": "changes", "conclusion": "success"}]}' > "$STUB_DIR/jobs-11.json"
echo '{"jobs": [{"name": "idp-flow", "conclusion": "success"}]}' > "$STUB_DIR/jobs-12.json"
echo '{"jobs": [{"name": "idp-flow", "conclusion": "failure"}]}' > "$STUB_DIR/jobs-13.json"

api="$(bash "$SCRIPT" --repo o/r --runs 3 --json 2>&1)"
expect "API path: rows" '[["2026-W43","idp-flow",3,1,33.3],["2026-W44","idp-flow",1,1,100]]' \
  "$(printf '%s' "$api" | jq -c '[.[] | [.week, .job, .runs, .failed, .rate]]')"
expect_has "API path asks for every attempt by default" "filter=all" "$(cat "$STUB_DIR/gh.log")"
expect_has "API path asks for completed runs of the workflow" "workflows/keycloak-flow.yml/runs?per_page=100&page=1&status=completed" "$(cat "$STUB_DIR/gh.log")"

: > "$STUB_DIR/gh.log"
bash "$SCRIPT" --repo o/r --runs 2 --attempts latest --branch main --json >/dev/null 2>&1
log="$(cat "$STUB_DIR/gh.log")"
expect_has "--attempts latest asks for the latest attempt" "filter=latest" "$log"
expect_has "--branch is passed" "&branch=main" "$log"
expect "--runs 2 reads the jobs of two runs only" "2" "$(grep -c '/jobs' "$STUB_DIR/gh.log")"

rm "$STUB_DIR/jobs-12.json"
out="$(bash "$SCRIPT" --repo o/r --runs 3 --json 2>&1)"; rc=$?
expect "a failing gh call stops the script with an error" 1 "$rc"
expect_has "the error names the run" "run 12" "$out"

printf '\n%d checks, %d failed\n' "$n" "$fail"
[ "$fail" -eq 0 ]
