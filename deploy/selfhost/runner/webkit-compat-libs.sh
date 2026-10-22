#!/usr/bin/env bash
# Playwright's WebKit is built for Ubuntu 24.04 and links libicu 74 and libxml2.so.2. Ubuntu 26.04 ships ICU 78
# and libxml2.so.16, so the browser reports "Host system is missing dependencies" (libicu74, libxml2).
# This fetches exactly those two packages from Ubuntu 24.04 (noble) into a private directory and leaves the
# system untouched: nothing is installed with dpkg -i, no noble source is added to the host's apt config.
# Signatures are checked by apt itself against the host's Ubuntu archive keyring, in a throw-away apt state.
#
# usage: sudo webkit-compat-libs.sh          env: DRY_RUN=1 prints the plan; COMPAT_DIR (default /opt/playwright-compat)
# The directory is registered with the dynamic linker (/etc/ld.so.conf.d + ldconfig), NOT through LD_LIBRARY_PATH:
# WebKit's pw_run.sh sets its own LD_LIBRARY_PATH, which hid the variable inherited from the unit (measured:
# "libicudata.so.74: cannot open shared object file"). The sonames (.74, .so.2) differ from the system's ICU 78
# and libxml2.so.16, so nothing clashes, and no service restart is needed.
set -euo pipefail

DRY_RUN="${DRY_RUN:-0}"
COMPAT_DIR="${COMPAT_DIR:-/opt/playwright-compat}"
SUITE="${COMPAT_SUITE:-noble}"
MIRROR="${COMPAT_MIRROR:-http://archive.ubuntu.com/ubuntu}"
KEYRING="${COMPAT_KEYRING:-/usr/share/keyrings/ubuntu-archive-keyring.gpg}"
LDCONF="${COMPAT_LDCONF:-/etc/ld.so.conf.d/playwright-compat.conf}"
PKGS=(libicu74 libxml2)

die() { echo "[ERR] $*" >&2; exit 1; }
[[ "$COMPAT_DIR" =~ ^/[A-Za-z0-9._/-]+$ ]] || die "COMPAT_DIR must be a plain absolute path."
[[ "$SUITE" =~ ^[a-z]+$ ]] || die "COMPAT_SUITE must be a release codename."

echo "==> WebKit compatibility libraries (${PKGS[*]} from $SUITE) into $COMPAT_DIR"
if [ "$DRY_RUN" = 1 ]; then
  echo "[dry-run] apt (private state, sources: deb [signed-by=$KEYRING] $MIRROR $SUITE main $SUITE-updates main $SUITE-security main) update + download ${PKGS[*]}"
  echo "[dry-run] dpkg-deb -x each .deb into $COMPAT_DIR (no dpkg -i, host packages untouched)"
  echo "[dry-run] write $LDCONF ($COMPAT_DIR/usr/lib/x86_64-linux-gnu) and run ldconfig"
  exit 0
fi
[ "$(id -u)" = 0 ] || die "Run as root."
[ -r "$KEYRING" ] || die "Ubuntu archive keyring not found at $KEYRING."

tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/state/lists/partial" "$tmp/cache/archives/partial" "$tmp/dl"
cat > "$tmp/sources.list" <<LIST
deb [arch=amd64 signed-by=$KEYRING] $MIRROR $SUITE main
deb [arch=amd64 signed-by=$KEYRING] $MIRROR $SUITE-updates main
deb [arch=amd64 signed-by=$KEYRING] $MIRROR $SUITE-security main
LIST
APT=(-o "Dir::Etc::SourceList=$tmp/sources.list" -o "Dir::Etc::SourceParts=/dev/null"
     -o "Dir::State=$tmp/state" -o "Dir::State::status=/dev/null" -o "Dir::Cache=$tmp/cache"
     -o "APT::Architecture=amd64" -o "Debug::NoLocking=1")
apt-get "${APT[@]}" update < /dev/null
( cd "$tmp/dl" && apt-get "${APT[@]}" download "${PKGS[@]}" < /dev/null )

rm -rf "$COMPAT_DIR"; mkdir -p "$COMPAT_DIR"
for deb in "$tmp"/dl/*.deb; do dpkg-deb -x "$deb" "$COMPAT_DIR"; done
chmod -R go-w "$COMPAT_DIR"
echo "$COMPAT_DIR/usr/lib/x86_64-linux-gnu" > "$LDCONF"
ldconfig
ldconfig -p | grep -E 'libicudata.so.74|libxml2.so.2 ' | head -3
find "$COMPAT_DIR/usr/lib/x86_64-linux-gnu" \( -name 'libicuuc.so.74' -o -name 'libicui18n.so.74' -o -name 'libicudata.so.74' -o -name 'libxml2.so.2' \) -printf '%f\n' | sort -u
