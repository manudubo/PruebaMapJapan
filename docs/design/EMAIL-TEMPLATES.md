# E-mail templates (MAIL-02)

Every e-mail the project sends has the web's look: Keycloak's (theme `keycloak/themes/japan-trip/email`) and the backend's one-time-code e-mail (`backend/src/email`).

## One look, one source

`config/email-theme.json` holds the design tokens (colours flattened from `frontend/src/styles/main.css`, font stacks, 600 px width, spacing, sizes). Since WP-06 it is itself **generated** from `config/design-tokens.json` (`node scripts/gen-idp-tokens.mjs --write`; the Keycloak `template.ftl` token block is generated with it and `frontend/tests/idp-tokens.test.ts` fails on hand edits). One mirror is still hand-kept, no build step:

| Mirror | Used by |
|---|---|
| `backend/src/email/layout.ts` (`TOKENS`, `renderHtml`, `renderText`) | backend OTP e-mail |
| `keycloak/themes/japan-trip/email/html/template.ftl` (`jp-tokens` block generated, macros by hand) and `text/template.ftl` | all Keycloak e-mails |

`backend/src/email/email-theme.test.ts` fails when a copy drifts from the JSON (and when the web's own tokens move), and `email-render.test.ts` checks that the rendered `<style>` block and page skeleton are identical in both sources.

Rules both follow: table layout, 600 px maximum, light colours inline (clients that drop `<style>` keep the design), one `<style>` block with only the dark-mode and narrow-screen overrides (`prefers-color-scheme: dark`, `color-scheme` metas), hidden preheader, bulletproof button, text wordmark (no images, no web fonts, no `<link>`, no `<script>`), the code in a large monospace block on its own line, a footer saying what to do if the mail was not asked for, Spanish (default) and English.

## Inventory

Keycloak 26.6.1 ships 17 e-mail templates; all are customised (html + text, es + en). Which ones can occur in this realm:

| Template | Sent when | Occurs here |
|---|---|---|
| `password-reset` | "Forgot password" | yes |
| `executeActions` | admin "send required actions" | yes |
| `email-verification`, `email-verification-with-code` | realm `verify_email` / `VERIFY_EMAIL` action | not by default: `verify_email=false`, the backend verifies with its own code (REG-02) |
| `email-test` | Realm settings, Email, Test connection | yes (admin) |
| `event-update_credential`, `event-remove_credential` | the realm's `email` event listener, for a password, passkey or authenticator app added/changed/removed on Keycloak's own pages | yes when `security_notice_emails` is on (see "Security notices") |
| `event-update_password`, `event-update_totp`, `event-remove_totp`, `event-login_error`, `event-user_disabled_by_*_lockout` | the same listener, for those event types | no: deliberately not mailed (see "Security notices"); kept branded in case the owner widens the list. Keycloak 26.6.1 has no "login from a new device" template |
| `identity-provider-link` | first broker login with a matching account | no identity providers configured |
| `org-invite` | organizations feature | no |
| `email-update-confirmation` | `update-email` feature | no |
| `workflow-notification` | workflows (resource policies) | no |

`terraform/keycloak/main.tf` sets `email_theme = "japan-trip"` (before this the realm used Keycloak's default e-mail theme). Both images copy `themes/`, so nothing else ships.

Backend: `sendOtpEmail` (login code, sign-up e-mail code, account-recovery code) builds subject, text and HTML in `otp-message.ts`: code first in the subject (`482916 es tu código de Japan Trip`), alone on a line in the text part, in its own monospace cell in the HTML part. The language comes from `Accept-Language` (Spanish unless English is clearly preferred). SMTP sends `multipart/alternative`; Resend and Mailpit get `html` too.

Backend, second mail: the security notice "your password was changed" (`security-notice.ts`, below).

Messages are plain text (no HTML in `messages_*.properties`), and the html templates run with `output_format="HTML"`: every `${...}` is escaped, nothing uses `?no_esc` or `kcSanitize` (SEC-11).

## Security notices (PWD-NOTIFY-01, KC-EVENTS-01)

Two sources, one mail per change, never two. Subjects never carry data (a lock screen may show them).

**Changes made through our API: the backend mails** (`backend/src/email/security-notice.ts`, sent by `auth/security-notice.ts`). After `POST /api/auth/password-change/confirm` and `POST /api/auth/recovery/confirm` succeed (Keycloak answered 2xx, the code is spent), the account's own address gets: what happened (a change confirmed with an e-mail code / a reset with the recovery code), when (UTC, human and ISO form), the approximate origin when known, whether the other sessions were signed out (only for a change, and only when every one was really ended: otherwise it says it could not confirm), and what to do if it was not them (recover the account: button + spelled-out link to `recover.html`; check the mailbox; "we never ask for your password or a code"). Spanish by default, English with `Accept-Language`; subjects `Cambió la contraseña de tu cuenta de Japan Trip` / `Your Japan Trip password was changed` (recovery: `Se restableció…` / `…was reset`).

- Never blocks or fails the change: it is sent in the background after the Keycloak call (`waitUntil` on Workers), every error is logged without the address (`password_change.notice_failed`, `recovery.notice_failed`; success `…notice_sent`, ids only).
- No new PII stored. Origin: the network is `clientIp()` (the TCP peer, or the entry `TRUSTED_PROXY_HOPS` from the right of the forwarding header), shown **only when `TRUSTED_PROXY_HOPS` > 0** (with no declared proxy the "peer" behind Caddy is the proxy, which would mislead), masked to the first two numbers (`203.0.x.x`; IPv6 the first two groups), never private/loopback; the device is "Firefox (Linux)" from fixed names, never the raw User-Agent. The mail says how they were derived; none of it is written anywhere.
- Cannot be used to spam: one notice per successful confirm, and a confirm needs a code mailed to that same address by the OTP flow (one pending code, at most 5 per hour per account, atomic single use: 5 parallel confirms give one change and one notice). A wrong guess never triggers it, nothing is retried. So notices ≤ codes already mailed; the OTP limits are the notice limits. (Tests: `backend/tests/adversarial/password-change.test.ts`, `recovery.test.ts`.)
- Recovery of a verified account does not end other sessions today (only a never-verified one is purged), so its notice makes no claim about sessions.

**Changes made on Keycloak's own pages: Keycloak mails** (`kc_action=UPDATE_PASSWORD`, "forgot password", passkey added/removed). They bypass the backend, so the realm gets Keycloak's `email` event listener (`security_notice_emails`; `.env` `SECURITY_NOTICE_EMAILS`, default true for self-hosting, false in the module). What was found on a real Keycloak 26.6.1:

1. A listener receives **every** event, whatever the realm's "enabled event types" say (those only filter what is *stored*). The `email` listener's own filter is a **server** option: `spi-events-listener--email--include-events` (env `KC_SPI_EVENTS_LISTENER__EMAIL__INCLUDE_EVENTS`). Without it a failed sign-in mails the account (`LOGIN_ERROR`): a way to spam an address. `deploy/selfhost/docker-compose.prod.yml` and `scripts/ci/keycloak-flow.sh` set it; a Keycloak started otherwise must set it before the listener is turned on.
2. `UpdatePassword` raises **both** `UPDATE_CREDENTIAL` (credential_type=password) and `UPDATE_PASSWORD`; `UpdateTotp` raises `UPDATE_CREDENTIAL` and `UPDATE_TOTP`; `WebAuthnRegister` raises `UPDATE_CREDENTIAL` only; `DeleteCredentialAction` raises `REMOVE_CREDENTIAL`. Mailing both would send two mails per password change, and Keycloak cannot vary the subject by detail. **Decision: include only `UPDATE_CREDENTIAL,REMOVE_CREDENTIAL`**: exactly one mail per change for password, passkey and authenticator app. The two templates word each `credential_type` (password / passkey / authenticator app / other) with a generic subject (`Security notice: your sign-in was changed` / `…a sign-in method was removed`; Spanish `Aviso de seguridad: …`).
3. The admin API (`PUT /users/{id}/reset-password`, which the backend uses for both flows above) raises **no** user event, and the listener ignores admin events. Verified on the real server: the backend's change/recovery and Keycloak's mail never overlap, so there is no double mail. (An admin resetting a password in the console is not mailed: a deliberate admin action; if the account is given a temporary password, the user's own change through `UpdatePassword` is.)
4. By default nothing is stored: `keycloak_realm_events` sets `events_enabled=false` and admin events off (no IP, user id or credential detail at rest). `jboss-logging` stays (Keycloak's default).
5. The listener only mails **verified** addresses (verified on 26.6.1: an unverified account that changes its password, or a sign-up enrolling its passkey, gets nothing). So a sign-up cannot be used to mail someone, and `idp-registration.spec.ts` ("no Keycloak mail") still holds with the listener on.
6. Language (KC-I18N-01): the realm has internationalization on (`en`, `es`; default `en`), so Keycloak mails in the user's `locale` attribute when it has one, else in the language of the browser session that triggered the mail (Accept-Language, or `ui_locales` on the authorize request), else English. There is no language picker on the login pages (owner decision: auto-detection only). `tests/e2e/idp-i18n.spec.ts` proves it on a real Keycloak and `idp-security-notices.spec.ts` proves the Spanish and English notices.
7. Audit storage (opt-in `store_credential_events`, `credential_events_retention_days`): stores only `UPDATE_CREDENTIAL`/`REMOVE_CREDENTIAL` with an expiry; admin events stay off. Default: nothing stored.

Turn it off: `SECURITY_NOTICE_EMAILS=false` in `deploy/selfhost/.env`, then `./scripts/keycloak-apply.sh` (removes the listener; the backend notices stay). Verified against a real Keycloak: `tests/e2e/idp-security-notices.spec.ts` (one mail, es/en, no secret; no mail on failed sign-ins; passkey added/removed).

## Preview

```bash
node scripts/email-preview.mjs --out /tmp/mail-preview --shots   # open /tmp/mail-preview/index.html
```

Renders every template to static files (also with an XSS payload in every user-controlled value; the credential notices once per `credential_type`, and the backend password-changed notice for a change and a recovery) and screenshots light/dark at 375 and 600 px with Chromium. Needs a JDK and FreeMarker 2.3.32 (`$FREEMARKER_JAR`, `$KC_HOME/lib/lib/main`, or a sha256-pinned download from Maven Central).

Keycloak mails are rendered by `scripts/email-preview/KcEmailHarness.java`: FreeMarker (Keycloak's engine) with the model `FreeMarkerEmailTemplateProvider` provides. It does not reproduce Keycloak's theme-parent message fallback (a missing key is an error) or MIME assembly.

## What was verified against a real Keycloak 26.6.1

A start-dev Keycloak with this theme and Mailpit sent: execute actions (es, en), verify e-mail (es, en), password reset, test message, password-changed and credential-changed notices, failed sign-in notice (events listener `email`), organization invitation. For seven of them the HTML and text were identical to the harness output after normalising dates, links, IPs and expiry (the harness copies Keycloak's `msg` and `linkExpirationFormatter`). Not triggered for real: `email-verification-with-code`, `email-update-confirmation`, `identity-provider-link`, the TOTP/remove-credential/lockout notices and the workflow notice (harness only).

Not verified: how Gmail, Apple Mail, Outlook (Word engine) and the mobile clients draw them. The dark-mode block is honoured by Apple Mail and most iOS/Android clients; Gmail and Outlook may recolour or ignore it, which is why the inline light design must stand on its own.

## Mobile clients and dark mode (WP-08)

What was **measured** (no real client was available; see "Not verified"): WCAG contrast of every text/background pair the layout draws, from `config/email-theme.json`, pinned by `frontend/tests/email-contrast.test.ts`.

| Pair | Light | Dark |
|---|---|---|
| text on page / on card | 15.5 / 16.8 | 19.3 / 15.6 |
| muted on card | 7.9 | 6.6 |
| subtle on card / on page (notes, footer) | 5.1 / 4.7 | 5.9 / 7.3 |
| link on card | 5.9 | 6.0 |
| code on its block | 15.5 | 12.8 |
| button text on button | 4.7 | 4.7 |
| accent bar on card (non-text, 3:1 needed) | 4.7 | 4.7 |

All pairs are at least 4.5:1 in both schemes. The same test checks that every `jp-*` class in the markup has a dark rule, that no subject carries a value, that there is no image/remote content/rounded corner, and that the one-time code stays out of every subject (the code is in a preheader only in `emailVerificationCodePreheader`, the mail this realm does not send because `verify_email=false`; unchanged here, since moving the code in or out of previews is the owner's decision, `OTP-ERGONOMICS.md` section 3).

What was **not** changed, and why: the dark `<style>` block and the page skeleton must stay byte-identical with `backend/src/email/layout.ts` (`email-render.test.ts`), which is not part of this change. So no client-specific selector was added. Proposal for a paired change (template.ftl + layout.ts together, then verify in clients): Outlook mobile/web dark mode recolours through `[data-ogsc]` / `[data-ogsb]` attribute selectors that `prefers-color-scheme` does not reach, and Gmail's apps apply their own inversion to the inline light colours (the code block and the 4 px accent bar are the parts most at risk).

Not verified: Gmail iOS/Android, Apple Mail, Outlook mobile and Samsung Mail rendering of dark mode (needs Litmus/Email on Acid or real accounts).
