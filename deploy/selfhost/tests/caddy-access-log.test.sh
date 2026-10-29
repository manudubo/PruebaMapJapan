#!/usr/bin/env bash
# OBS-01: the Caddy access log (snippet `access_log` in deploy/selfhost/caddy/snippets.caddy) against a
# REAL Caddy on loopback, no Docker and no network.
#
#   CADDY_BIN=/path/to/caddy bash deploy/selfhost/tests/caddy-access-log.test.sh
#   REQUIRE_CADDY=1 ...   fail instead of skipping when there is no caddy binary (CI)
#
# What it pins: no query string in the log line (the OIDC code/state and the share public_slug travel
# there), no Referer (a full URL with its query), no X-Forwarded-For, no Tailscale identity header,
# no source port, client addresses truncated to /24 (IPv4), and Authorization/Cookie still redacted.
# Not proven here: the line Docker stores and the retention of the json-file driver (a real deploy).
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
WORK="$(mktemp -d)"
pid=""
cleanup() { [ -z "$pid" ] || kill "$pid" 2>/dev/null; rm -rf "$WORK"; }
trap cleanup EXIT
pass=0; failn=0
t_ok() { printf 'ok   %s\n' "$1"; pass=$((pass + 1)); }
t_fail() { printf 'FAIL %s\n' "$1"; [ -n "${2:-}" ] && printf '     %s\n' "$2"; failn=$((failn + 1)); }
expect_has() { case "$3" in *"$2"*) t_ok "$1" ;; *) t_fail "$1" "missing '$2' in: $3" ;; esac; }
expect_not() { case "$3" in *"$2"*) t_fail "$1" "unexpected '$2' in: $3" ;; *) t_ok "$1" ;; esac; }

CADDY="${CADDY_BIN:-$(command -v caddy || true)}"
if [ -z "$CADDY" ]; then
  if [ "${REQUIRE_CADDY:-0}" = 1 ]; then echo "FAIL no caddy binary (set CADDY_BIN)"; exit 1; fi
  echo "skip caddy access-log tests (no caddy binary; set CADDY_BIN)"; exit 0
fi
command -v curl >/dev/null || { echo "FAIL curl is required"; exit 1; }
command -v python3 >/dev/null || { echo "FAIL python3 is required"; exit 1; }

PORT="$(python3 -I -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')"
cp "$HERE/../caddy/snippets.caddy" "$WORK/snippets.caddy"
# The snippets file also defines routes that import the generated admin gate: only access_log is used here,
# but the whole file must still adapt, so give it the (empty) generated file it expects.
mkdir -p "$WORK/generated"; : > "$WORK/generated/kc-admin.caddy"
sed -i.bak "s#/etc/caddy/generated#$WORK/generated#g" "$WORK/snippets.caddy"
cat > "$WORK/Caddyfile" <<EOF
{
	admin off
	auto_https off
	servers {
		trusted_proxies static private_ranges
		client_ip_headers X-Forwarded-For
	}
}
import $WORK/snippets.caddy
:$PORT {
	bind 127.0.0.1
	import access_log
	respond "ok"
}
EOF
"$CADDY" run --config "$WORK/Caddyfile" --adapter caddyfile > "$WORK/log" 2>&1 &
pid=$!
for _ in $(seq 50); do curl -s -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 0.1; done


# The request an OIDC callback or a shared trip makes, with everything that must not be logged.
# The header is built apart: a literal "curl ... -H 'Authorization: ...'" line trips gitleaks' curl-auth-header rule.
printf -v auth_header '%s: %s %s' Authorization Bearer TOKENVALUE
curl -s -o /dev/null "http://127.0.0.1:$PORT/auth/realms/x/cb?code=SECRETCODE&state=SECRETSTATE&public_slug=SLUG123" \
  -H "Referer: http://h.example/p?public_slug=REFSLUG" \
  -H "X-Forwarded-For: 198.51.100.77" \
  -H "Tailscale-User-Login: owner@example.test" \
  -H "Cookie: session=COOKIEVALUE" -H "$auth_header"
for _ in $(seq 30); do grep -aq 'handled request' "$WORK/log" && break; sleep 0.1; done
line="$(grep -a 'handled request' "$WORK/log" | tail -n 1)"

expect_has "the request is logged with its path" '"uri":"/auth/realms/x/cb"' "$line"
expect_not "no query string (OIDC code/state, share slug)" "SECRETCODE" "$line"
expect_not "  not the state either" "SECRETSTATE" "$line"
expect_not "  not the public_slug" "SLUG123" "$line"
expect_not "  and no question mark in the uri" '/cb?' "$line"
expect_not "no Referer (it carries a full URL and its query)" "REFSLUG" "$line"
expect_not "no X-Forwarded-For header" "X-Forwarded-For" "$line"
expect_not "no full client address" "198.51.100.77" "$line"
expect_has "the client address is truncated to /24" '"client_ip":"198.51.100.0"' "$line"
expect_not "no Tailscale identity header (the owner's login)" "owner@example.test" "$line"
expect_not "no source port" "remote_port" "$line"
expect_not "cookie value redacted" "COOKIEVALUE" "$line"
expect_not "authorization value redacted" "TOKENVALUE" "$line"

# EXPORT-02: the calendar feed token is the path itself, so the path is cut after /api/calendar/ (with or
# without a query), while every other path keeps its full text.
curl -s -o /dev/null "http://127.0.0.1:$PORT/api/calendar/TOKENabcdefghijklmnopqrstuvwxyz0123456789ABCDE.ics"
curl -s -o /dev/null "http://127.0.0.1:$PORT/api/calendar/TOKENwithquery0123456789abcdefghijklmnopqrst.ics?x=SECRETQ"
curl -s -o /dev/null "http://127.0.0.1:$PORT/api/trips/5/calendar?y=1"
for _ in $(seq 30); do [ "$(grep -ac 'handled request' "$WORK/log")" -ge 4 ] && break; sleep 0.1; done
cal_lines="$(grep -a 'handled request' "$WORK/log" | grep -a '/api/calendar/' || true)"
expect_has "a calendar feed request is logged without its token" '"uri":"/api/calendar/"' "$cal_lines"
expect_not "  the token is not in the log" "TOKENabcdef" "$cal_lines"
expect_not "  not the second token either" "TOKENwithquery" "$cal_lines"
expect_not "  not the query of a calendar request" "SECRETQ" "$cal_lines"
trips_line="$(grep -a 'handled request' "$WORK/log" | grep -a '/api/trips/5/calendar' | tail -n 1)"
expect_has "the owner's calendar switch keeps its full path (no token in it), minus the query" '"uri":"/api/trips/5/calendar"' "$trips_line"

printf '\n%d passed, %d failed\n' "$pass" "$failn"
[ "$failn" -eq 0 ]
