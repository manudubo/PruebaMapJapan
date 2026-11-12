# Mobile coverage matrix

The owner mostly uses the app from a phone, so mobile is a tested target, not a screenshot exercise.
This file says what is covered, by which spec, and what can only be checked on a real device.

## How it is tested

| Piece | Where |
|---|---|
| Projects `mobile` (iPhone 13 descriptor) and `mobile-android` (Pixel 7) | `tests/playwright.config.ts` |
| Engine | **Chromium** for both (only Chromium is installed in CI and in the dev sandbox). `MOBILE_ENGINE=webkit npx playwright test --project=mobile` runs the iPhone project on real WebKit where `npx playwright install webkit` was done. WebKit has **not** been run for this batch. CI job `e2e-webkit` (E2E-03) runs `mobile-layout` and `mobile-touch` on real WebKit with the iPhone 13 descriptor (project `mobile-webkit`), next to the scoped desktop `webkit` project (auth, auth-return-to, session-lifecycle, trip-create-validation, trips). Its first CI run is the validation. |
| Project `firefox-mobile` (Gecko, 412x839, mobile Firefox UA, touch) | `tests/playwright.config.ts`. Playwright's Firefox has no `isMobile`, so it checks the Gecko engine at phone size, not mobile-browser behaviour. Runs `mobile-layout`, `mobile-touch`, `mobile-compat`. Needs `npx playwright install firefox`; **not run in CI and not run in the dev sandbox** (no Firefox installed there). On demand: `npx playwright test --project=firefox-mobile`. |
| Project `perf` (Pixel 7, full Chromium with the bfcache enabled) | `perf-cls.spec.ts`, `bfcache.spec.ts`. Never part of a per-PR job (docs/CI-COST.md): run it on demand or in the weekly / `workflow_dispatch` run. The default headless shell never supports the bfcache, hence `channel: 'chromium'`. |
| What the `mobile` project does NOT detect | It is Chromium with an iPhone user agent: every Chromium API is present, so a missing `navigator.share` / `vibrate` / `wakeLock` / `OTPCredential` or a refusing WebAuthn can never fail there. `mobile-compat.spec.ts` deletes those APIs by injection (`fixtures/compat.ts`) in every phone project. |
| Layout sweep, every screen x 320/360/375/390/414/430, 667x375 landscape, 768 and 1024 | `tests/e2e/mobile-layout.spec.ts` (+ `fixtures/mobile.ts` audit, `fixtures/mobileScreens.ts` screen list) |
| Touch journeys, gestures, keyboard overlap | `tests/e2e/mobile-touch.spec.ts` |
| Document contracts, dialogs, OTP, motion, dark, enlarged text, offline, color-scheme declaration | `tests/e2e/mobile-platform.spec.ts` |
| Absent APIs by injection, in-app user agents (Instagram, Facebook, GSA, WhatsApp, Line), system colour scheme, forced colors, blocked storage | `tests/e2e/mobile-compat.spec.ts` + `fixtures/compat.ts` |
| CLS per screen at 390px (hermetic, fast) | `mobile-layout.spec.ts` (`layout shift stays within the CLS budget`) |
| CLS of the city and landing pages on emulated slow 4G + 4x CPU | `tests/e2e/perf-cls.spec.ts` (`perf` project) |
| bfcache: Back restores landing, city, dashboard, trip, profile; no `unload`, no `no-store` | `tests/e2e/bfcache.spec.ts` (`perf` project) |
| Measurement scripts (Core Web Vitals sweep, a11y/bfcache probe, production-like server, bundle sizes) | `scripts/perf/` (usage line at the top of each file) |
| Review screenshots (opt-in: `MOBILE_SCREENSHOTS=<dir>`) | `tests/e2e/mobile-screens.spec.ts`, keepers in `docs/design/mobile-screens/` (21 PNG regenerated on 2026-11-12 from 9790df4: header, bottom bar, markers; list and command in its README) |
| Unit: map touch guard | `frontend/tests/map-touch-gestures.test.ts` |

The layout audit (`audit()` in `fixtures/mobile.ts`) runs inside the page and walks open shadow roots
(`<travel-nav>`, `<search-bar>`). Per viewport it fails on: horizontal scroll of the document,
controls outside the viewport (scroll containers and pannable maps excepted), tap targets under
44x44 (inline text links, stretched card links and Leaflet attribution excepted; native
checkboxes are measured through their label; map markers through a hit-test of a 44px box),
and text fields under 16px (iOS zooms on focus).

Added by package K (all in the same in-page `audit()`): a **24x24 hard floor** (WCAG 2.5.8, always on:
the app has no target under 24px today and must not regress), computed text contrast (WCAG 1.4.3, 4.5:1 or
3:1 for large text, backgrounds composited through translucent layers; skipped where a gradient, image or
canvas sits behind the text), per-element overflow past the viewport and `body.scrollWidth` (not only
the document's), plus helpers for CLS (`CLS_INIT` / `readCls`), a simulated on-screen keyboard
(`KEYBOARD_INIT` / `setKeyboard`: a controllable `visualViewport`) and the colour-scheme declaration.

### Strict thresholds (on by default since package S)

The measurements run in every layout test and are attached to the report as annotations (`strict:<name>`).
They **fail** by default now; a variable only switches one back to "annotate" for a machine or branch that is
known to be behind.

| Threshold | Gates | Opt-out | State |
|---|---|---|---|
| Strict set | text contrast (all text, markers included), per-element overflow, `body.scrollWidth`, CLS <= 0.05 per screen, `color-scheme` + `theme-color` per scheme, `--jp-kb` and no fixed bottom UI under a 300px keyboard, in-app banner, uncaught errors with storage blocked | `MOBILE_STRICT=0` | green on `mobile` (Chromium) |
| Marker chips | contrast of map markers, legend chips, hotel button (4.5:1) | `MOBILE_STRICT_MARKERS=0` | green: owner decision applied (foreground tokens, see DESIGN-TOKENS.md) |
| `perf-cls` | CLS <= 0.1 (soft 0.05) on slow 4G + 4x CPU | `PERF_STRICT=0` | green on `perf` |
| `WEBKIT_COMPAT=1` | adds `mobile-compat` and `idp-theme-mobile` to `mobile-webkit` | still opt-in | neither has run on WebKit; enable after the first `e2e-webkit` run. `idp-theme-mobile` renders committed Keycloak HTML snapshots from its own in-process server, so the job does not need the theme served |
| `MOBILE_SCREENSHOTS=<dir>` | (existing) screenshot generator | - | - |

What the strict audit found and how each was resolved (package S):

| Finding | Class | Resolution |
|---|---|---|
| Landing eyebrow / tagline / "Sign in" 3.1-3.5:1 | test false positive | measured while the hero copy was dimmed by its scroll parallax (`landingHero.ts`, opacity 0.7 at scrollY 662) and mid-transition; the spec scrolls to the top and `audit()` waits for finite animations. The tokens already passed at rest (7:1, 4.7:1) |
| Weather / news / widget text 1.2-3.1:1 (varying between runs) | test false positive | text measured mid fade-in; same fix |
| Leaflet attribution 3.4:1 | app defect | the control had `opacity: 0.8` on top of the tertiary text colour: now opaque |
| News source name 2.8:1 | app defect | `opacity: 0.7` on `.widget-meta span:first-child`: weight instead |
| "Directions" label 4.40:1, optional day button 4.13:1 | app defect | `--jp-directions-icon` `#1e7a34`; `--jp-optional-text` |
| Active day count chip 3.0:1 (editor) | app defect | dark wash behind the number (override in core.css, `trip-edit-activity.css` is not ours) |
| Marker 1-8 numbers, hotel "H" and button, legend chips, editor row numbers | owner decision, applied | `--jp-marker-N-fg` tokens, `modules/markerColors.ts`, 2 fills darkened (DESIGN-TOKENS.md) |
| Uncaught `SecurityError` with `localStorage` blocked | app defect | the inline theme bootstrap in all 16 HTML pages read `localStorage` outside try/catch |
| Bottom bar under a 300px keyboard | app defect | `BottomNav` rides on `--jp-kb` |
| CLS 0.11-0.36 on dashboard and editor (footer and grid pushed down) | app defect | sticky footer (flex body); the editor footer is not rendered until the workspace is revealed |
| `color-scheme` / `theme-color` per scheme, overflow per element, `--jp-kb` publication, tokyo CLS | already fixed | green with no change (packages A, B, D, L) |

Not ours, unchanged: 6 `editor-no-overflow` failures and `mobile-touch` "city search" (base failures); the
`mobile-touch` "search by touch" row-height check is occasionally flaky when 2 workers compete for the CPU (passes alone).

Run: `npm run build:frontend && cd tests && SKIP_REAL_AUTH=1 npx playwright test --project=mobile --project=mobile-android`
(CI builds and previews the same way; local `vite dev` breaks the `**/api/**` mocks).

Legend: **T** automated test, **V** visually reviewed (screenshots), **-** not applicable, **R** real device only, **gap** known gap.

## Journeys x checks

| Journey / screen | 320-430 layout | Landscape 667x375 | Tablet 768/1024 | 44px targets | 16px inputs | Touch interaction | Dark | Reduced motion | Enlarged text (150%) | Offline |
|---|---|---|---|---|---|---|---|---|---|---|
| Landing `index.html` | T V | T | T | T | T | T (theme, Sign in) | V | T | - | - |
| Demo overview `#demo` (map, city cards, countdown) | T V | T | T | T (markers, zoom) | T | T (search; map gestures) | V | - | - | - |
| City pages x8 (tokyo ... tokyo2) | T V (tokyo) | T | T | T (markers, zoom, hotel button) | T | T (map gestures on tokyo) | V | - | - | T (tokyo.html) |
| Dashboard (cards, empty state) | T V | T | T | T | T | T (profile link, search) | T V | T | T | - |
| Trip view: overview + city | T V | T | T | T | T | gap (no tap-through of city cards) | T V | T | T (overview) | - |
| Trip editor: step 1 Trip | T V | T | T | T | T | T (steps, tabs) | V | - | - | - |
| Trip editor: step 2 Route + place search | T V | T | T | T | T | T (suggestion tap, move buttons) | T V | - | T | - |
| Trip editor: city view (days, places, hotel) | T V | T V | T | T | T | T (touch drag reorder, move, undo, drop-a-pin, hover-less actions, focus ring) | T V | T | T | - |
| Trip editor: step 3 Share | T V | T | T | T | T | gap (copy link not driven) | V | - | - | - |
| Trip editor: save banner / offline banner | gap | gap | gap | gap | - | gap | - | - | - | gap |
| Undo snackbar | T (on screen, 44px Undo) | - | - | T | - | T | - | - | - | - |
| Profile (account info, passkeys list) | T V | T | T | T | T | T (reached from navbar) | T | - | T | - |
| Passkey invitation dialog | T V | T | - | T | - | T (Not now) | V | - | - | - |
| Email verification (OTP, resend cooldown) | T V | T | T | T (44px digits) | T | T (one-time-code insertion submits) | - | - | - | - |
| Recover (`recover.html`) | T V | T | T | T | T | - | - | - | T | - |
| Navbar (links, auth, theme) | T | T | T | T (shadow DOM) | - | T (theme, sign in, profile) | V | - | - | - |
| Search bar (global + user scope) | T | T | T | T (clear, rows) | T | T (tap to open, tap result, clear) | - | - | - | - |
| Keycloak login / register screens | T V (17 captured screens x 320/375/390/430 + Pixel 7, `idp-theme-mobile`) | gap | gap | T | T | T (keyboard-sized 320x480 viewport, pointer-fine focus: `idp-mobile-ergonomics`; real keyboard R) | T V | T | T (320 and 430, px text x1.5) | - |
| Offline / PWA | - | - | - | - | - | - | - | - | - | T (SW serves tokyo.html offline), T (manifest installable, no orientation lock) |

Cross-cutting rows:

| Concern | Status |
|---|---|
| Horizontal overflow at 320-430, landscape, tablets | T on every screen |
| Viewport meta (device-width, zoom never blocked) on all 14 pages | T |
| 100dvh instead of 100vh (landing hero, body) | T (CSS contract); R for the real URL-bar behaviour |
| Safe-area insets | undo snackbar uses `env(safe-area-inset-bottom)` (T, contract). The pages do not set `viewport-fit=cover`, so Safari insets content itself; R to confirm in standalone mode |
| Virtual keyboard overlap | T with a shrunken viewport (focused field visible, not covered by the fixed snackbar); R for iOS `visualViewport` behaviour |
| Map: one finger scrolls the page, two fingers move/zoom | T (touch-action contract, hint on one-finger drag, pinch zoom via CDP); unit test for the guard; headless Chromium does not turn synthesised swipes into scrolls, so the real swipe is R |
| Hover-only affordances | T on the editor rows (`hover: none` asserted); no hover-only reveal found elsewhere |
| `:focus-visible` after a tap | T (no ring on a tapped button) |
| Slow 3G / CPU throttle loading states | CLS on slow 4G + 4x CPU: T (`perf-cls`, gated by `PERF_STRICT`); loading skeletons: gap (covered by `dashboard-trips` / `trip-view` specs on desktop) |
| Layout shift (CLS) per screen | T measured and asserted on every screen (hermetic mocks load fast, so the slow-network number in `perf-cls` is the realistic one) |
| Text contrast (computed) | T by default (`MOBILE_STRICT=0` annotates only), marker chips included |
| Touch targets under 24px | T always on (WCAG 2.5.8) |
| `color-scheme` and `theme-color` per scheme | T under `MOBILE_STRICT` (landing); R for Samsung forced dark |
| Missing share / vibrate / wakeLock / OTPCredential, WebView passkeys | T by injection (`mobile-compat`), every phone project |
| In-app browsers (Instagram, Facebook, Google app, WhatsApp, Line) | T load + no errors by user agent; banner asserted under `MOBILE_STRICT` once package J lands; R for the real WebViews |
| Forced colors (Windows high contrast), system dark / light first visit, blocked storage | T (`mobile-compat`) |
| Virtual keyboard through `visualViewport` | T simulated (`--jp-kb`, fixed UI not covered) under `MOBILE_STRICT`; R for the real iOS behaviour |
| bfcache | T 5/5 pages restored, no `unload`, no `no-store` (`bfcache`, `perf` project; `beforeunload` allowed only in the editor) |
| Gecko (Firefox) at phone size | T on demand (`firefox-mobile`), not run in CI or in the dev sandbox |
| Long-press / context menu, tap highlight | gap (not asserted); R |

## Bugs found and fixed

1. Editor, dashboard, profile, map controls had 32-36px targets and 13-15px text fields (iOS focus-zoom). Fix: `(pointer: coarse)` block (main.css, trip-edit.css), keyed on the pointer so narrow desktop windows keep the compact UI.
2. Editor destination/place rows crushed the name to ~34px at 320px once targets became 44px. Fix: rows wrap (actions under the name; time under the place name).
3. `<travel-nav>` and `<search-bar>` live in shadow roots, so main.css never reached them: navbar targets were 34-36px and the search clear button 28px. Fix: touch rules inside the components.
4. A trip's city links were squeezed into a ~60px scroller beside the account buttons; at 360px even "My Trips" was cut. Fix: the links get their own row on phones.
5. A full-width map captured every vertical swipe (page could not scroll past it). Fix: one-finger drag off on touch screens, pinch still pans/zooms, short hint.
6. Leaflet zoom buttons (30px) and markers (28px hit area) enlarged on touch (hit area only for markers).
7. One-digit OTP boxes were 38px wide at 360px: now 44px.
8. Landing hero and body used `100vh` (taller than the visible area under a collapsing URL bar): `100dvh`.
9. Undo snackbar ignored the iPhone home indicator.
10. `manifest.json` locked `portrait-primary`: an installed app could not be rotated to use the map in landscape (WCAG 1.3.4). Removed.
11. Landscape phones: editor chrome took most of the 375px; tightened header/steps spacing and map height.

## Found, not fixed (report)

- Landscape editor is still cramped (nav + tabs + steps use about 250px of 375); a two-pane layout from ~640px landscape would be the real fix.
- Profile heading ("My Profile" / name) sits flush against the card edge at phone widths.
- The plan-tab hint for drop-a-pin still reads "Click the map ... Press Esc" (the map banner says "Click or tap").
- Navbar uses `role="tablist"` / `role="tab"` on ordinary links.
- Keycloak login/registration screens are owned by another agent and were not tested here.

## Real-device checklist (cannot be verified in emulation)

- iOS Safari: focus-zoom really absent on every field; `100dvh` with the collapsing toolbar; keyboard covering fields (`visualViewport` resize vs overlay), snackbar position with the keyboard open.
- iOS standalone PWA: status bar overlap, home indicator, no `viewport-fit=cover`, orientation after the manifest change, install prompt ("Add to Home Screen" icon: `maskable` reuses the 512 "any" icon, safe zone unchecked).
- Real one-finger swipe over a map scrolling the page; two-finger pan; pinch on a trackpad-less device.
- Long-press (context menu / link preview) on markers and city cards; tap highlight colour; 300ms tap delay.
- Passkey creation prompt (WebAuthn) and SMS/e-mail OTP autofill from the keyboard suggestion bar.
- WebKit is **not runnable in the dev sandbox** (the engine does not start there): everything above for WebKit, including `mobile-compat` and `idp-theme-mobile` behind `WEBKIT_COMPAT=1`, is validated only by the first CI run of `e2e-webkit`. Firefox (`firefox-mobile`) has not been run either.
- Real WebKit run of this suite: `MOBILE_ENGINE=webkit` (CDP-based gesture tests are `test.fixme` outside Chromium). Layout and touch specs run on WebKit in CI (`mobile-webkit`); `mobile-platform` stays Chromium-only.
