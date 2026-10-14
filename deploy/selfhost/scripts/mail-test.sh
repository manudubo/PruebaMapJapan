#!/usr/bin/env bash
# Send ONE clearly labelled test e-mail through the configured SMTP, the way
# the backend sends sign-in codes, and say whether it worked.
#
#   ./scripts/mail-test.sh you@example.com             # send the test message
#   ./scripts/mail-test.sh you@example.com --dry-run   # show the settings, send nothing
#
# Uses the backend image's own mail code (the same transport and the same
# sender settings as real codes), in a throwaway container started with the
# current .env, so a fresh edit is tested without a redeploy. Keycloak's own
# mail uses the same sender but its own SMTP block: after a change run
# ./scripts/keycloak-apply.sh, then invite yourself (./scripts/add-user.sh) to
# see Keycloak's side.
#
# Never prints the SMTP password or API key: only host, port, security, the
# From address and whether a login is configured. Exit 0 = the mail server
# accepted the message, 1 = failure, 2 = bad arguments.
set -euo pipefail
# shellcheck source=SCRIPTDIR/lib/common.sh
. "$(dirname "$0")/lib/common.sh"

TO=""
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) sed -n '2,/^set -euo/p' "$0" | sed '$d; s/^# \{0,1\}//'; exit 0 ;;
    -*) fail "unknown argument '$1' (see --help)"; exit 2 ;;
    *) [ -z "$TO" ] || { fail "only one recipient allowed"; exit 2; }; TO="$1"; shift ;;
  esac
done
[[ "$TO" =~ ^[^[:space:]@\"\<\>,]+@[^[:space:]@\"\<\>,]+\.[A-Za-z]{2,}$ ]] \
  || { fail "Usage: mail-test.sh <recipient@example.com> [--dry-run]"; exit 2; }

load_config
[ -n "${MAIL_FROM_ADDRESS:-}" ] || die "No sender: set MAIL_FROM (and MAIL_FROM_NAME) in $ENV_FILE."

provider="${EMAIL_PROVIDER:-smtp}"
step "Mail settings in effect"
say "  From:      $MAIL_FROM_DISPLAY_NAME <$MAIL_FROM_ADDRESS>"
case "$provider" in
  resend)
    [ -n "${RESEND_API_KEY:-}" ] || die "EMAIL_PROVIDER=resend needs RESEND_API_KEY in .env."
    say "  Transport: Resend API (key set, not shown)" ;;
  smtp|'')
    [ -n "${SMTP_HOST:-}" ] || die "SMTP_HOST is not set in .env."
    say "  Transport: SMTP ${SMTP_HOST}:${SMTP_PORT:-587} (${SMTP_SECURE:-starttls})"
    if [ -n "${SMTP_USER:-}" ] && [ -n "${SMTP_PASS:-}" ]; then
      say "  Login:     $SMTP_USER (password set, not shown)"
    else
      warn "SMTP_USER / SMTP_PASS are not both set: Gmail and most providers refuse mail without a login."
    fi
    case "${SMTP_HOST,,}" in
      smtp.gmail.com|smtp.googlemail.com)
        if [ -n "${SMTP_USER:-}" ] && [ "${SMTP_USER,,}" != "${MAIL_FROM_ADDRESS,,}" ]; then
          warn "Gmail rewrites the From address to the account address ($SMTP_USER), not $MAIL_FROM_ADDRESS. Set MAIL_FROM=$SMTP_USER."
        fi ;;
    esac ;;
  *) die "EMAIL_PROVIDER must be smtp or resend (got '$provider')." ;;
esac
say "  To:        $TO"

step "Sending one test message"
if ! run compose run --rm --no-deps -T backend node /app/mail-test.mjs "$TO"; then
  die "The test message was NOT sent (reason above). Gmail: check 2-step verification, the app password (16 letters, spaces are fine) and that SMTP_USER is the Gmail address. See docs/SELF-HOSTING.md 'Which sender address'."
fi
if [ "$DRY_RUN" = 1 ]; then
  ok "Dry run: nothing was sent."
  exit 0
fi
ok "Test message sent to $TO. Check the inbox and the spam folder (subject starts with [TravelMap mail test])."
