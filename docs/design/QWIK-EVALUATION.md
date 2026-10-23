# Qwik evaluation (ROADMAP E3)

Status: analysis only, for the owner's go/no-go. No code, dependency or build change follows from this document, and no migration is authorised by it. Date: 2026-10-23. Base: `origin/main` at `a7591b2`.

Every statement carries a tag:

* MEASURED: produced by a command run in this worktree (the command is given).
* SOURCED: taken from a linked page (link, accessed 2026-10-23).
* ASSUMED: my estimate or inference; not checked.
* not verified: I tried and could not confirm it.

## 1. Summary

* Qwik's resumability removes hydration cost. It does not remove the session check: the check is a network round trip to Keycloak, and Qwik cannot restore a token that a document load threw away. Only a single long-lived document (option B, or Qwik City in SPA mode) or same-site hosting (A2, already in progress) changes how often the check runs. (ASSUMED, reasoning in section 5.)
* The main bundle is small already: the heaviest city page ships 56 KB gzip of eager JS/CSS. Resumability has little to gain there. (MEASURED, section 2.1.)
* Qwik v2 is a release candidate (`2.0.0-rc.3`, 2026-10-13), requires Vite 8 (this repo is on Vite 5), and the stable v1 line requires Vite below 8. (MEASURED, `npm view`, section 4.)
* Recommendation: no-go on a Qwik migration now. Keep A2 and decide on B with real-device data. Optionally run the one-day spike of section 7. Conditions to change it are in section 6.

## 2. This repo, measured

### 2.1 Pages and what ships per page

* 14 root HTML entries (index, tokyo, nagoya, takayama, kyoto, osaka, naoshima, hakone, tokyo2, dashboard, trip, profile, recover, trip-edit). MEASURED: `ls frontend/*.html | wc -l` gives 14; `frontend/vite.config.ts` lists the same 14 inputs. CLAUDE.md names 9 city pages; the other 5 are the authenticated/app pages.
* Build: Vite 5.4.21, 142 modules, built in 2.2 s (2.9 s wall). MEASURED: `cd frontend && CSP_ALLOW_MISSING_ORIGINS=true npx vite build` (demo-only build; the CSP uses localhost defaults, which does not change bundle sizes). `dist/` total 1,051,577 bytes (`du -sb dist`), of which `dist/assets` is 655,842 bytes.
* JS and CSS referenced by each HTML (script, modulepreload and stylesheet links), raw and gzip -9. MEASURED: script `scratchpad/sz.sh` over `dist/*.html` (greps `assets/*.js|css` links, sums `stat` and `gzip -9c`).

| Page | Raw | Gzip |
|---|---|---|
| City pages (tokyo shown; the 8 others have the same imports) | 193,925 | 56,191 |
| index | 195,818 | 57,142 |
| dashboard | 232,015 | 68,637 |
| trip | 452,223 | 141,320 |
| trip-edit | 438,787 | 132,679 |

* `trip` and `trip-edit` include the Leaflet chunk through modulepreload. City pages and the landing load Leaflet lazily: `main.ts` does `import('@/modules/map')` and `observeOverviewMap` (so the 149.6 KB raw / 43.4 KB gzip Leaflet chunk is not in the city-page figure above). MEASURED: `vite build` output; `frontend/src/main.ts`.
* Largest chunks (raw / gzip KB): leaflet 149.6 / 43.4, trip-edit 96.9 / 31.8, tripAdapter 93.5 / 29.8, SearchBar 46.2 / 13.3, declutter 31.8 / 12.4, trip 30.5 / 11.1, dashboard 18.3 / 6.2. The `tripAdapter` chunk contains `keycloak-js` (it matches `check-sso`) and is shared by every page, including the city pages. CSS: tripAdapter 40.9 KB (8.1 gzip), trip-edit 19.8, baseMap 15.6, tripView 11.9. MEASURED: `vite build` output; `grep -c check-sso dist/assets/tripAdapter-*.js` returns 1.
* Source size: `main.css` 2,899 lines, `trip-edit.css` 709, `trip-view.css` 868. 14 `border-radius` occurrences in `main.css` (the rule is zero radius, so they should be `0` or token values; not audited here). MEASURED: `wc -l frontend/src/styles/*.css`, `grep -c border-radius`.

### 2.2 What runs on every page

* `src/main.ts` (all pages): imports `main.css`, registers the `Navbar` and `SearchBar` Web Components, `initTheme()`, `initCountdown()` (no-op off the index), `centerNavOnActive`, service worker registration (production only), theme-changed listener, then `initializeMap()`. On a city page it calls `initWidgets(city)` (Open-Meteo weather, Google RSS news through allorigins/corsproxy) and lazy-loads Leaflet via `loadMapWithRetry`. MEASURED: read of `frontend/src/main.ts` (127 lines).
* The session check is started by the `Navbar` Web Component: `connectedCallback` calls `initKeycloak()` on every page that has the nav. MEASURED: `frontend/src/components/Navbar.ts` lines 39 to 47. App pages (dashboard, profile, trip, trip-edit, recover) also import `@/auth/keycloak` directly.

### 2.3 How the session check works today

* `keycloak-js` 26 with `onLoad: 'check-sso'`, `silentCheckSsoRedirectUri` = `silent-check-sso.html`, `silentCheckSsoFallback: false`, `pkceMethod: 'S256'`, `responseMode: 'fragment'`, `checkLoginIframe: false`. MEASURED: `frontend/src/auth/keycloak.ts` `initOptions()` (lines 585 to 602).
* `silent-check-sso.html` is a 1-line page that `postMessage`s its URL to the parent. MEASURED: `frontend/public/silent-check-sso.html`.
* Tokens live only in the `keycloak-js` instance memory; `localStorage` holds only a "recent session" timestamp hint, `sessionStorage` holds one-shot markers (return-to, recovery attempt). MEASURED: `keycloak.ts` header comments and lines 125 to 140, 748 to 757. The audit forbids tokens in web storage (SOURCED in repo: `docs/design/SESSION-ARCHITECTURE-DECISION.md` section 1).
* Bounds: `AUTH_INIT_TIMEOUT_MS = 4000`; the "checking session" notice appears only after `AUTH_PENDING_DELAY_MS = 700`. MEASURED: `keycloak.ts` line 52, `authStatusUI.ts` line 220.
* For browsers that block the third-party iframe (Safari ITP, Brave, Firefox strict), one top-level `prompt=none` recovery is attempted per tab session when the hint exists. MEASURED: `keycloak.ts` lines 366 to 435.
* Why every navigation shows the notice: each page is a new document (multi-page site), so the JS heap, and the token in it, is gone; `Navbar` runs a new `initKeycloak()`, which creates a hidden Keycloak iframe plus a token POST (or, where blocked, top-level redirects). That is a network round trip to Keycloak per document. Same explanation as `SESSION-ARCHITECTURE-DECISION.md` section 2A (SOURCED in repo) and the keycloak-js behaviour documented in the [Keycloak JavaScript adapter docs](https://www.keycloak.org/securing-apps/javascript-adapter) (accessed 2026-10-23, summary only; the per-browser behaviour is not verified by me).
* The frontend is moving to the owner's server on the same origin as Keycloak (HOST-FE-01), which is aimed at the root cause for blocking browsers. SOURCED in repo: `docs/design/FRONTEND-SAME-ORIGIN.md`. Its real-device result is not yet known (ASSUMED pending; the doc says only a real deploy plus a phone proves it).

### 2.4 Coupling, PWA, CSP, build

* Leaflet: `leaflet@^1.9.4`, a manual chunk in `vite.config.ts`; map code in `src/modules/{map,baseMap,overviewMap,declutter,mapGestures}.ts`, loaded lazily. MEASURED: `vite.config.ts`, `ls src/modules`.
* Keycloak coupling: `src/auth/` is 12 files and 965 lines in `keycloak.ts` alone (markers, recovery, cross-tab). It is framework-free TypeScript. MEASURED: `wc -l frontend/src/auth/keycloak.ts`, `ls frontend/src/auth`.
* Web Components: 2 (`Navbar`, `SearchBar`). MEASURED: `grep -c customElements.define frontend/src/components/*.ts`.
* Service worker `public/sw.js` (148 lines): cache name stamped per build by `swVersionPlugin`; precaches the 9 demo HTML pages, manifest and icons, plus the hashed build assets (`__BUILD_ASSETS__`); network-only for allorigins, corsproxy, open-meteo, OSM tiles, and same-origin `/api` and `/auth`. MEASURED: `sed` of `frontend/public/sw.js`; `frontend/build/swVersionPlugin.ts` (46 lines).
* CSP: a per-page `<meta>` injected by `build/cspPlugin.ts` (276 lines): `script-src 'self'` plus sha256 hashes for the pages' inline scripts (no `unsafe-inline` for scripts); `style-src 'self' 'unsafe-inline'`; `frame-src 'self'` plus the Keycloak origin; `img-src` includes tile hosts from `src/data/tiles.ts`. The build fails without `VITE_API_URL` and `VITE_KEYCLOAK_URL` unless `CSP_ALLOW_MISSING_ORIGINS=true`. MEASURED: `grep -n "script-src\|style-src\|frame-src" frontend/build/cspPlugin.ts`.
* Build plugins: `cspPlugin`, `signupGatePlugin` (29 lines), `swVersionPlugin`; `tileGuard.ts` (214 lines) backs the tile tests. Base path: `resolveBase(process.env)` in `build/basePath.ts`, default `/PruebaMapJapan/`, `VITE_BASE=/` for self-host, validated and baked into every asset URL and the SW scope. MEASURED: `frontend/vite.config.ts`, `frontend/build/basePath.ts`.

### 2.5 Tests that would need redoing

* Vitest: 122 files, 2,782 tests, all passing, 44 s. MEASURED: `cd frontend && npx vitest run`. Many are DOM tests of vanilla modules (`auth-*`, `dashboard-*`, `trip-*`, `sw-*`, `csp-plugin`, `ui` rule guards); jsdom-level tests import the page modules directly.
* Playwright: 100 spec files under `tests/e2e`, about 1,015 `test(`/`it(` lines; 79 files call `page.goto` (they navigate by URL). MEASURED: `ls tests/e2e/*.spec.ts | wc -l`; `grep -rhoE "^\s*(test|it)\(" tests/e2e/*.spec.ts | wc -l`; `grep -lE "page.goto" tests/e2e/*.spec.ts | wc -l`. Roughly half the specs target the Keycloak theme and IdP (`idp-*`), which a frontend framework change does not touch (ASSUMED from file names; not counted).
* Rule guards named in CLAUDE.md (`ui-square-corners`, `ui-no-emoji`) are static scans of source and CSS and would carry over if the CSS and sources stay in the same form (ASSUMED).

## 3. Qwik, researched

All links accessed 2026-10-23.

* Resumability vs hydration. Qwik "pauses execution on the server, and resumes execution on the client"; listeners, component boundaries, subscriptions and state are serialised into the HTML, and a global listener (Qwikloader) downloads only the chunk for the event that fires. SOURCED: [Resumable vs. Hydration](https://qwik.dev/docs/concepts/resumable/). Tradeoff: the HTML carries extra information and gets larger. SOURCED: [Qwik 2.0 coming soon](https://qwik.dev/blog/qwik-2-coming-soon) (2024-02-09). Qwikloader size: not verified (page gives none).
* Qwik City / Router. Directory-based routing, "supports both MPA and SPA routing models", SSR or static site generation for "static web servers and CDNs". SOURCED: [Qwik Router](https://next.qwik.dev/docs/qwikrouter). How MPA and SPA differ, how to select, and `Link` semantics: the page does not say; a forum comment says plain anchors do a full page load and only `<Link>` navigates client-side (SOURCED but community, weak: [dev.to comment](https://dev.to/trusktr/comment/1o5ba)). `useNavigate()` navigates "without a page reload" ([API docs](https://www.qwik.dev/docs/api/)). Verdict: not verified in detail.
* Static output. `qwik add static` creates an adapter config whose `origin` must be set. SOURCED: [Static deployment](https://qwik.dev/docs/deployments/static/). Base path and output directory: not verified (the page is silent). Whether the static export works under `/PruebaMapJapan/` is therefore not verified; the spike must test it.
* Auth with an OIDC client and in-memory tokens. No Qwik-specific guidance for `keycloak-js` found. not verified. The Keycloak adapter is a browser library that needs a public client and a browser (SOURCED: [Keycloak JS adapter](https://www.keycloak.org/securing-apps/javascript-adapter)). Inference (ASSUMED): the instance must be created client-side only (not serialised) and shared through a module-level singleton or `noSerialize` in context; Qwik state is serialised into HTML, so a token must never be put into a signal or store. `useVisibleTask$` is documented as client-only but "a last resort, because it eagerly executes code on the client", with `{ strategy: 'document-ready' }` to run at load. SOURCED: [Tasks and lifecycle](https://qwik.dev/docs/core/tasks/). A session check that must run on every load would sit exactly in that last-resort category.
* Third-party libraries (Leaflet). The official Leaflet example creates the map inside `useVisibleTask$` and stores the instance with `noSerialize(map)` in a signal. SOURCED: [LeafletJS Map](https://qwik.dev/docs/integrations/leaflet-map/). The repo's lazy `import('@/modules/map')` pattern would map to this; whether the existing map modules (declutter, gestures, 400 km scope) work unchanged is ASSUMED yes since they are DOM-only TypeScript.
* Service worker and PWA. Qwik's default prefetching uses a service worker that fills the browser cache from `qprefetch` events (SOURCED: [Prefetching modules](https://qwik.dev/docs/advanced/modules-prefetching)). A community plugin `@qwikdev/pwa` wraps Workbox ([README](https://github.com/QwikDev/pwa/blob/main/README.md), community, not official). Compatibility with this repo's custom `sw.js` (hash-stamped precache, bypass rules, tests `sw-*`): not verified; ASSUMED to need a rewrite of precache lists because Qwik emits many small hashed chunks.
* CSP. Qwik inlines the Qwikloader and a state script and a prefetch `<script type="module">` ([server API](https://qwik.dev/api/qwik-server)). Whether `renderToStream` can stamp a nonce or whether sha256 hashes can cover these scripts, as the current plugin does: not verified. This is the highest-risk item for the "no `unsafe-inline` for scripts" rule and a spike criterion.
* Bundle behaviour for a small multi-page app. No official number found. not verified. My expectation (ASSUMED): Qwik ships almost no JS up front but many small chunks, plus larger HTML; for this repo the eager payload is already 56 KB gzip per city page, so gains are bounded.
* Maturity and cadence. `@qwik.dev/core` `latest` dist-tag is `2.0.0-rc.3` (2026-10-13); beta.47 on 2026-09-30, rc.0 on 2026-10-01, rc.2 on 2026-10-06, so a release about every one to two weeks recently. The v1 line `@builder.io/qwik` is `1.20.2` (2026-10-06), `1.20.0` on 2026-05-22. MEASURED: `npm view @qwik.dev/core dist-tags time --json`, `npm view @builder.io/qwik time --json`. The repository README says v2 is "currently in beta", MIT licence, 22.1k stars. SOURCED: [github.com/QwikDev/qwik](https://github.com/QwikDev/qwik). Stable v2 date: not verified.
* Node and Vite. `@qwik.dev/core@2.0.0-rc.3`: Node `^20.3.0 || >=21.0.0` (Node 22 fine), peer `vite >=8 <9`, `vitest >=2 <5`. `@qwik.dev/router@2.0.0-rc.3`: peer `vite >=8 <9`. `@builder.io/qwik@1.20.2`: Node `>=16.8.0 <18.0.0 || >=18.11`, peer `vite >=5 <8`. MEASURED: `npm view <pkg> engines peerDependencies --json`. This repo is on `vite ^5.4.11` (MEASURED: `frontend/package.json`), so v1 fits without a Vite bump and v2 needs Vite 8 (two majors). Running the other 14 pages and the plugins (`cspPlugin`, etc.) on Vite 8 is untested (not verified).
* TypeScript strictness. Qwik is TSX/TypeScript based; the starter ships a strict tsconfig. not verified against this repo's `strict`, `noUnusedLocals`, `noUnusedParameters`. The Qwik optimizer needs JSX (`.tsx`), while this repo has zero JSX (ASSUMED: all `.ts` with template strings; MEASURED: `ls src` shows no `.tsx`).
* Testing. Official docs describe Vitest with `createDOM` for components; a third-party `vitest-browser-qwik` exists; no official Playwright guidance found. SOURCED: [Vitest integration](https://qwik.dev/docs/integrations/vitest/), [socket.dev package page](https://socket.dev/npm/package/vitest-browser-qwik) (community). Playwright specs would still work against a built site (ASSUMED).
* Deployment as static files behind Caddy. Qwik City supports static generation for "static web servers and CDNs" ([Qwik Router](https://next.qwik.dev/docs/qwikrouter)); Caddy would serve the output like today. A static build has no per-request server work, so dynamic routes (`trip.html?tripId=3` style deep links) would need client-side data fetching (ASSUMED).

## 4. Fit with the project rules

* Vite multi-page: Qwik City owns the route tree (directory routing) and the build (client plus SSR/SSG passes). It does not extend the current 14-entry `rollupOptions.input`; the existing plugins (`cspPlugin`, `swVersionPlugin`, `signupGatePlugin`, `basePath`) operate on HTML entries and would need re-implementation against Qwik's generated HTML (ASSUMED).
* Strict TypeScript, square corners, no emoji: independent of the framework if `main.css` is kept as a global stylesheet and the guards keep scanning sources (ASSUMED). The guards scan file types; a TSX tree needs the scanner globs checked (not verified).
* Pixel-identical look: feasible only by porting the markup of 14 pages and the 2 Web Components. The Web Components can stay as custom elements inside Qwik (ASSUMED) but they call `initKeycloak()` themselves, which is the thing that would be moved.

## 5. Three options against the owner's pain

The pain: "checking session" on each navigation. Cost model (ASSUMED from the code and the decision doc): per document load, one hidden iframe request plus one token POST, roughly one round trip to Keycloak; in blocking browsers also top-level redirects.

| | B: mountable views, one document | Boosted navigation | Qwik |
|---|---|---|---|
| What it is | Authenticated pages (dashboard, profile, trip, trip-edit) become views of one document with a History API router; one `keycloak-js` instance for the visit. Described in `SESSION-ARCHITECTURE-DECISION.md` section 2B. | Intercept same-origin link clicks, fetch the next HTML and swap the body, keeping the document (and the token in memory) alive. Described from the decision doc only; the local branch `worktree-agent-a3b590b30d61118f1` was not reachable. The decision doc has no section on it, so its design is not verified. | Rebuild all pages in Qwik City (SPA navigation via `Link` or MPA). |
| Effort in units | Doc estimate 2 to 4 weeks (SOURCED in repo). Touches 4 page entries (`dashboard.ts`, `profile.ts`, `tripDetail.ts`, `trip-edit.ts`) plus `trip-edit/*`, Navbar, 3 CSS files, `sw.js` keys, and Keycloak redirect registration in `terraform/keycloak`. Playwright: most of the 79 `page.goto` specs touched. | ASSUMED: small to medium (days); one new module plus per-page init/teardown contracts (the same lifecycle problem as B: scripts, `body.ready`, the editor's unsaved-work guard). Playwright impact smaller than B. | ASSUMED: largest. 14 HTML entries to routes (14 components or more), all of `src/pages` (11 files) and 2 Web Components rewritten or wrapped, Vite 5 to 8 for v2 (or stay on v1), rewrite of `cspPlugin`, `swVersionPlugin`, `basePath` integration, SW; 122 Vitest files (2,782 tests) with a DOM-level coupling to the vanilla modules at risk; many of the 100 Playwright specs touched. Estimate 6 to 10 weeks plus a freeze; no source for this number. |
| Fixes | Check once per app load instead of once per navigation inside the app. | Same for navigations that go through the booster, without a router. | Fewer JS bytes executed per load; the check per document stays unless it also becomes one SPA document. |
| Does not fix | Landing, demo cities and app remain separate documents, so Home and "Go to dashboard" still pay the check. Reload and new tab always pay it. | Same limits as B; the landing and cities are static pages so you can boost them too, which B cannot. Back/forward and script re-execution bugs are the risk. | The check (a Keycloak round trip) and the blocking-browser redirects; the cost moves only if the app becomes one document. Adds a pre-release dependency. |
| Risk | Medium-high: editor unsaved-work guard, passkey campaign, email gate rely on page lifecycle (SOURCED in repo). | Medium: any page script that assumes a fresh document breaks. Not verified without the branch. | High: pre-release v2 on Vite 8, CSP nonce/hash unknown, custom SW, a full rewrite of a working, test-guarded site. |
| Rules | Fits all (no new framework). | Fits all. | Needs a spike to prove CSP and the rule guards. |

Observation (ASSUMED): Qwik's actual benefit (resumability) is orthogonal to the pain. What would help the pain in Qwik is the same thing that helps in B: a single document with client routing. So Qwik cannot be justified by the pain alone.

## 6. Recommendation

1. No-go on migrating to Qwik for the "checking session" problem. The numbers do not support it: the eager payload is 56 to 69 KB gzip on the city pages, the landing and the dashboard, and the pain is a Keycloak round trip per document, which hydration-free rendering does not shorten.
2. Keep HOST-FE-01 (A2). It targets the cause for blocking browsers. Measure on real devices before anything else, as the decision doc already says.
3. If a measurement still shows the per-navigation check is a problem, take B or boosted navigation next (cheaper, framework-free, rule-compatible), B first for the authenticated area.
4. Optional, bounded: run the one-day spike in section 7 if the owner is interested in Qwik for its own sake (long-term direction, instant interaction on slow phones). It does not touch production code.
5. Change this recommendation if any of: (a) the spike shows a Qwik page with login and map reaches time to interactive at least 30 percent better than the current page on a throttled phone profile and passes the CSP criterion; (b) `@qwik.dev/core` reaches a stable 2.0 release and the project is on Vite 8 anyway; (c) the authenticated area grows past about 8 pages so per-page entry points dominate feature cost (the trigger already in the decision doc); (d) the owner wants server-rendered pages or a different hosting model where Qwik City SSR pays off; (e) a measured bundle problem appears (for example `trip-edit` above 150 KB gzip).

## 7. Spike plan (one day, not to be merged)

Build in a scratch branch outside `frontend/` (for example a throwaway folder), on Qwik v1 (`@builder.io/qwik`, Vite 5 compatible) first; repeat the build on v2 rc only if time remains.

1. Hours 0 to 2: scaffold, set base to `/PruebaMapJapan/`, static adapter, build. Check that assets and routes resolve under the base path (not verified in section 3).
2. Hours 2 to 4: one page with the same Navbar markup/CSS import and `main.css`, a `keycloak-js` singleton created client-side only, with the same init options as `initOptions()` (check-sso, silent redirect page, PKCE, fragment), pointed at the dev realm.
3. Hours 4 to 6: one Leaflet map (the `tokyo` data) created in `useVisibleTask$` with `noSerialize`, tiles from `src/data/tiles.ts`, dark mode filter unchanged.
4. Hours 6 to 8: CSP: serve the output with the same policy as `cspPlugin` (script-src with hashes or nonce, no `unsafe-inline` for scripts) and record violations in the console.
5. Measure on the spike page and on the current `tokyo.html` build (same machine, same throttling): Lighthouse mobile preset, 5 runs each, median. Metrics: time to interactive and total blocking time; JS transferred (gzip) at load; time from navigation start to `initKeycloak()` settled (add `performance.mark` on both pages); number of Keycloak requests per navigation (devtools network).
6. Navigation test: three navigations between two spike routes (SPA) and two full loads; compare session-check count and time.

Success criteria (all required for a "go" to a second phase):

* CSP passes with zero violations and no `unsafe-inline` in `script-src`.
* Static export works under `/PruebaMapJapan/` and under `/` with no code change beyond an env var.
* Eager JS at load is at most 60 percent of the current city page (56 KB gzip), that is 34 KB or less, including the Keycloak code that must run.
* Median time to interactive is at least 30 percent better than the current `tokyo.html` on the same throttled profile.
* In SPA mode, in-app navigation triggers 0 Keycloak requests after the first; a full reload still triggers 1 (confirming where the cost lives).
* `ui-no-emoji` and `ui-square-corners` style scans can be run over the spike sources without exceptions.

If any of the first three fails, stop: that is a no-go on evidence, independent of the other criteria.

## 8. What I could not verify

* Qwik City base-path handling for static export, and how MPA versus SPA mode is selected.
* A Qwik-specific pattern for `keycloak-js` with in-memory tokens (only inferred).
* Qwik CSP nonce or hash support for its inline scripts.
* Qwik bundle sizes for a small multi-page app; Qwikloader size; stable v2 date.
* Compatibility of this repo's build plugins and `sw.js` with Qwik, and of the current plugins with Vite 8.
* The boosted-navigation design (the branch `worktree-agent-a3b590b30d61118f1` was not reachable) and effort figures for it; every effort estimate for Qwik is ASSUMED.
* Real browser behaviour of the session check (Safari, Brave, Firefox strict) before and after A2; I measured bundles and counted code, not network timing.
