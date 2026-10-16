# Password change needs a mailbox code (PWD-OTP-01)

Requirement: `.planning/REQUIREMENTS.md`, "Email and OTP experience".

## Problem

Profile "Change password" and the password-backup card sent the browser to Keycloak with
`kc_action=UPDATE_PASSWORD`. Keycloak's own page asks for no current password and no second
factor, so a stolen browser session (an unlocked laptop, a leaked cookie) can plant a password
and keep access after the session ends. Account recovery (`/api/auth/recovery/*`) already
proves the mailbox with a code; a proactive change by a signed-in user should prove it too.

## Design

Two **authenticated** endpoints, same building blocks as recovery and sign-up verification
(`auth/otp-core.ts`, `auth/password-policy.ts`, `auth/keycloak-admin.ts`, `middleware/rate-limit.ts`).

| Endpoint | Body | Answers |
|---|---|---|
| `POST /api/auth/password-change/request` | none | `201 {success, data:{sent_to:"a***@b.com"}}`; `429 otp_pending\|otp_rate_limited\|rate_limited` (+`retryAfter`, `sent_to` when pending); `422 no_email\|email_not_verified`; `503 try_again_later` |
| `POST /api/auth/password-change/confirm` | `{code, new_password}` | `200 {success:true}`; `400 invalid_code\|otp_not_found`; `429 max_attempts\|rate_limited`; `422 weak_password{reason}\|password_change_unavailable`; `503 try_again_later` |

Rules:

- **Server side.** The password is only ever set by `confirm`, after the code is verified. The
  UI is a convenience; calling `confirm` directly is the same path.
- **Who gets the mail.** Only the e-mail of the access token, only if verified (token claim or
  `users.email_verified_at`). A new OTP purpose `password_change` (migration `0012`) keeps its
  pending-code check and hourly cap separate from login/sign-up/recovery, and a code of one
  purpose never verifies another.
- **Code check.** `checkOtp`: HMAC-SHA256 hash, constant-time compare, atomic attempt reservation
  (5 guesses, then the code is burned), atomic single-use claim. Of N parallel `confirm` calls with the
  right code exactly one proceeds.
- **Order in `confirm`.** per-IP limit, auth, per-user limit, body validation, **password policy**
  (no state touched: a typo burns no guess), service configured?, **code**, Keycloak. If Keycloak
  fails after the claim the code is given back (`releaseOtp`) unless retrying cannot help.
- **Setting the password.** `setKeycloakPasswordById` (keycloak-admin.ts) looks the user up by the
  token `sub` (`GET /users/{sub}`, no e-mail search, so no "ambiguous" case) and calls
  `reset-password` with `temporary:false`, through the same narrowly scoped `travelmap-recovery`
  client (view-users + manage-users). The user's current required actions are left alone.
- **Passkey-only accounts** can set their first password this way: nothing in the flow looks at
  existing credentials.
- **Other sessions.** After a successful change the backend ends the user's *other* Keycloak
  sessions (list `GET /users/{id}/sessions`, `DELETE /sessions/{id}` for every one that is not the
  token's `sid`). Reasoning: the usual reason to change a password is suspicion; a thief with a
  parallel session or refresh token must not survive it, while logging the user out of the page they
  are looking at (what `POST /users/{id}/logout` does) would turn a success toast into a login
  screen. Best effort and logged: the password is already set, so a failure here is a warning, not
  an error. If the token carries no `sid`, no session is ended (never guess which is current).
  Offline tokens are not issued to this app (no `offline_access`), so sessions are everything.
- **Limits.** Request: 20/h per IP, 5/h per user (plus the DB cap of 5 codes/h). Confirm: 20 per
  15 min per IP, 10 per 15 min per user. At most 25 guesses per user per hour overall.
- **Audit log** (structured, no values: no e-mail, code, password, token): `password_change.requested`,
  `.completed` (with `other_sessions_ended`), `.rejected` (`reason`: `weak_password`, `invalid_code`,
  `otp_not_found`, `max_attempts`), `.failed` (`kind`: Keycloak failure class).
  The existing logger scrubbing still applies.

Frontend: one in-app dialog (`modules/passwordChangeDialog.ts`) replaces both
`keycloak.login({action:'UPDATE_PASSWORD'})` entry points on the profile page. It requests the code on
open, shows "We sent a 6-digit code to a***@b.com", an OTP input, new password + confirm with the
same live rules as recover.html, resend with a persisted cooldown, specific errors (wrong, expired,
locked, rate limited, weak), a success toast. `role="dialog"`, focus moves into it and returns to the
trigger, `aria-live` for errors and rules, Escape closes (not while saving).

## Notice after the change (PWD-NOTIFY-01)

A successful confirm also mails the account (background, never failing the change; ids-only audit lines `password_change.notice_sent` / `.notice_failed`): what happened, when, approximate origin, that the other sessions were ended, and how to recover the account if it was not them. Design, limits and the Keycloak-side counterpart: docs/design/EMAIL-TEMPLATES.md "Security notices".

## Residual bypass: Keycloak `kc_action=UPDATE_PASSWORD`

Investigated against Keycloak 26.6.1 (the deployed version):

- `UpdatePassword` is a stock required action. It supports application-initiated actions and has no
  current-password field and no second-factor hook (it only reads `password-new`, `password-confirm`,
  `logout-sessions`). **Correction (PWD-OTP-02a):** an earlier version of this note said the action
  has no configuration; it does have one, `max_auth_age` (seconds; Keycloak's default is 300,
  0 = ask once the sign-in is more than a second old (CI showed it does not re-ask within the sign-in's own second), a realm "Maximum Authentication Age" password policy wins). When the last sign-in
  is older, Keycloak shows its sign-in page again before the password page. Terraform sets it to
  120 s (`password_change_max_auth_age`, `.env` `PASSWORD_CHANGE_MAX_AUTH_AGE`). It asks for the
  password or passkey again; it does **not** ask for the e-mail code.
- Disabling the action in Terraform would close it, but the same action is the mechanism for the
  admin-forced reset and for the passkey-less first password (`dashboard.ts` after login OTP,
  `passkeyCampaign.ts`), so that would break sign-in for those users.
- Disabling the built-in `account-console` client does not help: any client may send
  `kc_action`, including `japan-trip-frontend` itself, and importing a built-in client into
  Terraform is not an in-place change for already-applied realms.
- A real closure needs a custom `RequiredActionProvider` (Java jar deployed to Keycloak) that checks a
  short-lived "password change allowed" flag set by this backend, or a Keycloak version that offers a
  step-up policy for the action. Out of scope for this PoC; backlog item below.

Risk assessment: exploiting it needs an already **authenticated, recently active browser session**
(Keycloak asks for re-authentication when the last sign-in is older than 120 s, and a script holding only the
access/refresh token cannot drive the login page: it needs the Keycloak SSO cookie). It yields
persistence (a password the thief knows), not a new capability against the data (a live session already
reads and edits everything). It is not reachable by someone without a session, and account recovery
(e-mail code) is unchanged. Net: the OTP removes the accidental and the UI-driven path; the residual is
documented, medium-low, and tracked as `PWD-OTP-02` (custom required action or equivalent).

Sessions after a password event: the signed-in change ends the user's OTHER sessions (it keeps the token's
`sid`). Account **recovery** ends ALL sessions of the account, verified or not (SESS-AUDIT-03), and also sets the
per-user security epoch `users.tokens_valid_after`, so access tokens issued before the recovery are refused by the
API for their remaining life (RI-01: otherwise a squatter's pre-recovery token would inherit the verification the
recovery grants). The 5-minute stateless-token window stays accepted for logout and for the signed-in change
(the caller's own session continues); it is not accepted across a recovery. The epoch column is available to any
future event that must cut off already-issued tokens.

Still using `UPDATE_PASSWORD` on purpose: `dashboard.ts` (forced first password right after a login
OTP on a device without WebAuthn) and `passkeyCampaign.ts` (onboarding on such a device). Both come
right after the user proved the mailbox or the sign-in itself, and are separate from the proactive change.
They should move onto this dialog when `PWD-OTP-02` lands.

## Verified against a real Keycloak 26.6.1

Real realm (Terraform apply), real backend and Postgres, Mailpit: two password-grant sessions A and B; request mails the
code; a wrong code and a replay are refused; the right code sets the password; B can no longer refresh, A still can;
the old password gets `invalid_grant`, the new one signs in. This found one bug the fakes hid: Keycloak session ids
(and `sid`) are 24 URL-safe characters, not UUIDs, so a UUID filter ended no session. Not driven through the browser
UI against the real IdP (the mocked Playwright specs cover the UI).

## Tests

Backend (real Postgres, SMTP sink, fake Keycloak): happy path, wrong-code cap (burn at 5), expired,
reuse, rate limits (request and confirm), another user's code cannot confirm, unverified e-mail,
weak password (no attempt consumed), concurrent confirm (one wins), Keycloak outage gives the code back,
other sessions ended and the current kept. Frontend: jsdom unit tests of the dialog. Playwright:
mocked flow at 390 px and desktop, Chromium and WebKit.
