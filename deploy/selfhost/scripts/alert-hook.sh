#!/usr/bin/env bash
# Optional alert hook (RECOVERY-ALERT-01): look at the last few minutes of backend logs and, when
# something needs a human, send ONE short message by e-mail or ntfy. OFF by default and it installs
# nothing: run it by hand, from cron, or from the timer example in docs/SELF-HOSTING.md
# ("Recovery client alert"); the owner decides whether to install any timer.
#
#   ./scripts/alert-hook.sh              # check the last ALERT_SINCE (default 15m), alert if needed
#   ./scripts/alert-hook.sh --dry-run    # show the decision and the message, send nothing
#   ./scripts/alert-hook.sh --test       # send a clearly labelled test alert, whatever the logs say
#   ./scripts/alert-hook.sh --file F     # read the logs from a saved file instead of Docker
#
# Settings (.env or environment; all optional):
#   ALERT_HOOK=off|email|ntfy   off (default) does nothing
#   ALERT_EMAIL_TO=you@x.org    recipient for ALERT_HOOK=email; sent through the SAME sender as the
#                               sign-in codes (EMAIL_PROVIDER / SMTP_* / MAIL_FROM), see mail-test.sh
#   ALERT_NTFY_URL=https://ntfy.sh/your-secret-topic    for ALERT_HOOK=ntfy (the URL is a secret: never printed)
#   ALERT_SINCE=15m             log window; keep it equal to the timer interval so an event alerts once
#   ALERT_5XX_MAX=20            alert when 5xx responses in the window exceed this (needs LOG_REQUESTS=true)
#   ALERT_JWT_REJECTED_MAX=100  alert when auth.jwt_rejected in the window exceeds this
# Always alerts on: any recovery.client_anomaly, any refused recovery-client token.
#
# The message holds counts and names only: no log line, e-mail address, token or secret.
# Exit code 0 = nothing to report, off, or sent; 1 = it tried to send and failed; 2 = bad arguments
# or settings; 3 = the logs could not be read.
set -uo pipefail
# shellcheck source=SCRIPTDIR/lib/common.sh
. "$(dirname "$0")/lib/common.sh"

TEST=0
FILE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=1; shift ;;
    --test) TEST=1; shift ;;
    --file) [ $# -ge 2 ] || { fail "--file needs a path (or -)"; exit 2; }; FILE="$2"; shift 2 ;;
    -h|--help) sed -n '2,/^set -uo/p' "$0" | sed '$d; s/^# \{0,1\}//'; exit 0 ;;
    *) fail "unknown argument '$1' (see --help)"; exit 2 ;;
  esac
done

load_env_file "$ENV_FILE" || true
MODE="$(lc "${ALERT_HOOK:-off}")"
SINCE="${ALERT_SINCE:-15m}"
MAX_5XX="${ALERT_5XX_MAX:-20}"
MAX_JWT="${ALERT_JWT_REJECTED_MAX:-100}"
case "$MAX_5XX" in *[!0-9]*|'') fail "ALERT_5XX_MAX must be a whole number"; exit 2 ;; esac
case "$MAX_JWT" in *[!0-9]*|'') fail "ALERT_JWT_REJECTED_MAX must be a whole number"; exit 2 ;; esac

case "$MODE" in
  off|'') say "Alerts are off (ALERT_HOOK=off). Nothing checked, nothing sent."; exit 0 ;;
  email)
    TO="${ALERT_EMAIL_TO:-}"
    [[ "$TO" =~ ^[^[:space:]@\"\<\>,]+@[^[:space:]@\"\<\>,]+\.[A-Za-z]{2,}$ ]] \
      || { fail "ALERT_HOOK=email needs ALERT_EMAIL_TO=<one address>"; exit 2; } ;;
  ntfy)
    URL="${ALERT_NTFY_URL:-}"
    [[ "$URL" =~ ^https?://[^[:space:]/]+(/[^[:space:]]*)?$ ]] \
      || { fail "ALERT_HOOK=ntfy needs ALERT_NTFY_URL=https://host/topic"; exit 2; } ;;
  *) fail "ALERT_HOOK must be off, email or ntfy (got '$MODE')"; exit 2 ;;
esac

reasons=()
body=""
if [ "$TEST" = 1 ]; then
  subject="Test alert (you can ignore it)"
  body="This is a TEST alert from alert-hook.sh. If you can read it, the alert channel works."
else
  command -v jq >/dev/null 2>&1 || { fail "jq is not installed (apt install jq)"; exit 3; }
  report_args=(--json --since "$SINCE")
  [ -z "$FILE" ] || report_args=(--json --file "$FILE")
  report="$("$SELFHOST_DIR/scripts/logs-report.sh" "${report_args[@]}" 2>/dev/null)"
  rc=$?
  if [ "$rc" -ne 0 ] && [ "$rc" -ne 1 ]; then fail "could not read the logs (logs-report.sh exit $rc)"; exit 3; fi
  g() { printf '%s' "$report" | jq -r "$1"; }
  anomalies="$(g .recovery.anomalies)"; token_failed="$(g .recovery.token_failed)"
  n5xx="$(g '.http_5xx + .unhandled_errors')"; njwt="$(g .jwt_rejected)"
  [ "$anomalies" -eq 0 ] || reasons+=("recovery client used in bursts above RECOVERY_ALERT_THRESHOLD: $anomalies burst(s), $(g .recovery.used) use(s)")
  [ "$token_failed" -eq 0 ] || reasons+=("recovery client token refused $token_failed time(s)")
  [ "$n5xx" -le "$MAX_5XX" ] || reasons+=("server errors: $n5xx (limit $MAX_5XX)")
  [ "$njwt" -le "$MAX_JWT" ] || reasons+=("auth.jwt_rejected: $njwt (limit $MAX_JWT)")
  if [ "${#reasons[@]}" -eq 0 ]; then
    ok "Nothing to report in the last $SINCE."
    exit 0
  fi
  if [ "$anomalies" -gt 0 ]; then subject="Recovery client burst on your TravelMap server"; else subject="TravelMap server needs a look"; fi
  if [ -n "$FILE" ]; then body="Window: saved logs"; else body="Window: last $SINCE"; fi
  for r in "${reasons[@]}"; do body="$body"$'\n'"- $r"; done
  body="$body"$'\n'"Check: ./scripts/logs-report.sh --since $SINCE   (docs/SELF-HOSTING.md 'Recovery client alert')"
fi

step "Alert ($MODE)"
say "  subject: $subject"
printf '%s\n' "$body" | sed 's/^/  | /'
if [ "$DRY_RUN" = 1 ]; then ok "Dry run: nothing was sent."; exit 0; fi

case "$MODE" in
  email)
    load_config >/dev/null
    if ALERT_SUBJECT="$subject" ALERT_BODY="$body" compose run --rm --no-deps -T \
         -e ALERT_SUBJECT -e ALERT_BODY backend node /app/mail-test.mjs "$TO" --alert >/dev/null; then
      ok "Alert e-mailed to $TO."
    else
      fail "The alert e-mail was NOT sent (test the sender with ./scripts/mail-test.sh $TO)."; exit 1
    fi ;;
  ntfy)
    host="${URL#*://}"; host="${host%%/*}"
    if curl -fsS --max-time 15 -o /dev/null -H "Title: TravelMap: $subject" -H "Priority: high" -H "Tags: warning" \
         --data-binary "$body" "$URL" 2>/dev/null; then
      ok "Alert sent to ntfy at $host."
    else
      fail "The ntfy alert was NOT sent (host $host; the URL is not shown)."; exit 1
    fi ;;
esac
exit 0
