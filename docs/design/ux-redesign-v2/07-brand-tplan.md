# 07 Brand: TPlan

The owner supplied the real logo (a ticket-shaped bracket frame around the wordmark "TPlan"). It supersedes the
"Japan Trip" name chosen earlier in this redesign. The demo itinerary "Japan 2026" and the city page titles
("Tokyo – Japan 2026") are content, not brand, and are unchanged.

Source files: `frontend/src/assets/brand/tplan-logo.svg` (one colour, `fill="currentColor"`, viewBox 1657x638),
raster source and render check in `docs/design/ux-redesign-v2/brand/`.

## What changed

| Area | Change |
|---|---|
| Navbar (`Navbar.ts`) | Pin plus "Japan Trip" replaced by the inline TPlan logo (`BRAND_LOGO`, imported with `?raw`), 30 px tall, `currentColor` (ink; accent on hover). Same link, same `aria-label` ("TPlan, go to home"); the name is a visually hidden `.brand-name` span. The phone variant stays plain, non-link text (the bottom bar owns Home). Only the brand markup and `.nav-brand*` rules were edited. |
| Landing | Eyebrow is the text "TPlan" in its own case (`text-transform: none`; the logo is already in the navbar right above, so a second logo would repeat it). `<title>`, meta description, `aria-label` of the value points. |
| i18n | `nav.brand`, `nav.goHome`, `site.brand`, `landing.metaDescription`, `landing.points.label`, `profile.metaDescription`, `privacy.metaDescription`, `recover.metaDescription` in en and es. |
| Pages | `index`, `profile`, `privacy`, `recover` meta strings. Every shell page gets `<link rel="icon" ... icons/favicon-48.png>` next to the existing apple-touch-icon link (same eight pages). |
| PWA | `manifest.json` name and short_name "TPlan", new description. Icons `icon-192`, `icon-512`, `icon-maskable-512`, `apple-touch-icon` regenerated, plus `favicon-48.png`: warm paper `#f6f3ee`, ink `#14110f` logo. "any" icons carry the logo at 78% of the width; maskable at 58%, inside the central 80% circle. `scripts/generate-pwa-icons.mjs` now renders them with Playwright/Chromium (it used to draw a red disc). |
| Keycloak | New clone `keycloak/themes/japan-trip-v3` (from v2, which already held the redesign). Login header is the inline logo with "TPlan" as hidden text; every `realm.displayName!'Japan Trip'` fallback is the literal "TPlan" (the theme owns its brand, so the realm display name no longer leaks into copy); account theme sets the logo through `--keycloak-logo-url` (ink in light, paper in dark); e-mails say "TPlan" (see below); favicon is the logo on paper. v1 and v2 are untouched. |
| IdP token generator | `scripts/gen-idp-tokens.mjs` and `config/design-tokens.json` now target v3 (v2 keeps the regions it had, unchanged). `email.brand` is "TPlan" in `config/email-theme.json` and `backend/src/email/layout.ts`. CI runs the offline IdP static specs against v3 as well as v2. v3 is also in the theme lists of `ui-square-corners`, `email-contrast`, `email-theme` tests and `theme-dir.cjs`. |

E-mails keep a text wordmark ("TPlan", bold) on purpose: the template header says no images and no inline SVG, because Gmail and
Outlook strip inline SVG and block remote images by default. A bitmap logo would need a hosted URL and an image-blocking fallback;
that is a separate decision.

Left as they were: the static HTML snapshots in `tests/e2e/fixtures/idp-theme/` (captured from a real Keycloak, they bake in
"Japan Trip"; `idp-theme-render.spec.ts` asserts that baked text). Specs that run against a live theme (`idp-theme`,
`idp-theme-clientless`, `idp-passkey-labels`, `real-stack-journeys`) accept either brand string, so they pass before and after the pointer moves.

## Owner next step: switch the Keycloak pointer (its own commit, not done here)

Per `docs/practices/keycloak-theme-flow-versioning.md` this change does not touch Terraform. After the checks below pass in CI
and on a test realm, the owner switches the pointer in `terraform/keycloak/main.tf` (`keycloak_realm.japan_trip`):

```diff
-  login_theme  = "japan-trip"
+  login_theme  = "japan-trip-v3"
...
-  email_theme = "japan-trip"
+  email_theme = "japan-trip-v3"
```

and `terraform apply`. Optional in the same commit: `display_name = "TPlan"` (the realm display name is still "Japan Trip";
v3 no longer prints it, but the admin console and the page `<title>` of other themes do). The account theme is not set by
Terraform today; if the realm should use v3's account logo, add `account_theme = "japan-trip-v3"` in that commit.
Rollback: put the previous values back and apply. Do not edit or delete v3 while investigating. v1 stays the rollback target
until v3 has soaked; v2 becomes deletable when v3 is live and stable (policy: keep the active version and its predecessor).

Checks before the switch: `node scripts/gen-idp-tokens.mjs` (clean), the CI step "IdP theme static specs against japan-trip-v3", and
one real sign-in on a test realm serving v3 (`idp-flow`, `idp-theme-mobile-live`).

## Mobile lens

1. **Journey and cost.** Landing and first visit, and every page with the top bar. Cost unchanged: Home is 1 tap (bottom bar on phones, logo on wide screens). Estimated, no new control.
2. **Thumb zone and keyboard.** n/a: the brand is not a primary control; on phones it is plain text-level content in the top bar and Home is in the bottom bar. No input added.
3. **States.** The logo is inline (no request), so slow, offline and expired-session states are identical to before. The PWA icons are precached by the service worker as before (`pwa-icons.test.ts`).
4. **Alternatives and reflow.** The desktop brand link keeps a 44 px target on touch (`min-height: 44px`). Logo height is fixed at 30 px and width follows the 2.6:1 ratio (about 78 px), narrower than the old pin plus text, so the 320 px and 195 px rows reflow no worse than before.
5. **User data.** None.
6. **Nothing repeated on screen.** The landing eyebrow is a text name, not a second logo; on phones the brand stays non-link so Home is not repeated between the top and bottom bars (WP-18 untouched).
7. **Coverage row.** Text below.

## Evidence

- `cd frontend && npx tsc --noEmit && npx vitest run`: see the commit trailer of the final commit and the report; new `tests/brand-tplan.test.ts` pins the logo (one colour, aspect, accessible name), the strings in both languages, the manifest, the favicon links and the v3 theme, and that the Terraform pointer is unmoved.
- Screenshots (vite preview, logged out, 1280x800 and 390x844, light and dark): `docs/design/ux-redesign-v2/brand/landing-*.png`, `city-*.png`.
- Icons: `frontend/public/icons/`.

## COVERAGE.md row (for the integrator)

`| Brand and install identity | all pages, manifest, IdP | Product name TPlan with the owner's logo in the top bar (30 px, one colour, follows light and dark), PWA icons and favicon regenerated from it, sign-in, account and e-mail carry the same name in the clone japan-trip-v3 (pointer not yet switched) | Home 1 tap (bottom bar on phones, logo on wide screens), no new control | tests/brand-tplan.test.ts, tests/landing-hero.test.ts, tests/pwa-icons.test.ts, tests/bottom-nav.test.ts, tests/chrome-es.test.ts |`
