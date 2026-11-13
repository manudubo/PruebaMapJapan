# Session architecture decision

**Status: partly decided by the owner (2026-10-21): move the frontend to the owner's server so it shares one origin with the API and Keycloak (option A2 below, "HOST-FE-01", phase 1). Phase 1 is merged (PR #81, `a0e9cf4`, `FRONTEND_MODE=selfhost`) and the owner activated it on 2026-10-23, so the "GitHub Pages" wording in section 1 describes the `pages` mode, now the fallback. Note that it is same-origin hosting on the Funnel host, not the domain-based A2 written below. The BFF (C) and SPA (B) options remain proposed, to be revisited with real-device data.** Nothing else in this document is implemented, and no
migration is authorised by it. It is the decision record that
`docs/audits/mobile-session-passkey-2026-10-19.md` asked for ("register an architecture decision when
one option is chosen; this report does not authorise or implement the migration"). Date: 2026-10-21.

## 1. Context

* The frontend is a **multi-page** Vite build (`index`, city pages, `dashboard`, `profile`, `trip`,
  `trip-edit`, `recover`), about 5 000 lines of page code, delivered as **static files from GitHub
  Pages** (`https://manudubo.github.io/PruebaMapJapan/`).
* The API (Hono) and Keycloak run on the owner's server, published through Tailscale Funnel
  (single-host mode: `/api/*` and `/auth/*` on one host) or a Cloudflare Tunnel / Caddy with a domain
  (subdomains mode). That host is a **different origin, and today a different site**, from
  `manudubo.github.io` (`docs/SELF-HOSTING.md`).
* Auth is `keycloak-js` 26 (Authorization Code + PKCE, `check-sso`). Tokens are held **only in each
  document's memory**; the audit forbids `localStorage`/`sessionStorage` tokens. Rules, state matrix
  and cost: `docs/design/SESSION-MANAGEMENT.md` (sections 2, 4 and 8).
* Consequence: every document load needs a session check (hidden iframe, or a top-level `prompt=none`
  round trip where third-party cookies are blocked: Safari/ITP, Brave, Firefox strict, private
  windows). That is the "Checking your session" cost, and the reason a recovery path (G7) exists.
* Defects found by the audit (return to a registered page, recovery marker, Home losing `?home`) are
  fixed inside the current architecture; this decision is about whether to change the architecture,
  not about those defects.

## 2. Options

### A. Keep multi-page + keycloak-js with the current mitigations

What it is today, plus the changes of this branch: exact registered callbacks with in-place return-to
(`history.replaceState`), one recovery attempt per document with the attempt marker, notice shown
only after `AUTH_PENDING_DELAY_MS` (700 ms), session hint used only as a rendering hint (placeholders,
never data), one check per document, bfcache-friendly cross-tab channel.

| Aspect | Assessment |
|---|---|
| Effort | None beyond maintenance. Done. |
| Security | Best token hygiene available to a static site: tokens in memory, short access token, rotating refresh token, no cookie the API trusts. Residual: the `localStorage` hint is only a timestamp; XSS can still call the token endpoint while the page lives (true of any SPA). |
| Offline / PWA | Unchanged (network-first HTML, cached shell). Offline, the check fails fast (`unavailable`/`offline`) and public pages still work. |
| Hosting | Unchanged: GitHub Pages stays. |
| "Checking session" cost | Per **document**, i.e. per navigation: one authorize request (iframe) plus one token POST on a healthy browser, roughly one round trip to Keycloak; in a blocking browser two extra top-level navigations plus the token POST. Hidden when under 700 ms; visible only on a slow connection or a slow Keycloak. |
| Weak points | Per-navigation cost never goes away; `trip-edit` deep links outside the registered set depend on the in-place return-to; browsers that block the iframe pay a redirect on every page; correctness depends on a set of one-shot markers (hint, attempt, return-to, logout) that must stay consistent. |

### B. Single-page app for the authenticated area (one keycloak instance, client-side routing)

`dashboard`, `profile`, `trip`, `trip-edit` (and `recover`, which has no session) become views of one
document with a router on the History API; the landing and the demo city pages stay static. One
`keycloak-js` instance lives for the whole visit.

| Aspect | Assessment |
|---|---|
| Effort | Large: about 2 to 4 weeks. Page entry points (`dashboard.ts`, `profile.ts`, `tripDetail.ts`, `trip-edit.ts`) each own `document`-level setup, CSS and `body.ready`; they must become mountable views with teardown. Navbar and SearchBar are web components and mostly reusable. GitHub Pages has no rewrite rules, so deep links (`trip.html?tripId=3`) need either hash routing or a `404.html` fallback that boots the app. Most Playwright specs address pages by URL and would be rewritten; the callback registration (`terraform/keycloak/main.tf` redirect pages) would shrink to one page. |
| Security | Same as A (tokens in memory, no new cookie). Slightly better: the "which document owns the session" class of bug disappears inside the app. |
| Offline / PWA | Equal or better: one cached app shell serves all authenticated routes offline. The service worker's per-page cache keys change. |
| Hosting | GitHub Pages stays. |
| "Checking session" cost | Once per **load of the app** (first load, reload, new tab, link from the static landing or a city page into the app), not per navigation inside it. Blocking browsers pay the `prompt=none` round trip once per load instead of once per page. A full reload or new tab still pays it: nothing can restore a token the heap lost. |
| Weak points | Large rewrite touching files other work is changing; a regression risk for the passkey campaign, email verification gate and the editor's unsaved-work guard (all rely on page lifecycle); the landing, the demo and the app are still separate documents, so Home and "Go to dashboard" remain full loads (check each time). |

### C. Backend for frontend with an HttpOnly session cookie on the same origin

The server runs the OIDC code flow (`openid-client` or similar), keeps the tokens, and gives the
browser a `Secure`, `HttpOnly`, `SameSite` cookie; the SPA or the pages call `/api` with the cookie.
Login/logout are top-level redirects to Keycloak as today.

| Aspect | Assessment |
|---|---|
| Effort | Largest: about 4 to 8 weeks including the hosting move. New server surface: login/callback/logout/refresh endpoints, session store (Postgres or Redis), CSRF protection, cookie rotation and expiry aligned with the SSO session, back-channel or polling logout, every frontend call moved from `Authorization: Bearer` to cookies, backend tests, Keycloak client changed from public to confidential (secret handling), terraform and `smoke.sh` changes, new real-stack tests. |
| Security | Strongest against token theft by script: the browser never sees a token. Costs: CSRF becomes the app's problem; the BFF holds refresh tokens (a new high-value store); a bigger server attack surface to maintain for one operator. |
| Offline / PWA | The weakest fit. The session is server-side, so offline the app cannot prove or renew anything; the service worker must never cache authenticated responses (it already refuses requests with credentials, which cookies are not, so this rule has to be rewritten). Public pages and the shell still work offline. |
| Hosting | **Blocked by the current hosting.** A cookie is only first-party when the page and the BFF share an origin (or at least a site). GitHub Pages (`manudubo.github.io`) and the self-hosted API/Keycloak are different origins and different sites, so a cookie set by the API is a third-party cookie there: exactly the thing Safari/ITP, Brave and Chrome's private mode block (the audit says as much: adding a cookie to today's cross-site backend is not enough). A real same-origin BFF therefore means **moving the frontend off GitHub Pages**: serve the static build from the existing Caddy proxy (or a CDN in front of it) under the same host as `/api`, giving up Pages' free hosting, CDN and deploy-on-push (and putting the static site behind Tailscale Funnel's unpublished bandwidth limit in single-host mode). |
| "Checking session" cost | Smallest: the cookie travels with the document request, so there is no iframe and no top-level round trip; a page asks the BFF `GET /session` (one same-origin request, fast, 401 or user) and can even be rendered by the server. The notice would almost never be seen. |
| Weak points | Hosting migration, operational weight for a single maintainer, CSRF and session-store correctness, passkey and email flows must keep working through the BFF redirect, PWA story gets worse. |

### A2. Same-site hosting instead of a BFF (noted, not evaluated in the audit)

Put the static frontend and Keycloak under one registrable domain (subdomains mode already has
`api.<DOMAIN>` and `auth.<DOMAIN>`; the app could be `app.<DOMAIN>`). Keycloak's cookies are then
first-party to the app and the hidden iframe works in Safari/ITP, removing the cost in the browsers
that suffer it, without a BFF and without moving to cookies for the API. Needs a domain and a place to
serve the static files (Cloudflare Pages or the Caddy host), so it also leaves GitHub Pages, but at
far lower effort than C (days). **Not verified**: how each browser treats cookies on this setup
(Safari's partitioning is by site, so the domain has to be a real registrable domain, not a
`github.io` or `ts.net` host) needs a real-device test before relying on it.

## 3. Comparison at a glance

| | A: multi-page (now) | B: SPA for the app | C: BFF, same origin | A2: same-site hosting |
|---|---|---|---|---|
| Effort | none | 2 to 4 weeks | 4 to 8 weeks | days to 1 week, plus a domain |
| Tokens visible to page script | yes (memory) | yes (memory) | no | yes (memory) |
| New server attack surface | none | none | session store, CSRF, confidential client | none |
| Offline / PWA | unchanged | same or better | worse | unchanged |
| Needs to leave GitHub Pages | no | no | **yes** | yes (or a custom domain on Pages, if its host is same-site with Keycloak) |
| Session check frequency | every document | every app load | none (cookie) | every document, but the iframe works |
| Blocking browsers (ITP, private) | redirect round trip per document | per app load | none | none (to verify on device) |
| Risk to existing behaviour | lowest | medium-high (lifecycle, editor guard) | highest | low |

## 4. Recommendation

**Keep A now, and do not start B or C.** Rationale: the defects that made the cost painful are fixed
or mitigated (callback and return-to contract, recovery per document, Home marker, notice only when
slow, rendering hint only); the remaining cost is one fast request per navigation for most browsers
and a hidden redirect for the blocking ones, which is a nuisance and not a correctness or security
problem; B is a large rewrite that still pays the check on every reload or new tab and would collide
with the editor and trip pages other work is changing; C is the only option that removes the cost
entirely but it requires leaving GitHub Pages, worsens offline, and adds a security-critical server
component for a one-person project.

**Cheapest next step if the redirect in blocking browsers keeps hurting: evaluate A2** (same-site
hosting) with a real-device test, because it attacks the root cause of that cost (third-party cookie
blocking) at the lowest effort and leaves the token model untouched.

If a migration is ever chosen, prefer **B before C**, and only choose C together with an explicit
decision to move hosting.

## 5. Triggers to revisit

Revisit this decision (and ask the owner) when any of these happens:

1. **Measured cost:** real-device measurements (Safari iPhone, Brave, Firefox strict) show the check
   above about 1.5 s typical on blocking browsers, or the notice is seen on more than a small
   fraction of page loads for real users.
2. **Browser change:** a browser release stops the hidden iframe or `prompt=none` returning in the
   browsers that work today (Chrome's third-party cookie phase-out, new Safari ITP rules), or a
   second bug class appears in the recovery path that the markers cannot contain.
3. **Hosting change:** the frontend leaves GitHub Pages for any reason, or a domain is acquired that
   puts the app and Keycloak on one site. That removes C's biggest blocker and makes A2 free.
4. **Security requirement:** a requirement that tokens must not be readable by page script (for
   example sensitive data, a compliance request, or a real XSS finding that the CSP cannot close) makes C
   mandatory regardless of cost.
5. **Product change:** a need for server-rendered authenticated pages, or sessions that outlive the
   SSO session limits, or a native/mobile client sharing the same session.
6. **Maintenance cost:** the session code (`keycloak.ts` and its markers) grows past what one person
   can reason about, or a new session defect ships in production twice in a quarter.
7. **Page count:** the authenticated area grows enough that per-page entry points become the main
   cost of every feature (then B pays for itself).

## 6. What would have to be true to adopt each option

* **B:** owner accepts a 2 to 4 week rewrite and a freeze of the page files; a router choice that
  works on GitHub Pages (hash routes or the `404.html` fallback); the e2e suite migrated from page
  URLs to routes.
* **C:** owner accepts moving the frontend off GitHub Pages; a session store and secret handling on
  the server; a CSRF design; the service worker rules rewritten; a plan for the passkey and email
  flows.
* **A2:** a domain (or a custom domain on Pages that is same-site with Keycloak) and a real-device
  test on iOS Safari proving the iframe check works.

## 7. Not decided here

No code, hosting, Keycloak client or terraform change follows from this document. Approval, a different
choice, or a request for measurements on real devices is the owner's decision.

## 8. Change under review: auth out of the critical path on anonymous public pages

**REQUIERE REVISION DEL DUENO antes de desplegar.** Implemented on the branch of the mobile
modernization plan (package N, `docs/design/mobile-enhancement/PLAN.md`, research 05 P2); nothing here
changes the options above, the tokens, their storage, the cookies, step-up or any redirect.

### What changed

1. `keycloak-js` is no longer in the initial JS of any page. `frontend/src/auth/keycloak.ts` imports it
   dynamically the first time something needs it: the session check, Sign in, Sign up, re-authentication
   or Sign out. City pages ship about 7 KB gz less (53.2 -> 45.8 KB gz of initial JS, `scripts/perf/sizes.mjs`).
2. A **public demo page** (`index`, the city pages: `DEMO_PAGES` in `searchScope.ts`) reached by a visitor who
   has **no session hint**, whose URL is **not a login callback** (`state` with `code` or `error` in the
   fragment) and with **no flow marker** in sessionStorage (logout pending, sign-up preflight, recovery in
   flight) **skips the silent check-sso** in the navigation bar: no keycloak-js download, no hidden
   iframe, no request to Keycloak (2 requests before, 0 now on a cold anonymous city load). The status
   stays `pending` (nothing was asked). Pressing Sign in (or Sign up) loads keycloak-js, starts the
   instance (that wires its redirect adapter) and redirects; Keycloak's own SSO cookie then signs the
   visitor straight in, so the session is detected at that moment.
3. `Promise.withResolvers` is polyfilled (`frontend/src/auth/promiseWithResolvers.ts`, loaded before
   keycloak-js): keycloak-js 26 needs it and it only exists from Safari 17.4, Chrome 119 and Firefox 121,
   above the supported floor (iOS 16, Chrome 100, Firefox 115).

### What did not change (guarded by `frontend/tests/keycloak-lazy.test.ts` and the e2e specs)

* With a session hint, on `dashboard`, `trip`, `trip-edit`, `profile`, `recover` (hint or not) and on the
  return from a login the check runs at once, exactly as before, including the load-time recovery
  (G7 in SESSION-MANAGEMENT.md). The hint is still written only after Keycloak answered signed in.
* `index.html` (the landing) keeps its own check (`landing.ts` calls `initKeycloak()` itself), so a
  signed-in visitor of the landing is still sent to the dashboard.
* No token, cookie, DPoP, step-up, redirect URI or Keycloak theme is touched.

### Residual risk (owner decision)

A visitor who **has a live Keycloak SSO cookie but no session hint** in this browser (the hint lives in
`localStorage` for 10 h, the SSO lifetime: it is missing after clearing site data, in another browser or
profile of the same machine, in a private window that shares the cookie, or after the 10 h window while
the SSO session is still alive) and who opens a **public city page** will see **Sign in / Sign up** instead
of their name until they press Sign in; the click signs them in without a password prompt. They are never
shown stale account data and nothing is lost; account pages (dashboard, profile, trips) still check the
session on load and are not affected. Other consequences of the same skip:

* A sign-in completed in **another tab** is not noticed by an already open anonymous city page until it
  is reloaded or Sign in is pressed (the cross-tab watchers are armed with the session check).
* Pressing Sign in on a skipped page starts a silent check in parallel with the redirect (keycloak-js
  needs `init()` to wire its adapter); it is harmless because the page is leaving.
* **Sign up** on a skipped page: with no hint and no check, a live SSO session cannot be ruled out, and
  Keycloak's registration form refuses it ("already logged in"). So `register()` makes the same top-level
  `prompt=none` preflight as for a visitor with a hint (`sessionCheckSkipped`): a live session comes back
  signed in, none comes back `login_required` and the form opens. Cost: one extra round trip for a
  genuinely anonymous visitor who presses Sign up on a city page.
* The `keycloak-js` chunk is in the service worker's install precache (it is lazy, so no HTML names it),
  and `silent-check-sso.html` too; the worker never answers that document (or any iframe navigation) with
  `index.html`. A failed download of the chunk is forgotten, so the next Sign in click retries.
* Sign out and re-authentication use the live instance (the one holding the tokens), also after another
  tab's login was adopted; before this fix they could run on the first, token-less instance and skip
  `id_token_hint`.
* A tab left open across a deploy gets a one-time reload on `vite:preloadError` (guard: 60 s marker in
  sessionStorage, never reloads when storage is blocked), because lazy chunks other than the above are
  cached only after first use.

To undo it: make `initKeycloakForNav()` call `initKeycloak()` unconditionally (one line); the dynamic
import can stay.
