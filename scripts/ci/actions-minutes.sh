#!/usr/bin/env bash
# How many GitHub Actions minutes did the repository's CI use this month, and on which runners?
# The billing API is not reachable from the build sandbox, so this reads the jobs of the month's runs and adds up
# their durations, the way GitHub bills them: each job on a GitHub-hosted runner is rounded UP to whole minutes
# (Linux 2-core, 1x). Jobs on the self-hosted runners are counted apart: they do not draw on the allowance.
#
#   scripts/ci/actions-minutes.sh                         # this month, no allowance
#   scripts/ci/actions-minutes.sh --allowance 2000        # also: used, left, and the projection at today's pace
#   scripts/ci/actions-minutes.sh --month 2026-11 --json
#   scripts/ci/actions-minutes.sh --input runs.json       # offline: read runs from a file (no gh, no network)
#
# NEEDS gh AUTH (`gh auth login` or GH_TOKEN; read access to Actions is enough). It only reads and uses no minutes:
# one request per 100 runs plus one per run for its jobs. It is an estimate (re-run attempts are counted, which is
# right for billing; queue time is not); the figure in GitHub's Billing page is the one that counts.
#
# --input format: a JSON array of runs, each
#   {"id": 1, "name": "CI", "created_at": "2026-11-02T09:00:00Z",
#    "jobs": [{"name": "e2e", "runner_name": "GitHub Actions 1000001", "started_at": "...Z", "completed_at": "...Z"}]}
set -euo pipefail

MONTH="$(date -u +%Y-%m)"
ALLOWANCE=""
INPUT=""
JSON=0
REPO="${GITHUB_REPOSITORY:-}"
MAX_RUNS=400

die() { printf 'actions-minutes: %s\n' "$*" >&2; exit 1; }
usage() { sed -n '2,/^set -euo/p' "$0" | sed '$d' | sed 's/^# \{0,1\}//'; }

while [ $# -gt 0 ]; do
  case "$1" in
    --month) MONTH="${2:-}"; shift 2 ;;
    --allowance) ALLOWANCE="${2:-}"; shift 2 ;;
    --repo) REPO="${2:-}"; shift 2 ;;
    --input) INPUT="${2:-}"; shift 2 ;;
    --json) JSON=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "unknown argument '$1' (see --help)" ;;
  esac
done

[[ "$MONTH" =~ ^[0-9]{4}-(0[1-9]|1[0-2])$ ]] || die "--month must look like 2026-11"
[[ -z "$ALLOWANCE" || "$ALLOWANCE" =~ ^[0-9]{1,6}$ ]] || die "--allowance must be a whole number of minutes"
command -v jq >/dev/null 2>&1 || die "jq is required"

fetch_runs() {
  command -v gh >/dev/null 2>&1 || die "gh is required (or pass --input FILE). Install it and run: gh auth login"
  if [ -z "$REPO" ]; then
    local url
    url="$(git config --get remote.origin.url 2>/dev/null || true)"
    REPO="$(printf '%s' "$url" | sed -nE 's#.*github\.com[:/]([A-Za-z0-9._-]+/[A-Za-z0-9._-]+)/?$#\1#p')"
    REPO="${REPO%.git}"
    [ -n "$REPO" ] || die "cannot tell the repository from the git remote; pass --repo owner/name"
  fi
  [[ "$REPO" =~ ^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$ ]] || die "--repo must look like owner/name"

  local page=1 got runs_json="[]" chunk
  while :; do
    chunk="$(gh api "repos/$REPO/actions/runs?per_page=100&page=$page&status=completed&created=%3E%3D${MONTH}-01" \
      --jq '[.workflow_runs[] | {id, name, created_at}]')" \
      || die "gh api failed listing runs of $REPO (is gh authenticated? run: gh auth status)"
    got="$(printf '%s' "$chunk" | jq 'length')"
    runs_json="$(jq -s '.[0] + .[1]' <(printf '%s' "$runs_json") <(printf '%s' "$chunk"))"
    [ "$got" -lt 100 ] && break
    [ "$(printf '%s' "$runs_json" | jq 'length')" -ge "$MAX_RUNS" ] && break
    page=$((page + 1))
  done
  runs_json="$(printf '%s' "$runs_json" | jq --argjson n "$MAX_RUNS" --arg m "$MONTH" '[.[] | select(.created_at | startswith($m))] | .[:$n]')"

  local out="[]" id jobs
  while read -r id; do
    [[ "$id" =~ ^[0-9]+$ ]] || continue
    jobs="$(gh api "repos/$REPO/actions/runs/$id/jobs?per_page=100&filter=all" \
      --jq '[.jobs[] | select(.started_at != null and .completed_at != null) | {name, runner_name, started_at, completed_at}]')" \
      || die "gh api failed reading the jobs of run $id"
    out="$(jq -s --argjson id "$id" --argjson runs "$runs_json" \
      '.[0] + [($runs[] | select(.id == $id) | {id, name, created_at}) + {jobs: .[1]}]' \
      <(printf '%s' "$out") <(printf '%s' "$jobs"))"
  done < <(printf '%s' "$runs_json" | jq -r '.[].id')
  printf '%s' "$out"
}

if [ -n "$INPUT" ]; then
  [ -r "$INPUT" ] || die "cannot read --input file '$INPUT'"
  DATA="$(cat "$INPUT")"
else
  DATA="$(fetch_runs)"
fi

# One row per (ISO week, kind): jobs, minutes. hosted = billed (rounded up per job); server = self-hosted, not billed.
ROWS="$(printf '%s' "$DATA" | jq --arg m "$MONTH" '
  def secs: (.completed_at | fromdateiso8601) - (.started_at | fromdateiso8601);
  [ .[] | select(.created_at | startswith($m)) | . as $run
    | ($run.created_at | fromdateiso8601 | strftime("%G-W%V")) as $week
    | $run.jobs[]
    | (if (.runner_name // "" | startswith("GitHub Actions")) then "hosted" else "server" end) as $kind
    | {week: $week, kind: $kind, workflow: $run.name, job: .name,
       minutes: (if $kind == "hosted" then ((secs / 60) | ceil | if . < 1 then 1 else . end) else (secs / 60) end)} ]')"

SUMMARY="$(printf '%s' "$ROWS" | jq --arg m "$MONTH" --arg allowance "${ALLOWANCE:-}" --arg today "$(date -u +%Y-%m-%d)" '
  def r1: (. * 10 | round) / 10;
  (map(select(.kind == "hosted") | .minutes) | add // 0) as $hosted
  | (map(select(.kind == "server") | .minutes) | add // 0 | r1) as $server
  | {month: $m, hosted_minutes: $hosted, server_minutes: $server,
     hosted_jobs: (map(select(.kind == "hosted")) | length), server_jobs: (map(select(.kind == "server")) | length),
     by_week: (group_by(.week) | map({week: .[0].week,
        hosted: (map(select(.kind == "hosted") | .minutes) | add // 0),
        server: (map(select(.kind == "server") | .minutes) | add // 0 | r1)})),
     by_workflow: (map(select(.kind == "hosted")) | group_by(.workflow) | map({workflow: .[0].workflow, minutes: (map(.minutes) | add)}) | sort_by(-.minutes))}
  + (if $allowance == "" then {} else
      ($allowance | tonumber) as $a
      | ($today | strptime("%Y-%m-%d") | mktime) as $now
      | ($m + "-01T00:00:00Z" | fromdateiso8601) as $start
      | ((($now - $start) / 86400) | floor + 1) as $days
      | {allowance: $a, left: ($a - $hosted),
         percent_used: (($hosted * 1000 / $a) | round / 10),
         projected_month: (if $days > 0 then (($hosted / $days * 30) | round) else $hosted end)}
    end)')"

if [ "$JSON" = 1 ]; then
  printf '%s\n' "$SUMMARY"
  exit 0
fi

printf '%s\n' "$SUMMARY" | jq -r '
  "Month \(.month): GitHub-hosted \(.hosted_minutes) min billed in \(.hosted_jobs) jobs; self-hosted \(.server_minutes) min in \(.server_jobs) jobs (not billed).",
  (if .allowance then "Allowance \(.allowance) min: used \(.percent_used)%, \(.left) left; at this pace the month ends near \(.projected_month) min." else empty end),
  "",
  "week       hosted(billed)  server",
  (.by_week[] | "\(.week)   \(.hosted | tostring | (" " * (14 - length)) + .)  \(.server)"),
  "",
  "hosted minutes by workflow:",
  (.by_workflow[] | "  \(.workflow): \(.minutes)")'
