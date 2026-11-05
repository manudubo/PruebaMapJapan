#!/usr/bin/env bash
# Tests for changed-paths.sh against a throwaway git repository.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPT="$HERE/changed-paths.sh"
fail=0; n=0
ok() { n=$((n + 1)); printf 'ok   %s\n' "$1"; }
bad() { n=$((n + 1)); fail=$((fail + 1)); printf 'FAIL %s\n     expected: %s\n     got:      %s\n' "$1" "$2" "$3"; }
expect() { # name expected got
  if [ "$2" = "$3" ]; then ok "$1"; else bad "$1" "$2" "$3"; fi
}

tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
git -C "$tmp" init -q -b main
git -C "$tmp" config user.email t@example.org; git -C "$tmp" config user.name t
echo base > "$tmp/README.md"; git -C "$tmp" add -A; git -C "$tmp" commit -qm base

# A pull request as actions/checkout sees it: a merge commit whose first parent is the base tip.
changed() { # files... -> "ui=..,stack=.." for a pull_request touching exactly these files
  git -C "$tmp" checkout -q main
  git -C "$tmp" checkout -q -b "pr-$RANDOM"
  for f in "$@"; do mkdir -p "$tmp/$(dirname "$f")"; echo "$RANDOM" > "$tmp/$f"; done
  git -C "$tmp" add -A; git -C "$tmp" commit -qm change
  head="$(git -C "$tmp" rev-parse HEAD)"
  git -C "$tmp" checkout -q main
  git -C "$tmp" merge -q --no-ff -m merge "$head"
  out="$(cd "$tmp" && "$SCRIPT" pull_request | tr '\n' ',' | sed 's/,$//')"
  git -C "$tmp" reset -q --hard HEAD^1 # forget the merge so the next case starts from the same base
  printf '%s' "$out"
}

expect "docs only: nothing heavy"                        "ui=false,stack=false,cross=false" "$(changed docs/a.md .planning/x.md)"
expect "self-host kit only: nothing heavy"               "ui=false,stack=false,cross=false" "$(changed deploy/selfhost/scripts/x.sh deploy/selfhost/docs.md)"
expect "frontend source: everything"                      "ui=true,stack=true,cross=true"   "$(changed frontend/src/a.ts)"
expect "an e2e spec: ui and stack, chromium only (no webkit/mobile)" "ui=true,stack=true,cross=false"   "$(changed tests/e2e/a.spec.ts)"
expect "backend only: stack but not the browser suites"  "ui=false,stack=true,cross=false"  "$(changed backend/src/routes/a.ts)"
expect "Keycloak theme: stack but not the browser suites" "ui=false,stack=true,cross=false" "$(changed keycloak/themes/x/login.ftl)"
expect "terraform: stack but not the browser suites"     "ui=false,stack=true,cross=false"  "$(changed terraform/keycloak/main.tf)"
expect "CI stack script: stack but not the browser suites" "ui=false,stack=true,cross=false" "$(changed scripts/ci/keycloak-flow.sh)"
expect "a workflow change runs everything"               "ui=true,stack=true,cross=true"   "$(changed .github/workflows/ci.yml)"
expect "root lockfile: everything"                       "ui=true,stack=true,cross=true"   "$(changed package-lock.json)"
expect "a contract file: chromium only"                  "ui=true,stack=true,cross=false" "$(changed contracts/api-fidelity.json)"
expect "the Playwright config: everything"               "ui=true,stack=true,cross=true"  "$(changed tests/playwright.config.ts)"
expect "mixed docs and frontend: ui and stack"           "ui=true,stack=true,cross=true"   "$(changed docs/a.md frontend/src/b.ts)"

expect "push to main runs nothing heavy"  "ui=false,stack=false,cross=false" "$(cd "$tmp" && "$SCRIPT" push | tr '\n' ',' | sed 's/,$//')"
expect "schedule runs everything"         "ui=true,stack=true,cross=true"   "$(cd "$tmp" && "$SCRIPT" schedule | tr '\n' ',' | sed 's/,$//')"
expect "manual dispatch runs everything"  "ui=true,stack=true,cross=true"   "$(cd "$tmp" && "$SCRIPT" workflow_dispatch | tr '\n' ',' | sed 's/,$//')"
expect "an unknown event runs everything" "ui=true,stack=true,cross=true"   "$(cd "$tmp" && "$SCRIPT" something_new | tr '\n' ',' | sed 's/,$//')"
if (cd "$tmp" && "$SCRIPT" >/dev/null 2>&1); then bad "no event is a usage error" "non-zero" "0"; else ok "no event is a usage error"; fi

printf '\n%s passed, %s failed\n' "$((n - fail))" "$fail"
[ "$fail" -eq 0 ]
