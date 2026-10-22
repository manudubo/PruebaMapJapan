#!/usr/bin/env bash
# Installs the Ubuntu packages Playwright's browsers need, on a release newer than Playwright knows.
# `playwright install-deps` fails there because its list names packages that were renamed (libicu74 ->
# libicu78, libavcodec60 -> libavcodec62, libxml2 -> libxml2-16 ...). This reads Playwright's own list for
# the previous LTS and maps each missing name to the newest package of the same family that exists.
#
# usage: playwright-deps.sh [--print]     --print: show the resolved packages, install nothing.
# env:   PLAYWRIGHT_VERSION (1.60.0), PLAYWRIGHT_PLATFORM (ubuntu24.04-x64), PLAYWRIGHT_BROWSERS,
#        PLAYWRIGHT_DEPS_FILE (a list of package names, one per line: skips the npm download; tests),
#        APT_CACHE (apt-cache binary; tests).
set -euo pipefail

VERSION="${PLAYWRIGHT_VERSION:-1.60.0}"
PLATFORM="${PLAYWRIGHT_PLATFORM:-ubuntu24.04-x64}"
BROWSERS="${PLAYWRIGHT_BROWSERS:-chromium firefox webkit}"
APT_CACHE="${APT_CACHE:-apt-cache}"
PRINT_ONLY=0
[ "${1:-}" = "--print" ] && PRINT_ONLY=1

wanted() {
  if [ -n "${PLAYWRIGHT_DEPS_FILE:-}" ]; then cat "$PLAYWRIGHT_DEPS_FILE"; return; fi
  local tmp; tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' RETURN
  npm install --prefix "$tmp" --no-audit --no-fund --silent "playwright-core@$VERSION" >&2
  P="$PLATFORM" B="$BROWSERS" node -e '
    const { deps } = require(process.argv[1] + "/node_modules/playwright-core/lib/server/registry/nativeDeps.js");
    const d = deps[process.env.P];
    if (!d) { console.error("no dependency list for " + process.env.P); process.exit(2); }
    const names = new Set(d.tools);
    for (const b of process.env.B.split(" ")) for (const p of d[b] || []) names.add(p);
    console.log([...names].sort().join("\n"));' "$tmp"
}

# Echoes the package to install for $1, or nothing when no family member exists.
resolve() {
  local p="$1" stem
  if "$APT_CACHE" show "$p" > /dev/null 2>&1; then echo "$p"; return; fi
  stem="$(sed -E 's/-?[0-9]+$//' <<< "$p")"
  "$APT_CACHE" search --names-only "^${stem}[0-9.-]*\$" | cut -d' ' -f1 | sort -V | tail -1
}

pkgs=()
while IFS= read -r name; do
  [ -n "$name" ] || continue
  got="$(resolve "$name")"
  if [ -z "$got" ]; then echo "[WARN] no package for $name on this release: skipped" >&2; continue; fi
  [ "$got" = "$name" ] || echo "[MAP] $name -> $got" >&2
  pkgs+=("$got")
done < <(wanted)

[ "${#pkgs[@]}" -gt 0 ] || { echo "[ERR] empty package list" >&2; exit 1; }
if [ "$PRINT_ONLY" = 1 ]; then printf '%s\n' "${pkgs[@]}"; exit 0; fi
apt-get install -y --no-install-recommends "${pkgs[@]}"
