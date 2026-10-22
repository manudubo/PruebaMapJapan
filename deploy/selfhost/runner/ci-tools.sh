#!/usr/bin/env bash
# Tools GitHub-hosted runners ship and this host lacks, found when the backend tests ran here:
#   - a JDK            (src/email/email-render.test.ts runs a Keycloak e-mail harness: "java ENOENT")
#   - pg_dump 16       (tests/system/upgrade-path.test.ts: "pg_dump 16 not found")
# pg_dump 16 comes from the PostgreSQL project's apt repository (Ubuntu 26.04 ships 18). The repository key is
# checked against its published fingerprint and the repository gets a LOW pin, so it only supplies what
# Ubuntu itself does not have and never replaces a system package.
#
# usage: sudo ci-tools.sh        env: DRY_RUN=1 prints the plan only.
set -euo pipefail

DRY_RUN="${DRY_RUN:-0}"
PGDG_KEY_URL="${PGDG_KEY_URL:-https://www.postgresql.org/media/keys/ACCC4CF8.asc}"
PGDG_FPR="B97B0AFCAA1A47F044F244A07FCC7D46ACCC4CF8"
KEYRING="${PGDG_KEYRING:-/usr/share/keyrings/pgdg.gpg}"
SOURCES="${PGDG_SOURCES:-/etc/apt/sources.list.d/pgdg.list}"
PIN="${PGDG_PIN:-/etc/apt/preferences.d/pgdg}"
CODENAME="${CI_TOOLS_CODENAME:-$(. /etc/os-release && echo "${VERSION_CODENAME:-}")}"

die() { echo "[ERR] $*" >&2; exit 1; }
say() { echo "==> $*"; }
[[ "$CODENAME" =~ ^[a-z]+$ ]] || die "cannot tell the Ubuntu codename (got '$CODENAME')."

say "PostgreSQL apt repository ($CODENAME-pgdg, low pin) and the tools"
if [ "$DRY_RUN" = 1 ]; then
  echo "[dry-run] fetch $PGDG_KEY_URL and require fingerprint $PGDG_FPR"
  echo "[dry-run] write $KEYRING, $SOURCES (deb [signed-by=$KEYRING] https://apt.postgresql.org/pub/repos/apt ${CODENAME}-pgdg main)"
  echo "[dry-run] write $PIN (apt.postgresql.org, Pin-Priority: 100)"
  echo "[dry-run] apt-get install -y --no-install-recommends gnupg default-jdk-headless postgresql-client-16"
  exit 0
fi

[ "$(id -u)" = 0 ] || die "Run as root."
export DEBIAN_FRONTEND=noninteractive
apt-get install -y --no-install-recommends gnupg curl ca-certificates < /dev/null

tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
curl -fsSL -o "$tmp/pgdg.asc" "$PGDG_KEY_URL"
got="$(gpg --show-keys --with-colons "$tmp/pgdg.asc" 2> /dev/null | awk -F: '/^fpr:/{print $10; exit}')"
[ "$got" = "$PGDG_FPR" ] || die "PostgreSQL repository key fingerprint mismatch (got '$got'). Nothing was changed."

gpg --dearmor < "$tmp/pgdg.asc" > "$KEYRING"
chmod 644 "$KEYRING"
echo "deb [signed-by=$KEYRING] https://apt.postgresql.org/pub/repos/apt ${CODENAME}-pgdg main" > "$SOURCES"
printf 'Package: *\nPin: origin apt.postgresql.org\nPin-Priority: 100\n' > "$PIN"

apt-get update < /dev/null
apt-get install -y --no-install-recommends default-jdk-headless postgresql-client-16 < /dev/null
/usr/lib/postgresql/16/bin/pg_dump --version
java -version 2>&1 | head -1
