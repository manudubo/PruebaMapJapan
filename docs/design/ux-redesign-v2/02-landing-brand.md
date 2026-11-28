# 02 Landing and brand

Module: landing page, navbar brand, i18n strings for landing and nav. Screenshots: `docs/design/ux-redesign-v2/landing/`
(desktop 1280x800 and mobile 390x844, light and dark, plus full-page). Built with `VITE_REGISTRATION_ENABLED=true`.

## What changed

1. **Hero photo is visible.** The hero image was blurred 9px at 18% opacity under an 82% to 88% veil. Now: no blur, opacity 1,
   and a scrim made of `color-mix(in srgb, var(--jp-bg) N%, transparent)` that is strongest behind the copy and fades to clear
   (left to right on wide screens, bottom up on phones, where the copy sits at the bottom). No hard-coded colours. The existing AVIF
   preloads, `image-set` with WebP and JPEG fallbacks and `inset` box are unchanged (`tests/lcp-budget.test.ts` still green).
   The asset (`demo-hero*`) is a screenshot of a city page with a black frame and app chrome, so the CSS crops it to the map
   itself (`background-size`/`position` per breakpoint). A real photograph would be better; swapping the asset needs no CSS change
   beyond those two lines.
2. **One primary action.** Hero: "Sign up" (primary) and "See a sample itinerary" (a real secondary button, `#landing-demo-link`,
   was the underlined "View demo" link). Sign in stays in the top bar (wide) and the bottom bar (phones). The hero's own Sign in
   button stays in the DOM (landing.ts wiring, e2e) but is `display: none` unless it is the primary action (sign-up off in the build)
   or the signed-in shortcut "Go to dashboard". The top bar no longer shows "Sign up" on `index` (the hero owns it).
3. **One brand lockup.** Map-pin mark (inline SVG, 24 viewBox, `currentColor`, accent token) plus wordmark "Japan Trip", the exact
   string and pin the Keycloak login shows (`realm.displayName!'Japan Trip'`, pin in `keycloak/themes/japan-trip-v2/login/template.ftl`).
   Used in the navbar link (desktop and short landscape), as plain content on phones (the bottom bar has Home), and in the hero eyebrow.
   `nav.brand` and `site.brand` are now "Japan Trip" (en and es), so the `<title>` matches too. The Home link keeps its href
   (`HOME_HREF`) and an accessible name that now includes the visible text ("Japan Trip, go to home"; WCAG 2.5.3 label in name).
4. **Height and value points.** Hero is `calc(82dvh - 56px)` (bar plus hero is 82dvh; was 100dvh). Three static value points (map, offline,
   share) sit between hero and demo: HTML only, no script, no layout shift. Strings in `landing.points.*` (en, es).
5. **Typography.** Title uses `var(--jp-font-display, var(--jp-font))`, `clamp(40px, 8.4vw, 80px)`, tighter tracking, left aligned.
   `--jp-font-display` is not defined yet (foundation agent); `tests/css-tokens.test.ts` has a one-line `PENDING_TOKENS` allowance for
   it in `index.html`: remove it when the token lands.

## Contrast evidence

Worst single pixel of the backdrop under each element (copy hidden, screenshot, WCAG ratio against the computed text colour):

| Element | Desktop light | Desktop dark | Mobile light | Mobile dark |
|---|---|---|---|---|
| Eyebrow (13px) | 6.46 | 8.02 | 6.11 | 8.11 |
| Title (large, needs 3) | 5.42 | 3.53 | 13.25 | 17.64 |
| Tagline | 6.11 | 7.35 | 6.64 | 7.73 |
| Secondary button | 13.5 | 18.5 | 14.9 | 19.3 |

Measured, not estimated. Dark desktop is the closest margin (title over the brightest marker).

## Tests

- New `frontend/tests/landing-hero.test.ts`: one primary, demo is a secondary anchor, Sign in rules, photo (no blur, opacity 1, 82dvh),
  tokens only, three points between hero and demo, brand string equals the Keycloak string, navbar lockup.
- Updated: `bottom-nav`, `chrome-es`, `site-es`, `signup-entry-points` (header hides Sign up on the landing), `css-tokens`.
- e2e (not run here, no stack): `fixtures/sessionControls.ts` (`signUpControl` is the hero button), `landing.spec.ts`,
  `session-lifecycle.spec.ts` (anonymous sign-in goes through `signInControl`), `landing-es.spec.ts`.
- `npx tsc --noEmit` clean; `npx vitest run`: 273 files, 7788 tests passed.

## Mobile lens (landing, 390x844)

1. **Journey and cost.** First visit and sign-up. Sign up: 1 tap from the first screen (measured in the screenshot: the button is in view, no scroll). Sample itinerary: 1 tap. Sign in: 1 tap on the bottom bar (estimated, unchanged).
2. **Thumb zone and keyboard.** Both hero buttons are in the lower half, full width, 48px tall; the primary is above the bottom bar. No field on this page, so keyboard n/a.
3. **States.** Slow load: hero text is static HTML, the image loads behind a solid `--jp-bg` that the scrim ends in, so text never waits for it. Auth service down: existing notice with Retry, unchanged. Offline: unchanged (service worker). Expired session: n/a on the landing (signed-out view).
4. **Alternatives and reflow.** No gesture-only control. Targets 48px; value points stack to one column at 640px; copy is `max-width` bound and wraps at 320px (checked by CSS, estimated; the buttons stack full width at 480px).
5. **User data.** None touched. Theme choice in localStorage as before.
6. **Nothing repeated.** Sign up only in the hero (header hides it on index); Sign in only in the header (wide) or bottom bar (phones); Home only in the header on wide, bottom bar on phones (brand is plain text on phones); the hero's own Sign in is hidden unless it is the primary or the shortcut.
7. **Coverage row.** Text below.

## COVERAGE.md row (for the integrator)

`| Landing and first visit | index.html | Hero photo visible with AA scrim, one primary (Sign up) and one secondary (See a sample itinerary), Sign in in the header or bottom bar, brand lockup Japan Trip shared with the sign-in page, three value points | Sign up 1 tap, sample 1 tap, Sign in 1 tap (bottom bar) at 390x844 | tests/landing-hero.test.ts, tests/signup-entry-points.test.ts, tests/bottom-nav.test.ts |`

## Left for others

- `Travel Planner` still appears in `recover.metaDescription` and the profile and privacy meta strings (other modules).
- A real photograph for the hero would improve on the cropped screenshot; keep the three file widths and the lcp-budget limits.
