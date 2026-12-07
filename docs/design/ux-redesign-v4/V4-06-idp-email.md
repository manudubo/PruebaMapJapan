# V4-06: IdP and e-mails

Branch `wp/v4-06-idp-email`. The findings documents `01-production-findings.md` and `00-research-and-audit.md` of the v4 sweep were not in this checkout (they live on another branch), so the seven items were taken from the work-package brief.

## What changed

| # | Item | Change |
|---|------|--------|
| 1 | Sender name "TravelMap" | Default display name is now TPlan: `deploy/selfhost/scripts/lib/common.sh` (default when `MAIL_FROM_NAME` is empty, used for Keycloak and the backend), `deploy/selfhost/.env.example`, `DEFAULT_RESEND_FROM` and the Mailpit sender in `backend/src/auth/otp-email.ts`. **Operator action:** an existing server `.env` that sets `MAIL_FROM_NAME=TravelMap` (the old example value) keeps sending as TravelMap. Set `MAIL_FROM_NAME=TPlan`, run `./scripts/keycloak-apply.sh`, redeploy the backend. |
| 2 | Subject format | One consistent, **code-free** subject per purpose and language: `Your TPlan verification code`, `Tu código de verificación de TPlan`, and the same pattern for sign-in, recovery and password change (see the tests). The earlier owner rule stays: no code in any subject, because subjects show on lock screens and in notification previews. The stale "Japan Trip" comment in `otp-message.ts` is replaced. The preheader was reviewed too: it used to carry the code, it is now code-free (no existing decision in `OTP-ERGONOMICS.md` required it; that note only listed it as an experiment). |
| 2b | Body made detectable | The code appears once, as the sentence `Your TPlan code is 123456` / `Tu código de TPlan es 123456`, in the plain-text part and the HTML part, the six digits one contiguous token, large and selectable in HTML, no other 4+ digit number visible, no images. Tests pin all of this per language and purpose. |
| 2c | `OTP-Token` header (EXPERIMENTAL) | `OTP-Token: "123456"; origin="https://<public origin>"` (IETF draft-goto-otp-token-01) on OTP mails, once, top level, only when the first `ALLOWED_ORIGINS` entry is an https origin; `OTP_TOKEN_HEADER=0` turns it off (default on). No mail client reads it yet. `backend/src/email/otp-token-header.ts`. |
| 3 | Language | The app sends its UI language as `Content-Language: en` or `es` on every auth-flow request (`frontend/src/api/authFlows.ts`; CORS-safelisted, no server CORS change). The backend picks `Content-Language`, then `Accept-Language`, then Spanish only if both are unknown (`requestEmailLang` in `backend/src/email/layout.ts`). Used by login OTP, sign-up verification, recovery, security notices and collaboration notices. The password-change code e-mail never passed a language (always Spanish): fixed. |
| 4 | Resend cooldown | See below. |
| 5 | E-mail breaks mid-word at 390 px | `japan-trip-v4` `login.css`: the identity row wraps (the "Not you?" link drops under the address), the address keeps the full row, 14 px under 480 px, and `overflow-wrap: break-word` replaces `anywhere` (only an address wider than the card still breaks, at the edge). |
| 6 | Password shortcut on the passkey step | `japan-trip-v4` `template.ftl`: on `webauthn-authenticate` a visible "Use a password instead" button posts the chooser's own `authenticationExecution` for the password form (read from `auth.authenticationSelections`, defensively, inside `<#attempt>`). Passkey stays first; "Try another way" is kept only when more than passkey and password exist. The server decides exactly as before (the existing `idp-flow` e2e already posts that execution from the WebAuthn step). |
| 7 | Sign in after recovery | The "Sign in" button on "Your password is set" passes the recovered e-mail as OIDC `login_hint` (`login(target, { loginHint })`), so Keycloak's username step is pre-filled. Only the address travels (the user typed it; it is already in the recovery URL), never the code or password, and the person still signs in with passkey or password. Automatic sign-in after recovery was deliberately NOT done: it needs the password in the browser or a server-issued session, which weakens the flow. |

## Resend policy (item 4) and security trade-off

Cause: a pending code blocked the next request until it **expired** (10 min), so the countdown the UI showed was the time to expiry (up to ~527 s observed).

New policy (`backend/src/db/queries/otp.ts`, `OTP_RESEND_COOLDOWN_S = 60`, no migration):

- A code younger than 60 s blocks a new one: `otp_pending` with `retryAfter` equal to the rest of the 60 s (never more).
- After 60 s a resend retires the pending code (it can no longer be used) and mails a new one.
- The retirement only happens while the hourly cap still has room, so a user at the cap keeps the valid code they have.
- The UI already shows a visible countdown from the server's `retryAfter` (`verifyEmail.ts`, "Resend in N s"), persisted across reloads and tabs; it now counts at most 60 s.

Unchanged and still bounding abuse: 5 codes per user per hour, 5 guesses per code (at most 25 guesses an hour against 10^6 codes), per-user / per-address / per-IP route limits, atomic issuance (`otp_issue()` advisory lock), recovery limits (3 per address per hour, global ceiling). The old block never reduced guesses, since the cap and the 5-attempt limit did not depend on it.

Trade-offs: the previous code is invalidated on resend, so a user who requests twice and types the first code fails once. E-mail flooding of one address is bounded by the unchanged hourly cap (sign-up verification also keeps the per-address bucket). Two simultaneous resends at the cap boundary can retire a code and then hit the cap; the cost is a wait of at most the window, and parallel requests are already rate limited. Recovery for unknown accounts (`pending_recovery`) is silent by design (anti-enumeration) and keeps its existing rule; it has no visible countdown.

## Theme version

Clone `keycloak/themes/japan-trip-v4` of v3 (v1-v3 untouched; only test lists changed, and the e-mail theme test now treats v3 as a frozen TPlan version). Generator (`scripts/gen-idp-tokens.mjs`), `config/design-tokens.json`, `theme-dir.cjs`, CI (a v4 step) and the theme tests cover v4; `jpAssetVersion` regenerated. New spec `tests/e2e/idp-v4-static.spec.ts`. The Terraform pointer (`active_login_theme` in `terraform/keycloak/main.tf`) moves in its own commit.

## Rollback

- Theme: set `active_login_theme = "japan-trip-v3"` in `terraform/keycloak/main.tf` and `terraform apply`. v3 stays deployed. Do not delete v4 while investigating.
- Resend policy: set `OTP_RESEND_COOLDOWN_S` to a value of at least 600 in `otp.ts` (a pending code then blocks until expiry again).
- Subjects, language, login hint: revert the commits (backend and frontend are independent of the theme). The experimental header alone: `OTP_TOKEN_HEADER=0` in the server `.env`.

## Not verified

- Real Keycloak rendering of v4. The static specs pass for v4 and v3, but the render specs need a Playwright Chromium that is not installed here (7 browser specs fail to launch for v3 as well). The 390 px identity box was never seen in a browser.
- The password shortcut depends on Keycloak exposing `auth.authenticationSelections[].authExecName` and `authExecId` on the WebAuthn page. The names come from memory of the base `select-authenticator.ftl`; Keycloak was not run. If they differ, the shortcut does not render and the page behaves as v3 (by design). Check on the first apply with a passkey plus password account.
- Real mail clients and Gmail delivery: subjects and bodies are checked as strings and HTML only; no mail was sent, and whether Gmail shows "Copy code", whether Apple autofill triggers, and that previews and lock screens show no code were not seen. The `OTP-Token` header is read by no known client.
- `Content-Language` reaching the production backend unchanged through the reverse proxy.
- The server `.env` sender name (item 1).

## Mail-client detection (Gmail "Copy code", Apple Mail AutoFill)

Both are heuristic and undocumented for e-mail. Known facts, the Apple sender-domain caveat (we send from a Gmail address while the site is on a `ts.net` domain, so Apple autofill may not trigger; an owned domain with SPF/DKIM is the fix) and the manual test checklist for iPhone Mail with Safari and the Gmail app on Android and iOS are in `docs/design/OTP-ERGONOMICS.md`, section 9. None of it has been tested on a real device.


## Update 2026-12-07
The code-free subject and the sentence inside the code box were reverted after production use and a real Gmail example: see `OTP-ERGONOMICS.md` section 11. The subject leads with the code again and the code sits alone in its box.
