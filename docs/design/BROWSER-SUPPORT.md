# Browser support

Which browsers this site supports, why, and how the build and the tests keep that true. Written
2026-11-12 at the end of the mobile enhancement phase (plan: `docs/design/mobile-enhancement/PLAN.md`,
evidence: `docs/design/mobile-enhancement/research/03-cross-browser.md`).

## The floor

| Engine | Minimum | Why |
|---|---|---|
| Safari / iOS | 16 | installed base; it accepts top-level await, which the dynamic-import chunks use |
| Chrome / Chrome Android / Edge | 100 | |
| Firefox / Firefox Android | 115 | the ESR line |
| Samsung Internet | 20 | Chromium 106, above the Chrome floor |

Declared in two places that must agree: the `browserslist` field of `frontend/package.json` and
`frontend/build/buildTarget.ts` (`es2022, safari16, chrome100, firefox115, edge100`, used for both
`build.target` and `build.cssTarget` in `vite.config.ts`). esbuild has no Samsung target; Chrome 100
already covers it.

The floor is enforced, not just declared: `frontend/tests/build-target.test.ts` builds the app and
replays every emitted chunk through `esbuild --target=safari16`
(`frontend/scripts/check-browser-floor.mjs`). Anything newer than the floor that slips into the output
fails CI. Do not use JS APIs newer than the floor without a guard (`toSorted`, `findLast`,
`Object.groupBy`, `Array.fromAsync`, `Set` methods, `Intl.DurationFormat`). One is already guarded:
`Promise.withResolvers` (used by `keycloak-js`, Safari 17.4 / Chrome 119 / Firefox 121) has a small
polyfill loaded before the library (`frontend/src/auth/promiseWithResolvers.ts`).

## Progressive enhancement

The core (content, navigation, the map, redirect login) works at the floor. Everything newer is an
optional layer behind `@supports`, `CSS.supports` or a feature test.

| Capability | Where it exists | Where it does not |
|---|---|---|
| `100dvh` / `svh` | modern engines | `100vh` declared first |
| `color-scheme`, `theme-color` per scheme | all | controls follow the OS |
| `<dialog>` / `showModal` | `Sheet` (`src/modules/sheet.ts`) | falls back to the `.overlay` markup with `modalFocus.ts` |
| `visualViewport` keyboard inset | `--jp-kb` (`src/modules/viewportKeyboard.ts`) | `0px`, nothing moves |
| `@media (hover: hover)` | every visual `:hover` rule | sticky hover on touch is avoided |
| View Transitions (cross-document) | Chromium, Safari 18+ | no transition |
| Speculation Rules (prefetch only) | Chromium | nothing; never `/api`, `/auth` or pages with side effects |
| `navigator.share` | share sheet | copy link (clipboard, then `execCommand`) in `src/modules/share.ts` |
| Passkeys | supported browsers | password; in-app browsers show a notice and the passkey invitation is hidden |
| `navigator.storage.persist()` | requested after a user gesture | treated as best effort; the server is the source of truth |

APIs that do not exist on iOS are never relied on: `vibrate`, Wake Lock, badging, `beforeinstallprompt`.

## In-app browsers and WebViews

Instagram, Facebook, TikTok and Android `wv` are detected from the user agent (tokens validated against
community detectors; none is documented by its vendor). Line, WhatsApp, Gmail, Twitter, LinkedIn,
Snapchat, Messenger and the iOS WKWebView heuristic are assumptions and marked as such in
`src/modules/inAppBrowser.ts`. A non-blocking notice offers to open the page in the real browser. It
never blocks login. Apps that open links in `SFSafariViewController` or Custom Tabs send the browser's
own user agent and cannot be detected.

## Silent SSO and storage

`silent-check-sso.html` needs the identity provider on the same registrable domain as the app (the
self-hosted setup). On GitHub Pages (cross-origin) Safari and WebViews block it: the page then shows
"Sign in" and detects the session when the user presses it. Anonymous demo pages skip the silent check
altogether when there is no session hint (see `SESSION-ARCHITECTURE-DECISION.md`, section 8).

## What is tested where

| Check | Engine | Where |
|---|---|---|
| Layout, touch, platform, dialogs, search, a11y | Chromium with iPhone 13 and Pixel 7 descriptors | `mobile`, `mobile-android` projects |
| Missing APIs (`share`, `vibrate`, `OTPCredential`...) | Chromium with the APIs removed | `mobile-compat.spec.ts` |
| Gecko | Firefox with a mobile user agent | `firefox-mobile` project (not run in this sandbox) |
| WebKit | real WebKit | CI job `e2e-webkit` (`mobile-layout`, `mobile-touch`); `WEBKIT_COMPAT=1` adds `mobile-compat` and `idp-theme-mobile` after its first run |
| CLS and bfcache | Chromium, slow 4G, 4x CPU | `perf` project, weekly / `workflow_dispatch` |

The `mobile` project is Chromium wearing an iPhone user agent: it proves the layout, not Safari
behaviour. These stay real-device only: the keyboard (`visualViewport`), `dvh` with the URL bar,
standalone mode, ITP and storage eviction, passkeys and the in-app browsers.

## Review

Raise the floor when the oldest supported iOS major falls under about 5 % of real traffic (measure with
the app's own client-error reports), not on a calendar. When you raise it, change `browserslist`,
`buildTarget.ts` and this file together.
