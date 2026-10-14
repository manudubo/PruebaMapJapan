# E-mail templates (MAIL-02)

Every e-mail the project sends has the web's look: Keycloak's (theme `keycloak/themes/japan-trip/email`) and the backend's one-time-code e-mail (`backend/src/email`).

## One look, one source

`config/email-theme.json` holds the design tokens (colours flattened from `frontend/src/styles/main.css`, font stacks, 600 px width, spacing, sizes). Two hand-kept mirrors, no build step:

| Mirror | Used by |
|---|---|
| `backend/src/email/layout.ts` (`TOKENS`, `renderHtml`, `renderText`) | backend OTP e-mail |
| `keycloak/themes/japan-trip/email/html/template.ftl` (`jp-tokens` block, macros) and `text/template.ftl` | all Keycloak e-mails |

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
| `event-update_password`, `event-update_credential`, `event-remove_credential`, `event-update_totp`, `event-remove_totp`, `event-login_error`, `event-user_disabled_by_*_lockout` | the realm's `email` event listener | only if the listener is enabled (it is not in `terraform/keycloak`); Keycloak 26.6.1 has no "login from a new device" template |
| `identity-provider-link` | first broker login with a matching account | no identity providers configured |
| `org-invite` | organizations feature | no |
| `email-update-confirmation` | `update-email` feature | no |
| `workflow-notification` | workflows (resource policies) | no |

`terraform/keycloak/main.tf` sets `email_theme = "japan-trip"` (before this the realm used Keycloak's default e-mail theme). Both images copy `themes/`, so nothing else ships.

Backend: `sendOtpEmail` (login code, sign-up e-mail code, account-recovery code) builds subject, text and HTML in `otp-message.ts`: code first in the subject (`482916 es tu código de Japan Trip`), alone on a line in the text part, in its own monospace cell in the HTML part. The language comes from `Accept-Language` (Spanish unless English is clearly preferred). SMTP sends `multipart/alternative`; Resend and Mailpit get `html` too.

Messages are plain text (no HTML in `messages_*.properties`), and the html templates run with `output_format="HTML"`: every `${...}` is escaped, nothing uses `?no_esc` or `kcSanitize` (SEC-11).

## Preview

```bash
node scripts/email-preview.mjs --out /tmp/mail-preview --shots   # open /tmp/mail-preview/index.html
```

Renders every template to static files (also with an XSS payload in every user-controlled value) and screenshots light/dark at 375 and 600 px with Chromium. Needs a JDK and FreeMarker 2.3.32 (`$FREEMARKER_JAR`, `$KC_HOME/lib/lib/main`, or a sha256-pinned download from Maven Central).

Keycloak mails are rendered by `scripts/email-preview/KcEmailHarness.java`: FreeMarker (Keycloak's engine) with the model `FreeMarkerEmailTemplateProvider` provides. It does not reproduce Keycloak's theme-parent message fallback (a missing key is an error) or MIME assembly.

## What was verified against a real Keycloak 26.6.1

A start-dev Keycloak with this theme and Mailpit sent: execute actions (es, en), verify e-mail (es, en), password reset, test message, password-changed and credential-changed notices, failed sign-in notice (events listener `email`), organization invitation. For seven of them the HTML and text were identical to the harness output after normalising dates, links, IPs and expiry (the harness copies Keycloak's `msg` and `linkExpirationFormatter`). Not triggered for real: `email-verification-with-code`, `email-update-confirmation`, `identity-provider-link`, the TOTP/remove-credential/lockout notices and the workflow notice (harness only).

Not verified: how Gmail, Apple Mail, Outlook (Word engine) and the mobile clients draw them. The dark-mode block is honoured by Apple Mail and most iOS/Android clients; Gmail and Outlook may recolour or ignore it, which is why the inline light design must stand on its own.
