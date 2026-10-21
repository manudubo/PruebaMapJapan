# Requirements: TravelMap v3.2 Security & Code Health Hardening

**Defined:** 2026-07-24
**Core Value:** A user can build a complete trip itinerary end-to-end from the UI — destinations, hotels, days, activities — and see it visualized on a map.

Source: `.planning/v3.2-CANDIDATE-REQUIREMENTS.md` (synthesized from `ANALISIS-REPO.md` 7-pass live-verified audit + `codex-review.md`).

## v3.2 Requirements

Checked = `Complete`. Unchecked items carry a bold status tag (`Partial`, `Deferred`, `Unverified`); details are in the Traceability table below. Items added by the second batch (PR #24) are in the last section of this list.

### Security: Critical & High — Phase 20

- [x] **SEC-01**: OTP codes are generated using a CSPRNG with no modulo bias (`crypto.getRandomValues` — not `Math.random()`)
- [x] **SEC-02**: News/events widget sanitizes RSS fields before inserting into the DOM (no raw `innerHTML` sinks on untrusted data)
- [x] **SEC-03**: Widget RSS content is fetched from a trusted source or sanitized at ingestion, not blindly relayed from arbitrary third-party CORS proxies
- [x] **SEC-04**: Frontend ships a Content Security Policy via `<meta http-equiv>` as a second line of defense against XSS
- [x] **SEC-14**: `KC_ADMIN_CLIENT_SECRET` is removed from production Cloudflare Workers environment; Keycloak `japan-trip-worker` client is kept for local/test use only

### Deploy & Build Safety — Phase 21

- [x] **INFRA-01**: `deploy-frontend.yml`/`deploy-backend.yml` gate on `typecheck`/`build`/unit-test CI jobs before deploying (explicitly excluding the `e2e` job until ARCH-09 is fixed)
- [x] **INFRA-02**: Backend deploy workflow runs typecheck/tests before `wrangler deploy`; a backend CI unit-test job exists in `ci.yml`
- [x] **INFRA-03**: Backend build succeeds on `wrangler deploy --dry-run` (`compatibility_date` updated to ≥ 2024-09-23 to resolve `string_decoder` builtin gap)
- [x] **INFRA-04**: `wrangler` is pinned as a `devDependency` in `backend/package.json` (no more `npx wrangler` pulling latest on each run)
- [x] **INFRA-05**: Keycloak Docker healthcheck uses a method available in the `quay.io/keycloak/keycloak:26.6.1` image (`wget`/`/dev/tcp`) instead of `curl`
- [x] **DEP-01**: `drizzle-orm` upgraded to `^0.45.2` and `dompurify` upgraded to `^3.4.12` (runtime dependency vulnerabilities resolved; not the RQBv2/1.0 rewrite — targeted minor bump only)

### Reliability Bugs — Phase 22

- [x] **BUG-01**: Activity drag-reorder persists visually — `order_index` is updated in the optimistic array swap and the API response is used to confirm state (not discarded)
- [x] **BUG-02**: `request()` API client throws `ApiError(401)` on 401 responses instead of hanging indefinitely
- [x] **BUG-03**: First-login race condition resolved — user creation uses `INSERT ... ON CONFLICT (keycloak_id) DO NOTHING` + re-select
- [x] **BUG-04**: `getHotel()` returns `null` on 404 instead of throwing an unhandled error
- [x] **BUG-05**: `reorderActivities` backend validates that `orderedIds` covers the full activity set for the day
- [x] **BUG-06**: Stale comment in `keycloak.ts:32` corrected — tokens live in keycloak-js memory, not `sessionStorage`
- [x] **BUG-07**: `createElement` DOM helper does not expose an `html` path by default; raw HTML insertion requires an explicit opt-in; default path uses `textContent`
- [x] **BUG-08**: `upsertUser` is wired into the login path so email/name changes in Keycloak are reflected in the app DB (no more stale user records)
- [x] **BUG-09**: `getUserInfo()` (JWT-local) and `getMe()` (backend) sources of truth are documented per use case to prevent divergence confusion
- [x] **BUG-10**: `terraform output` command in SETUP.md matches the actual Terraform output name (`worker_client_secret`)
- [x] **BUG-11**: Activity lat/lng null handling uses `act.lat ?? ''` instead of `String(act.lat)` (prevents literal `"null"` string)
- [x] **BUG-12**: Dead `User-Agent` header removed from Nominatim browser fetch (browser overrides it silently — the comment describing server-fetch behavior is wrong)
- [x] **BUG-13**: `dest: any`/`day: any` cast in `trips.ts:132` replaced with proper type narrowing
- [x] **BUG-14**: Redundant double-query in `getTripById` (select followed by findFirst with same `where`) eliminated
- [x] **BUG-15**: Slug regex tightened to match an actual UUID pattern (not just `[0-9a-f-]{36}`)
- [x] **BUG-16**: Per-user/hour cap added to OTP issuance to prevent cycling attack (request OTP → exhaust 5 attempts → burn → repeat, throttled only by email rate)

### Supply Chain, Secrets & Accessibility — Phase 23

- [x] **SEC-15**: CDN `<script>`/`<link>` Leaflet tags removed from all 9 HTML pages; `leaflet/dist/leaflet.css` imported via Vite (same-origin, build-hashed — pairs with INFRA-06)
- [x] **SEC-16**: Service worker `CACHE_NAME` derived from build hash/version; HTML/navigation requests switch to network-first or stale-while-revalidate (not cache-first with a hardcoded, never-rotating key)
- [x] **INFRA-06**: Dead `EXTERNAL_ASSETS` array removed from `sw.js` (or wired into the fetch handler if offline map support is intended — currently unreachable code)
- [ ] **DEP-02**: Gitleaks full-history re-scan completed against HEAD; all 14 `generic-api-key` findings triaged (confirmed false-positives documented; any live keys rotated) **[Partial]**
- [x] **DEP-03**: CI pipeline includes Gitleaks/TruffleHog secret scanning and axe/Lighthouse accessibility scanning so regressions are caught automatically
- [x] **A11Y-01**: `aria-expanded` attribute removed from `<input>` elements across all 12 affected pages (invalid ARIA role/attribute combo — highest-leverage a11y fix)
- [x] **A11Y-02**: Contrast violations fixed on landing page (`.demo-countdown-title`, loading span), dashboard `.nav-link`, and profile page (13 nodes)
- [x] **A11Y-03**: `tripDetail.ts`'s `showError()` error-render path includes a proper heading element (currently wipes `<main>` and rebuilds with no `<h1>`)
- [x] **A11Y-04**: `tokyo.html` heading-order and target-size violations resolved
- [x] **A11Y-05**: Mobile LCP improved for landing and Tokyo pages (Lighthouse mobile-throttled baseline: landing 5.856s, Tokyo 6.261s)

### Architecture Debt & Test Coverage — Phase 24

- [x] **ARCH-01**: `createDb` returns a typed union (`NeonDb | PgDb`) instead of `any` (cascades into `trips.ts:132` type recovery)
- [x] **ARCH-02**: Dual DB driver selection uses an explicit env var (not a `localhost` substring match on the connection string)
- [x] **ARCH-03**: `trips.ts` authorization cascade has unit test coverage (unblocked by ARCH-06)
- [x] **ARCH-05**: Zod schemas include null-safe `.refine()` guards for `start_date ≤ end_date` (trip/destination/hotel) and lat/lng numeric range; `.partial()` PATCH schemas require at least one field
- [x] **ARCH-06**: Backend unit tests point `DATABASE_URL` at a real ephemeral Postgres DB (migrations + minimal seed); vacuous `toContain([200, 500])` assertions replaced with real assertions
- [x] **ARCH-07**: E2E suite `waitForTimeout` hard sleeps replaced with web-first `expect(locator)` assertions (31 instances); conditional `test.skip()` calls converted to documented `test.fixme(condition, reason)` or removed (35 instances)
- [x] **ARCH-08**: Terraform documented as sole source of truth for KC realm config; `apply-local-settings.sh` browserFlow override documented or removed; vestigial `realm-export.json` deleted or regenerated (tracked as SEC-13)
- [x] **ARCH-09**: CI `e2e` job is green (100% historical failure rate since April 2026 — `#trips-grid`/`#dashboard-login-prompt` timing assertions fixed for preview-build context)
- [x] **M-01**: `DATABASE_URL`/`getDb` middleware extracted to a shared helper, eliminating ~20 duplicated guard blocks across `trips.ts`/`auth.ts`/`users.ts`/`public.ts`
- [x] **M-02**: `resolveActivity` uses a single JOIN query instead of 4 sequential SELECTs
- [x] **M-09**: Per-route `catch {}` blocks log the original error before rethrowing (or removed in favor of propagation to the global `onError` handler — currently makes prod 500s undiagnosable from `wrangler tail`)
- [x] **PWA-01**: PWA manifest icons use first-party/precached assets instead of remote CDN URLs
- [x] **DATA-01**: `email_otp_codes` table has an index on `user_id`/`expires_at`; used/expired rows are cleaned up (cleanup job or opportunistic delete on `otp-request`)
- [x] **DATA-02**: `users.email` has a unique constraint at the DB level (not just Keycloak-enforced upstream)
- [x] **DATA-03**: `lat`/`lng` columns have `CHECK (lat BETWEEN -90 AND 90 AND lng BETWEEN -180 AND 180)` DB constraint
- [x] **DATA-04** *(added during Phase 24, not in the original audit list)*: `hotels` has at most one row per destination (unique index on `destination_id`, atomic `INSERT ... ON CONFLICT` upsert); concurrent PUTs previously left several rows

### Business Logic & Demo Parity — Phase 25

- [x] **BIZ-01**: Optional/alternative activities can be created from the editor UI (`is_optional` checkbox; `optional_label` phantom-field cleaned up or removed from `ApiActivity` type)
- [x] **BIZ-02**: Generic/area markers (`is_generic`) can be set from the editor UI; `CreateActivitySchema`/`UpdateActivitySchema` accept it; backend no longer silently drops the field
- [x] **BIZ-03**: `activities.maps_url` field propagates through the adapter into the view type; editor exposes an input for it (or auto-derives from lat/lng); static `getMapsUrl(name)` table kept as demo-data fallback only
- [x] **BIZ-04**: Activity `time` field mapped through the adapter to the shared/public view (no longer silently dropped after being stored)
- [x] **BIZ-05**: Per-destination map zoom adjustable from the editor (`zoom_level` form control — currently defaults to 12 for all user-created destinations)
- [x] **BIZ-06**: `start_date ≤ end_date` validated for trip, destination, and hotel records (null-safe — only when both dates are present; partial-date trips are valid)
- [x] **BIZ-07**: Cross-level date coherence validated in route handlers: day date within parent destination range, destination range within parent trip range, no overlapping destination ranges within a trip
- [x] **BIZ-08**: Activity lat/lng validated for numeric range in Zod schemas (`-90 ≤ lat ≤ 90`, `-180 ≤ lng ≤ 180`; reconsidering string-typed coordinates to prevent `"null"`/`"NaN"` strings)
- [x] **BIZ-09**: PATCH schemas require at least one field (currently `.partial()` accepts `{}` and returns 200 with only `updated_at` changed)
- [x] **BIZ-10**: Residual Spanish strings (`"Desde"`, `"Hasta"`) in `tripAdapter.ts` replaced with English (`"From"`, `"Until"`)
- [x] **BIZ-11**: Date-only ISO strings parsed as local date (not UTC midnight) throughout the frontend — `new Date('YYYY-MM-DD')` replaced with `new Date(y, m-1, d)`; fixes confirmed day-shift bug in negative-UTC-offset timezones (live-reproduced in `America/Argentina/Buenos_Aires`)

### Remaining Security Hardening & IdP Flow — Phase 26

- [x] **SEC-05**: JWKS cache force-invalidation includes a cooldown timestamp to prevent DoS amplification against Keycloak (any bad-signature request currently triggers an unconditional refresh)
- [x] **SEC-06**: JWT verification errors return a generic `invalid_token` response body; issuer URL/realm/audience detail logged server-side only
- [x] **SEC-07**: OTP attempt counter uses atomic `UPDATE ... WHERE attempts < 5 RETURNING` (eliminates TOCTOU race on concurrent requests)
- [x] **SEC-08**: Email delivery in `otp-request` gated on explicit `ENVIRONMENT` env var; production missing `RESEND_API_KEY` fails loudly (no silent fallback to local Mailpit)
- [x] **SEC-09**: `profile.ts` passkey label rendered via `textContent` or `DOMPurify.sanitize`, not raw `innerHTML` (closes self-XSS vector)
- [x] **SEC-10**: `SearchBar.highlightMatch` uses safe DOM construction instead of substring concat into raw `innerHTML` (currently latent — becomes live once search indexes API data)
- [x] **SEC-11**: Keycloak `error.ftl` template includes `kcSanitize()` before `?no_esc` (consistent with `login.ftl`)
- [x] **SEC-12**: Keycloak `passkey-forms` subflow restructured to remove the `REQUIRED`+`ALTERNATIVE` smell (confirmed live at 819 occurrences/2h); negative E2E test asserts that username-only auth is impossible
- [x] **SEC-13**: Terraform is the sole source of truth for `browserFlow`; `apply-local-settings.sh` browserFlow override is documented or removed; vestigial `realm-export.json` deleted or regenerated (also tracked as ARCH-08)
- [ ] **SEC-17**: KC realm `sslRequired` verified against Railway proxy-header configuration; `"all"` enforced in prod if headers are correctly forwarded **[Partial]**
- [x] **SEC-18**: Nominatim geocoder requests proxied through the backend (not direct from browser) to comply with OSM Usage Policy and avoid per-user query leakage (done after the first consolidation: `GET /api/geocode`; demo-only builds without `VITE_API_URL` still call Nominatim directly)
- [x] **SEC-19**: Terraform `variables.tf` E2E user password defaults removed; forced via `-var-file=local.tfvars` or guarded by a `precondition` checking `kc_url` is localhost
- [x] **SEC-20**: `X-Content-Type-Options: nosniff` and `Permissions-Policy` headers added to `backend/src/middleware/security.ts`
- [x] **SEC-21**: Public trip response field exposure is documented as an intentional product decision, or `user_id`/numeric internal IDs are projected out of the public response
- [x] **SEC-22**: `resolveDestination` and similar resolvers return 404 for both existing-and-unauthorized and non-existent resources (no 403 that reveals existence)
- [x] **SEC-23**: CORS allowed origins separated by environment (no `localhost:3000`/`:5173` in production config)
- [x] **SEC-24**: Health endpoint response minimized, rate-limited, or authenticated to remove fingerprinting data
- [x] **SEC-25**: `avatar_url`/`preferences` KC attribute mappers remove `add_to_access_token: true` (unnecessary token bloat; backend only reads them on user-CREATE via `id_token`/`userinfo`)
- [x] **KC-01**: Keycloak `passkey-forms` subflow restructured to a single REQUIRED credential-subflow with webauthn/password as internal ALTERNATIVEs using `conditional-user-configured` executor; password fallback for non-passkey users (including E2E `e2e-test@local`) must remain functional

### Production readiness and QA — added by the second batch (PR #24)

Not in the audit-derived list. Added 2026-10-08 after the 89 commits on `claude/focused-lovelace-cryssy` (`git log origin/main..HEAD`). Target: frontend on GitHub Pages; backend, Keycloak and Postgres on the owner's own server behind Tailscale Funnel (single host, path routing `/api` and `/auth`). Reports: `.planning/qa/SELFHOST-REPORT.md`, `PROD-HARDENING.md`, `INTEGRATION-REPORT.md`, `QA-SYSTEM-REPORT.md`.

- [ ] **PROD-01**: A self-hosting kit takes a fresh Linux server to a working login: production Node entry built from the same Hono app, images, compose stack, reverse proxy, Funnel/tunnel modes, deploy / Keycloak-apply / backup / restore / update scripts, and a guide **[Partial]** (sandbox-proven; real Funnel, Gmail and passkeys not validated)
- [x] **PROD-02**: The API and Keycloak are hardened for internet exposure: Pages-origin typo fixed and defined once, env-driven CORS allow-list, access-token-only verifier (`typ`/`azp`), per-IP and per-user rate limits with trusted-proxy client IP, TLS-only SMTP OTP transport, scrubbed structured logs, HSTS and API CSP, Keycloak `production` profile with plan-time guards
- [x] **PROD-03**: Login started from a page with a query string (for example `trip-edit.html?tripId=N`) no longer fails with Keycloak "Invalid redirect_uri"; the target is restored after the callback
- [x] **PROD-04**: A database built by the old `drizzle-kit push` docs (or journal-less at 0003) upgrades safely: migration 0010, `db:preflight` no longer blocks the likely production state, `/api/health/ready` reports an unreachable database
- [ ] **QA-01**: E2E hygiene is enforced (no sleeps, no silent skips, exact `api.spec` assertion) and a Keycloak CI job runs the KC-01/IdP regression specs on Chromium and Firefox **[Unverified]** (the hygiene guard runs in the frontend suite; the `Keycloak flow` workflow had not concluded on Actions when this was written)

### Self-registration — added by the third batch (registration)

Not in the audit-derived list. Added 2026-10-08 after the 53 commits that follow `d2dd404` (PR #24 as merged to `main`) on `claude/focused-lovelace-cryssy` (`git log --oneline origin/main..HEAD`; four tracks: IdP, backend, UI, integration). Reports: `.planning/qa/REGISTRATION-IDP-REPORT.md`, `REGISTRATION-BACKEND-REPORT.md`, `REGISTRATION-UI-REPORT.md`, `REGISTRATION-INTEGRATION-REPORT.md`. Registration stays closed in production until the owner opens it (`REGISTRATION_ENABLED`).

- [ ] **REG-01**: Anyone can create an account in Keycloak (`registration_allowed`, flow `registration-passkey`); the sign-up form has no password and a passkey is a required action, so no usable credential-less account exists; production plans refuse unsafe sign-up settings **[Unverified]** (proven on a real Keycloak 26.6.1 with a virtual authenticator; real passkeys on the `.ts.net` rpId and the GitHub Actions run not seen)
- [x] **REG-02**: A new account must prove its e-mail with a 6-digit code sent by the backend (Keycloak core has no e-mail OTP); until then every authenticated route except `GET|PATCH /api/users/me` and the two verify endpoints answers `403 email_not_verified` (migration 0011, `users.email_verified_at`, `REQUIRE_VERIFIED_EMAIL`)
- [x] **REG-03**: A passkey-only user on a device without passkey support recovers by e-mail code and sets a password (`recover.html`, `/api/auth/recovery/*`, least-privilege `travelmap-recovery` client with only `manage-users`); same 202 for known and unknown addresses; an unverified squatted account loses its other credentials. Limit: only for accounts that already have a `users` row
- [x] **REG-04**: Web UI: "Sign up" next to every "Sign in" (hidden in demo-only builds), verification screen with resend cooldown, new-user passkey onboarding dialog (backup-password variant on unsupported devices), `recover.html`, and a "Add a password as a backup" card on the profile page
- [x] **REG-05**: Login-flow password fallback: users with both a passkey and a password get "Try another way" (fixes KC-01's trade-off that passkey users had none); a passkey-only user keeps no password form
- [ ] **REG-06**: Abuse controls: `purge-unverified` timer deletes never-verified self-registered accounts, optional reCAPTCHA on the form, production guards (password policy 12, lockout at most 10, recovery client present, no worker client, captcha keys both-or-neither) **[Partial]** (no per-IP sign-up throttle: stock Caddy 2.10 has no rate-limit module, Keycloak has none for registration, and no backend check is wired as `forward_auth`; reCAPTCHA only plan/executions-checked)
- [ ] **REG-07**: The e-mail-code wire contract is one fixture (`contracts/auth-flows.json`, 14 cases) checked from both sides, plus a real-stack e2e (Keycloak, backend, Postgres, Mailpit, built frontend) and a self-host `register verify recover` phase **[Unverified]** (all green locally; the extended `keycloak-flow.yml` has not been observed on GitHub Actions)

## v3.3 Requirements: UX & Product Polish

Owner-reported on 2026-10-08. Not audit-derived; phases 27-33 (`ROADMAP.md`). **Status of all seven: Complete** (PR #27, merged as `c7d54dc`); UX-MOB-01 (PR #28, `460a449`), PKF-01..04 (PR #29, `38b9108`), UX-NAV-02 and TEST-PARITY-01 (PR #30, `432aba5`) and UX-KC-04 (PR #31, `7b22618`) were added after the owner reports; Phase 34 (PR #32) adds the residual items below. Evidence per ID: `phases/TRACEABILITY.md`, `qa/UX-REPORT.md`. Every item must ship with: unit tests; e2e (Playwright, mocked and, where it touches auth, real stack); edge cases (empty, error, API down, long text, no JS storage, slow network, double click, back button); and visual validation of the changed screens in light and dark at 375 px and 1280 px, with screenshots in `qa/screens-theme/`, `docs/design/trip-view-screens/`, `docs/design/trip-creation-screens/`, `docs/design/mobile-screens/`. Axe must report 0 violations on touched pages.

### Keycloak screens — Phase 27

- [x] **UX-KC-01**: Every Keycloak realm screen (login, passkey, OTP, verify-email, register, webauthn-register, update-password, info, error, logout) is redesigned: modern, consistent with the site/demo `--jp-*` tokens, light/dark, usable at 375 px. The login screen is not nested in three boxes (one card). **Acceptance:** all ten screens render with the theme in light/dark at 375/1280 (screenshots); no more than one card container on login (DOM assertion); existing `idp-flow` / `idp-registration` / `idp-theme` specs still pass; theme invariants (SEC-11/13/19/25) intact; axe 0 violations; long username/error text and missing JS degrade without overflow. **Complete** — PR #27 (`d1e126e`, `d1e33f0`; tests `idp-theme-static`, `idp-theme-render`, `idp-theme`, `idp-config`; screenshots `qa/screens-theme/`)
- [x] **UX-KC-02**: Passkey labels are generated from the device (browser/OS), the user is not asked to type one. **Acceptance:** the webauthn-register screen has no label input and still registers; the generated label is non-empty, bounded in length and stable across browsers (unit test for the label function with unknown/empty user agents); registering twice on the same device yields distinguishable labels; the profile passkey list shows the generated labels; existing passkey e2e (`passkeys`, `uat-passkeys`) updated and green. **Complete** — PR #27 (`17971b6`; table tests of the label generator in `idp-theme-static.spec.ts`, stored label checked in `idp-theme.spec.ts`)
- [x] **UX-KC-03**: The Keycloak error page's "back to application" link and any base-URL link return to the production app, not `http://localhost:5173/PruebaMapJapan/` (the client `base_url` defaults to localhost in production). Production URLs are derived from `config/deploy-defaults.json`. **Acceptance:** a Terraform test (production profile) plans the client `base_url` from the deploy defaults and fails on a localhost value; local profile keeps localhost; the error page link is asserted in the e2e idp-theme spec; no second source of truth for the app URL (existing `deploy-defaults` test still passes). **Complete** — PR #27 (`c8280df`; `terraform/keycloak/tests/guards.tftest.hcl`, `deploy/selfhost/tests/scripts.test.sh`, `idp-theme.spec.ts`)

### Navigation and search — Phase 28

- [x] **UX-NAV-01**: On `dashboard.html` the brand/Home link to `index.html` opens the landing page; today it bounces back to the dashboard. A logged-in user can always visit the landing page. **Acceptance:** unit test of the redirect rule (no auto-redirect from `index.html` when authenticated, or only for the post-login callback); e2e: logged in, dashboard, Home, URL is `index.html` and stays there; post-login return-to (PROD-03) and logout still work; deep link to `index.html?code=...` callback is not broken; edge: expired session on the landing page. **Complete** — PR #27 (`98caa8f`, `52dffee`; `frontend/tests/auth-redirect.test.ts`, `e2e/home-link.spec.ts`)
- [x] **UX-SEARCH-01**: The search magnifier searches the user's own trips (destinations, hotels, days, activities) on authenticated pages (dashboard, trip, trip-edit, profile); demo itinerary data only on the demo/static city pages and the landing page. **Depends on** the API client. **Acceptance:** unit tests for scope selection per page type and for the own-trips index (empty trips, API error, 401, many trips, special characters, XSS strings rendered as text); e2e: authenticated page returns a user trip and no demo hit, city page returns a demo hit and no user trip; keyboard and screen-reader behaviour of the search UI unchanged; light/dark 375/1280 visual check. **Complete** — PR #27 (`a0d1c8d`, `17f0ee5`, `cbf723b`, `36f63fa`; `search-scope`, `user-search-index`, `searchbar-scope` unit tests, `e2e/search-scope.spec.ts`)

### Trip creation and viewing — Phases 29-30

- [x] **UX-TRIP-01**: **Most critical objective of v3.3.** Building a trip is as simple as the demo makes it look: guided steps, place search, a map with a dashed route, day and activity editing, a live preview, and autosave, so that someone who has seen the demo thinks "I want to create a trip like that and view it the same way". Design doc: `docs/design/TRIP-CREATION-UX.md`. **Depends on** the shared data adapters with UX-TRIP-02 and the API client. **Acceptance:** a new user creates a multi-city trip with hotels, days and activities using only the guided flow (e2e, mocked and real stack, extends `new-user-trip-creation`); live preview matches what the saved view shows (same adapter, unit-tested); autosave: draft survives reload, failed save shows an error and retries, no lost edits on double click, offline or 401 mid-edit (Phase 22 reliability regressions stay green); place search uses the geocode proxy (SEC-18) with debounce, no-result and rate-limit states; route polyline is dashed and follows the order of destinations; edge cases: 0 and 1 destination, 30+ days, activities without coordinates, optional/generic flags, date conflicts (422 `date_conflict`), reorder; light/dark 375/1280 screenshots of every step; axe 0 violations; keyboard-only completion. **Complete** — PR #27 (`a9008b4`, `578d531`, `da62653`, `ad89ef8`; `trip-edit-*` unit tests, `e2e/trip-edit.spec.ts`, `trip-edit-resilience.spec.ts`; also fixed the missing `order_index` bug)
- [x] **UX-TRIP-02**: Saved trips are visualised like the demo: an overview map with a dashed line and selectable cities, itinerary cards linking to the city views, modern dashboard trip cards, and states for loading, error and API down. **Depends on** the adapters shared with UX-TRIP-01. **Acceptance:** adapter unit tests (API trip to the demo `CityData`/`Day`/`Activity` shape, missing coordinates, empty days); e2e: dashboard card to trip view, city selection on the overview map, card to city view; loading skeleton, error with retry and API-down message each asserted; the public share view (Phase 3) renders the same way; the demo pages are unchanged (existing `overview-map`, `map-tiles` specs green); light/dark 375/1280 screenshots; axe 0 violations. **Complete** — PR #27 (`5f47b90`, `a2c8548`, `6a17ed8`, `2c937fa`; `trip-view`, `trip-cards` unit tests, `e2e/trip-view.spec.ts`, `dashboard-trips.spec.ts`)

### Mobile — Phase 31

- [x] **UX-MOB-01**: Mobile is a tested target, not an afterthought. **Acceptance:** Playwright projects `mobile` (iPhone 13 descriptor) and `mobile-android` (Pixel 7), Chromium only, run `mobile-*.spec.ts` (`mobile-layout`, `mobile-touch`, `mobile-platform`, `mobile-screens`) and a separate `e2e-mobile` CI job; every screen is walked from 320 to 430 px, landscape and tablets with no sideways scroll, no clipped control, 44 px targets on coarse pointers and 16 px fields (no iOS focus zoom); navbar and search (shadow DOM) sized for touch, city links on their own row; one-finger map pan off on coarse pointers with a two-finger hint, bigger zoom and marker hit areas; 44 px one-digit OTP boxes; `100dvh` for the hero and body; safe-area-aware undo snackbar; manifest orientation unlocked (WCAG 1.3.4). **Complete** — PR #28 (merged `460a449`; `9751b2c`, `3cb1425`, `8ba6797`, `1103e0a`, `dcdb793`, `4ff7fec`; 11 fixes; matrix in `docs/design/MOBILE-COVERAGE.md`). Not covered, real device only: iOS Safari focus zoom and toolbar, keyboard overlap, installed PWA, a real swipe over the map, WebAuthn prompts, OTP autofill; no WebKit run

### Passkey-first login — Phase 32 (PR #29, `38b9108`)

Design and evidence: `docs/design/PASSKEY-FIRST-LOGIN.md`. Verified on Keycloak 26.6.1 with a Chromium virtual authenticator only.

- [x] **PKF-01**: A browser that has used a passkey with the realm is asked for it as soon as the login page loads, without a username; other browsers get the e-mail field with passkey autofill (`autocomplete="username webauthn"`) and a "Sign in with a passkey" button. **Complete** — commits `ded6f2f` (realm passkeys on), `86f4edf` (marker and auto prompt). Cancel leaves the form (no loop, no new prompt on reload or back), user verification always required, never on sign-up, recovery, error pages or in iframes
- [x] **PKF-02**: Device memory and privacy: `localStorage["jp.passkey.<realm>"] = {v,t,m}` says only that a passkey was used here (no user name, id, e-mail or credential id; extra fields invalidate the marker), lifetime 180 days from last use, cleared by "Use another account" followed by a sign-in with that account's own credentials, after two dismissed automatic prompts in a row, and when the server rejects the answer; storage off or throwing means nothing is remembered and nothing breaks. **Complete** — `86f4edf`, tests `0a66df3`, `9353b96` (`idp-passkey-first-unit`, `-static`, `-render`; `idp-passkey-first.spec.ts` case (g) checks every storage and cookie for the account's identifiers)
- [x] **PKF-03**: After a passkey answer on the username page the credential step must not ask for the passkey again. Fix: an extra ALTERNATIVE branch `passkey-done` (`conditional-credential` over `webauthn-passwordless`, then `allow-access-authenticator`) in the credential step. **Complete** — `ded6f2f`, pinned by `idp-config.spec.ts`; `idp-passkey-first.spec.ts` (h) forges assertions and a bare username and expects no code. **Finding: a CONDITIONAL credential subflow FAILS OPEN** (Keycloak skips a conditional subflow that has no condition; a bare username got an authorization code in the window between two API calls, reproduced on 26.6.1), so the step is an extra branch, fail-closed at every step; order inside it matters (condition first, `allow-access` second, or the selection resolver swaps in the WebAuthn authenticator and the second prompt returns)
- [x] **PKF-04**: Terraform provider pinned for the realm passkey switch: `versions.tf` requires `>= 5.8.0` (`passwordless_passkeys_enabled`), lock file at `5.10.0`; the bump defaults `add_to_token_introspection` to true, so the SEC-25 mappers pin it to `false`. **Complete** — `ded6f2f` (`flows.tf`, `main.tf`, `mappers.tf`, `versions.tf`, `.terraform.lock.hcl`). Operator steps in `docs/SELF-HOSTING.md` ("Passkey-first sign-in (operator notes)"): redeploy the Keycloak theme, run `keycloak-apply`; the plan adds 5 resources and updates the realm passkey setting; the two profile mappers show no change

### Mobile-real fixes and parity validation — Phase 33

Found after v3.3 by the owner's iPhone screenshots and by rebuilding the demo through the editor. Evidence in `phases/TRACEABILITY.md` and `qa/UX-REPORT.md`.

- [x] **UX-KC-04**: The Keycloak login theme is served fresh and errors are friendly. **Acceptance:** `template.ftl` links every theme stylesheet and script as `?v=${properties.jpAssetVersion}`; `theme.properties` `jpAssetVersion` is a hash of `login/resources`, refreshed by `node tests/e2e/fixtures/idp-theme/asset-version.mjs --write`, and a test fails if a resource is edited without it; `error.ftl` maps Keycloak messages to "We couldn't start the sign-in" / "This link has expired" / "Sign-up is closed right now" / "This account is disabled" / generic, details collapsed, Back button from `client.baseUrl`, SEC-11 kept, English and Spanish; a mobile audit (`fixtures/idp-theme/mobile-checks.ts`) passes on the stock HTML. **Complete** in PR #31 (`7b22618`; `fdfd24d`, `fe78b15`, `e548741`); root cause: production Keycloak serves theme resources with `Cache-Control: max-age=2592000` under a Keycloak-version hash, so phones kept the OLD `login.css` on the NEW templates. **Unverified**: a real iPhone, a real phone's HTTP cache, the Inter webfont. The Keycloak image must be redeployed (`deploy.sh`) to reach users. Residual closed by UX-KC-05 (PR #32): the module imports inside `passkey-first.js` are now versioned through the import map.
- [x] **UX-NAV-02**: No `redirect_uri` error on iOS. **Acceptance:** keycloak-js is initialised with `silentCheckSsoFallback: false`, so a hidden SSO iframe that cannot answer (iOS blocks third-party storage) no longer redirects the whole page with `prompt=none` and the current URL as `redirect_uri`. **Complete** — PR #30 (`432aba5`, `39827dd`; test `frontend/tests/auth-redirect.test.ts`). Residual: a signed-in user on iOS whose iframe is blocked sees the signed-out state until Sign in. Not seen on a real iPhone.
- [x] **TEST-PARITY-01**: Acceptance test that the editor can rebuild the demo. **Acceptance:** `tests/e2e/demo-parity.spec.ts` (fixtures `demoTrip.ts`, `tripSnapshot.ts`, `pixelDiff.ts`; `frontend/tests/demo-roundtrip.test.ts`) builds the demo through the real editor (Kyoto, Osaka, Takayama fully via the UI; all 8 destinations by search; Tokyo, Nagoya, Naoshima, Hakone, Tokyo (return) seeded) and compares it structurally (gating) and visually (gating at 5% overview / 2% other views). **Complete** — PR #30 (`432aba5`; `eaa2dd9`, `7642e95`, `abb55da`, `511fbc8`). Fixed 3 gaps (day colour swatches `c47d78e` / `88e006a`, return-stay popup title `c684774`, overview declutter `ab42df6`). Documented gap (`EXPECTED_GAPS`, product decision): `takayama-option-labels` needs an `activities.option_label` column.

### Residual items — Phase 34 (PR #32)

Items left open by v3.3 (listed under "Known gaps" in `MILESTONES.md` and `qa/UX-REPORT.md`) plus the operator finding about the unexpected Terraform plan. Evidence per ID: `phases/TRACEABILITY.md` (section "PR #32, Phase 34"). Sandbox-validated only; nothing is deployed.

- [x] **INFRA-APPLY-01**: One `keycloak-apply` is enough and never destroys silently. **Acceptance:** the data sources (`data "keycloak_openid_client_scope"` profile/email in `mappers.tf`; `data "keycloak_openid_client"` realm_management and `data "keycloak_role"` manage-users in `main.tf`) use `local.realm_name = "japan-trip"`, not `keycloak_realm.japan_trip.id`, so a realm update no longer defers them ("known after apply") and no longer destroys/recreates the 6 protocol mappers and the recovery role mapping that the owner's real plan showed; a Terraform test with a mocked provider (`terraform/keycloak/tests/single-step.tftest.hcl`; the old references fail it with "Unknown condition value") plus a static assertion that no `data` block references `keycloak_realm.`; `keycloak-apply.sh` reads `terraform show -json` and STOPS if the plan destroys or replaces anything (override `ALLOW_DESTROY=1`; fails closed when the plan cannot be read). **Complete in the repo** (PR #32; `5fd4367`, `f39e060`). **Unverified on the real realm**: the owner must run `./scripts/keycloak-apply.sh --dry-run` and confirm only the 5 `passkey_done*` creates plus in-place updates and 0 destroy/replace before applying; if the script stops, send `deploy/selfhost/state/terraform/keycloak/plan.txt`, never `ALLOW_DESTROY`. Side effect: a bare `terraform apply` on an EMPTY Keycloak no longer works (the realm must exist first); `keycloak-apply.sh` and `scripts/ci/keycloak-flow.sh` already create it first with `-target`
- [x] **INFRA-CFG-01**: `deploy/selfhost/scripts/lib/common.sh` takes its default Pages origin and base path from `config/deploy-defaults.json` instead of hard-coding them. **Acceptance:** `deploy_default` reads `pagesOrigin` / `appBasePath` with `python3 -I`; an environment variable still overrides; a missing file, invalid JSON or missing key dies with a clear message; tested in `deploy/selfhost/tests/scripts.test.sh` (113 passed). **Complete** — PR #32 (`f39e060`)
- [x] **UX-SESS-01**: "Remember me" and session lengths are opt-in, defaults unchanged. **Acceptance:** Terraform variables `remember_me` (default false), `sso_session_idle_timeout` (30m), `sso_session_max_lifespan` (10h), `sso_session_idle_timeout_remember_me`, `sso_session_max_lifespan_remember_me`, format `<n>s|m|h` (30 days = `720h`, 90 days = `2160h`), plan-time validations and a production cap of `2160h`; wired through `keycloak-apply.sh` as `REMEMBER_ME`, `SSO_SESSION_IDLE_TIMEOUT`, `SSO_SESSION_MAX_LIFESPAN`, `SSO_SESSION_IDLE_REMEMBER_ME`, `SSO_SESSION_MAX_REMEMBER_ME`; `docs/SELF-HOSTING.md` "Keeping people signed in" states the trade-off and recommends `REMEMBER_ME=true`, `720h` idle, `2160h` max; the login theme already renders the checkbox when `realm.rememberMe`. Tests: `terraform/keycloak/tests/sessions.tftest.hcl` (13 runs; `terraform test` 45 passed), `scripts.test.sh`. **Complete** — PR #32 (`babb1d2`, `f39e060`). Whether to turn it on is the owner's decision (off by default); not tried on a real Keycloak
- [x] **UX-KC-05**: The login theme's ES module imports are versioned. **Acceptance:** `passkey-device.js` and `passkey-webauthn.js`, imported by `passkey-first.js`, are mapped to `?v=` URLs through the existing inline import map in `template.ftl`, one entry per module in the new theme property `jpModules` (keys are absolute URLs); `asset-version.mjs` gained `--root`; `tests/e2e/idp-theme-cache.spec.ts` asserts statically that the imported set equals `jpModules` and renders the template to show that editing an imported file changes the requested URL (proven to fail without the fix). **Complete** — PR #32 (`d2efb61`). Browsers without import map support (Safari/iOS before 16.4, Chrome before 89, Firefox before 108; Chrome on iPhone follows iOS) use the unversioned URLs: nothing breaks, the stale-cache risk remains only for a future edit of those two files. Not verified: real older WebKit; the FreeMarker import-map block is evaluated by hand in the render test (real Keycloak rendering is covered by `idp-flow` in CI). Optional deploy-time layer (name unverified): `KC_SPI_THEME_STATIC_MAX_AGE` (seconds)
- [x] **UX-MOB-02**: Landscape editor, profile page, pin hint and navbar semantics. **Acceptance:** under `@media (max-height:500px) and (orientation: landscape)` the editor chrome is compact (content starts at 214 px instead of 277 px on 667x375), the site nav is not sticky and `<search-bar>` is hidden on the editor (trade-off: the editor has its own place search); `profile.html` header and sections are inset 16-24 px; the drop-a-pin hint follows the pointer (`frontend/src/pages/trip-edit/ui/pickHint.ts`: touch "Tap the map to drop the pin. Tap Cancel to stop." with a 44 px Cancel, fine pointer "Click the map ... Press Esc"); the Navbar is a real `<nav aria-label>` with `ul`/`li`/`a` and `aria-current` (`role=tab` removed). Tests: `frontend/tests/trip-edit-views.test.ts`, `frontend/tests/signup-entry-points.test.ts`, `tests/e2e/mobile-layout.spec.ts` (844x390 added, landscape editor, profile inset, profile dialog, touch pin hint). **Complete** — PR #32 (`9ec0973`, `68471a0`, `95e87be`). Gaps: the fine-pointer hint is only unit-tested; the touch pin-hint screenshot did not show the hint; no WebKit or Firefox
- [x] **UX-SEARCH-02**: Search deep links open the matched day and activity. **Acceptance:** a result opens the matched city, selects the day and focuses the activity (`flyTo`, popup after `moveend`, highlighted legend row, screen-reader announcement) through `frontend/src/modules/activityFocus.ts` and `focusTarget.ts`; `activityId` wins over name, the day disambiguates, an unknown day, activity or destination index falls back gracefully; the URL is never stripped (`history.replaceState` keeps `tripId` / `slug`; the stripping in `map.ts` for the demo is gone too); fixed a bug where markers were indexed by activity position when an earlier activity had no pin. Tests: `tests/e2e/trip-deeplink.spec.ts`, updated `search-scope.spec.ts`. **Complete** — PR #32 (`6799585`, `a5a4b26`)
- [x] **UX-TRIP-03**: Weather on the trip city view. **Acceptance:** `frontend/src/modules/tripWeather.ts` (icons shared with `widgets.ts` through `weatherIcons.ts`) shows the forecast from Open-Meteo (keyless; the CSP `connect-src` already allows `api.open-meteo.com`) only for destinations with their own coordinates; the forecast window is clipped to today..+14 days, at most 5 days, otherwise current conditions plus the next days with a reason; 8 s timeout; offline hides the widget and retries on `online`; an HTTP error or malformed answer shows "Weather unavailable right now." with `#trip-weather-retry`; 15-minute cache per ~1 km cell. Tests: `frontend/tests/trip-weather.test.ts` (66), `tests/e2e/trip-weather.spec.ts` (21), `tests/e2e/fixtures/mockOpenMeteo.ts`, additions to `mobileScreens`. **Complete** — PR #32 (`d686c95`). The news widget was NOT added (it depends on third-party CORS proxies). Known: the demo `WEATHER_CONDITIONS` lacks codes such as 80 and 96 (shown as "Variable"); the demo pages could later reuse `tripWeather`'s date-window logic

Decisions NOT taken (residual / product decisions, not requirements): external cover images stay blocked by the CSP `img-src` (allowing arbitrary https would weaken the CSP; host covers on the own server if wanted); Takayama option labels "1,2,3" need `activities.option_label` (product decision); news widget on the trip view; per-IP sign-up throttle (REG-06 stays Partial).

### Sessions, dead ends and trip validation — Phase 35 (PR #34)

- **SESS-01** (Complete, sandbox + local Keycloak 26.6.1): the Keycloak SSO session is the source of truth. Only a 400 on refresh, a verified cross-tab logout or a bfcache restore without a session clears local state; network/5xx never ends a session. Not verified: iOS Safari, Tailscale/LNA (hypothesis only)
- **UX-KC-06** (Complete): "You are already logged in" has Continue and Sign out; every client-less page links back to the app via generated `jpAppUrl`
- **TRIP-VAL-01** (Complete): the 422 on `POST /api/trips` was not reproduced; three client paths that produced it are fixed; `validation_issues` (path and message only) logged at info level

### Follow-ups from Phase 35 — Phase 36 (PR #35)

- **SESS-02** (Complete, fakes only): an API 401 revalidates once and retries once, then shows the session-ended notice; it never starts a login (G5)
- **INFRA-RT-01** (Complete in the repo; Unverified on the real realm): opt-in `revoke_refresh_token` / `refresh_token_max_reuse` (default off); `webauthn_discoverable_credential` flag (default off, needs Keycloak >= 26.7.0), provider constraint `>= 5.9.0`

### Real-stack validation and findings — Phase 37 (PR #36)

- **TEST-REAL-01** (Complete locally 11/11 twice; Unverified on Actions until the first `idp-flow` run): `tests/e2e/real-stack-journeys.spec.ts` on real Keycloak 26.6.1, backend and Postgres; mutation checks proved the session, 401 and cross-tab journeys fail when the behaviour is broken
- **SESS-03** (Complete): no automatic Keycloak navigation (passkey/OTP campaigns) after a failed account load
- **TRIP-LIST-01** (Complete): list endpoint summary, 3 queries regardless of trip count; frontend reads counts and route from it
- **UX-MOB-03** (Complete; editor overflow Unverified): long identity truncated in the navbar and greeting, wrapped on the verify-email screen

### Real-stack coverage matrix and strict fakes (PR `<merge hash>`)

- **TEST-REAL-02** (Complete locally on the pinned Keycloak; Unverified on Actions): `tests/e2e/real-stack-sessions.spec.ts` (14 specs): sessions ended by the Keycloak admin API (one of two devices, disabled and deleted user, idle and maximum lifetime), expired token during a write, offline, two tabs, clock skew, remember me
- **TEST-REAL-03** (Complete locally; Unverified on Actions): `tests/e2e/real-stack-account.spec.ts` (6 specs): profile passkeys, password change with a mailed code, account recovery of a never-verified account (RI-01), e-mail change ping-pong (ID-D01, pinned as a known gap)
- **TEST-REAL-04** (Complete locally; Unverified on Actions): `tests/e2e/real-stack-trips.spec.ts` (4 specs): authorization between users, public links, share/unshare, trip delete; `fixtures/realStackApp.ts` shared helpers
- **TEST-REAL-05** (Complete locally; Unverified on Actions): `docs/design/REAL-STACK-COVERAGE.md` (use cases x session states), `scripts/ci/local-real-stack.sh` and `scripts/ci/mail-sink.mjs` (Docker-free stack), the real-stack block of `keycloak-flow.yml` with rate-limit resets, and strict fakes: a request the fake API or fake IdP does not model answers `599 mock_unmodelled` (`tests/e2e/fixtures/unmodelled.ts`, `tests/e2e/fake-strictness.spec.ts`); every mocked spec that used to hit an unmodelled route now has the route modelled
- **TEST-REAL-06** (Todo): close the remaining gaps ranked in section 8 of `docs/design/REAL-STACK-COVERAGE.md` (use case x session state cells still covered by mocks only or not at all); Firefox for the real-stack specs needs a CDP-free virtual authenticator
- **CLOCK-SKEW-01** (Open): `real-stack-sessions` 12a (device clock 10 minutes ahead) is `test.fixme`. On the CI stack the measured token lived 5 s although the realm was patched to 300 s first, so 'no renewal' cannot be judged. Find where the 5 s comes from (client-level `access.token.lifespan`? the realm PUT not applying?), then un-fixme. Evidence: renewals at +949/+976/+1251/+1463/+1614/+1656 ms, all 200, no call refused.
- **BUG-DASH-XTAB** (Complete; Unverified on Actions until the first `idp-flow` run): the dashboard reloads when another tab signs in after a sign-out in this one (it kept showing the signed-out state); found by `real-stack-sessions` and fixed in `b81d63e`

**Open items found by the real-stack specs (not fixed here; details in section 7 of `docs/design/REAL-STACK-COVERAGE.md`):**

- **F1** (Open): after the Keycloak account is deleted and the person signs up again with the same address, the app answers `409 email_conflict` to every call and the dashboard says "We couldn't load your trips" forever; needs a product decision (who resolves it, with what proof) and an honest message (pinned by `real-stack-sessions:3`)
- **F2** (Open): after the session ended the editor keeps the typed text, but Sign in is a full-page trip to Keycloak and the unsaved draft is lost; keep a draft across the login (pinned by `real-stack-sessions:7`)
- **F5 / ID-D01** (Open): a token issued before an e-mail change (A to B) that arrives after the newer one puts A back in `users.email`; the audit asks for a versioned attribute (pinned as a known gap by `real-stack-account:5`)
- **F7 / ID-D05** (Open): the "register another passkey first" rule is only the page; a direct `kc_action=delete_credential` removes the last passkey of a passkey-only account (pinned by `real-stack-account:1`)
- **F8 / ID-D06** (Open): unsharing and sharing again republishes the same `public_slug`, so a link cannot be revoked; product decision pause versus revoke (pinned by `real-stack-trips:2`)

- **TEST-FIDELITY-01** (Complete locally; Unverified on Actions, PR #37): contract tests pin the e2e fakes (Keycloak, backend, Open-Meteo, theme snapshots) to the real services so a drifting fake fails CI

## Future Requirements (Deferred)

From STATE.md deferred items and v3.1 closing notes — not in v3.2 roadmap.

### Deployment

- **DEPLOY-01**: Production deployment live with public URLs — unblocked by INFRA-03; the self-hosted route (PROD-01) is now the primary candidate, Cloudflare Workers + Neon + Railway remains possible
- **DEPLOY-02**: Deployment runbook documenting how to bring up all three services locally and in production — the self-hosted path is covered by `docs/SELF-HOSTING.md`; the Cloudflare/Railway path is still open
- **DEPLOY-03**: Real-auth E2E in CI (Keycloak running in CI; `SKIP_REAL_AUTH` removed from pipeline) — partly addressed by QA-01 (IdP specs only; `SKIP_REAL_AUTH` stays for the rest)

### Features

- **FEAT-01**: Landing demo experience — Japan trip showcased without requiring login
- **FEAT-02**: Passkey rename (`PUT credentials/{id}/label`)
- **FEAT-03**: `webAuthnPolicyPasswordlessRpId` set to Railway prod hostname before any prod passkey registration

### Email and OTP experience — Phase 38 (owner request 2026-10-14)

- **MAIL-01** (Complete, PR #38 `e2aa641`; Gmail path not yet exercised on the server): Keycloak and the backend send every e-mail from one dedicated sender (From and display name configured once in `deploy/selfhost/.env`, used by both). Decision record: a free own domain is not realistic for deliverability (SPF/DKIM need DNS control; free subdomains are often blocked), so start with a dedicated Gmail account plus app password (works with the existing SMTP settings; Gmail rewrites From to the account address) and move to an own domain (about US$10/year) with Resend/Brevo later (SPF/DKIM/DMARC). **Acceptance:** one place to set the sender, a test-mail script, `status.sh` reports whether SMTP is configured (never the secret), docs updated
- **MAIL-02**: Custom e-mail templates in the web's look for every Keycloak e-mail (verification with code, execute actions, password reset, others) and the backend OTP e-mail: table layout, inline CSS, light and dark, preheader, Spanish and English, plain-text part. **Acceptance:** preview render script (light/dark, 375/600 px), tests that no external CSS or scripts are used and user data is escaped
- **PWD-OTP-01**: A proactive password change (profile "Change password" and the password-backup card) requires an OTP sent to the account's mailbox. **Acceptance:** enforced on the server (not only in the UI), rate limits and attempt caps as the recovery flow, residual bypass (Keycloak `kc_action=UPDATE_PASSWORD` for an authenticated session) documented and, if feasible, closed
- **OTP-UX-01**: Make the OTP easy to copy and fill. Research with verified vs unverified findings in `docs/design/OTP-ERGONOMICS.md`: Gmail "Copy code" card (no official requirements; observed on bank/shop mail), Apple one-time-code detection is documented for SMS and websites (`autocomplete=one-time-code`), not for e-mail; IETF `One-Time-Code` header (Apple draft, expired June 2024, treat as hypothesis to test); Gmail schema.org markup needs registration with Google, DKIM/SPF, static sender and sustained volume (out of scope for the PoC). Implement the low-risk parts: code first in the subject, code alone on its own line in text and HTML, large monospace, input attributes (`autocomplete=one-time-code`, `inputmode=numeric`, `pattern`, `enterkeyhint`), paste and auto-submit. Done in PR #41
- **PWD-OTP-02a**: `kc_action=UPDATE_PASSWORD` asks for a new sign-in when the last one is older than 120 seconds (`max_auth_age` on the required action, Terraform `password_change_max_auth_age`, `.env` `PASSWORD_CHANGE_MAX_AUTH_AGE`). **Acceptance:** terraform tests for default, 0 and out-of-range values; on a real Keycloak the config reads back as 120 and, with 1 s and a sign-in a few seconds old, the sign-in page comes back before the password page (`e2e/idp-reauth.spec.ts`). Re-authentication is password or passkey, not the e-mail code: PWD-OTP-02b (custom required action that also needs the OTP) stays open

### Map interaction — Phase 39 (owner request 2026-10-14)

- **MAP-GESTURE-01**: Maps must not hijack page scrolling: scrolling down the page currently zooms or pans the maps. Cooperative gestures on every Leaflet map through one shared helper: plain wheel scrolls the page (Ctrl/Cmd + wheel zooms, with a localised hint), one finger scrolls the page and two fingers move/zoom the map, visible +/- buttons (44 px on touch) and keyboard as the single-pointer alternatives (WCAG 2.5.1), drop-a-pin keeps working. Design and the evaluated alternatives (Leaflet.GestureHandling plugin, click-to-activate overlay) in `docs/design/MAP-INTERACTION.md`. Complete (PR #40; verified on Chromium, WebKit, mobile and mobile-webkit; not on real touch devices or trackpads)

### Robustness and recovery follow-ups — Phase 40 (PR #40)

- **SESS-04** (Complete, fakes only): G7 load-time `prompt=none` recovery for browsers that block the silent-check iframe: one attempt per tab session, only with a fresh hint on dashboard/profile/index, never offline, after Sign out, on demo pages or during the Sign up probe; in-place return-to. Real Safari/ITP unverified
- **E2E-04** (Complete): the four WebKit session specs and the recovery and cross-tab logout specs run on WebKit through a real local stub IdP on port 8080 instead of Playwright route interception (which loses requests after a top-level round trip)
- **BACKEND-RACE-01** (Complete): two lock-order deadlocks (SQLSTATE 40P01) in the trip DELETE race returned 500; writes now retry up to 3 times (`withConcurrencyRetry`) and a surviving deadlock maps to 409 `concurrent_update`; the BIZ-07 property test gets a 90 s budget (it timed out under load, not a model bug)
- **UX-MOB-04** (Closed, not reproduced): the 23 px editor overflow at 390 px did not reproduce on real stack in Chromium, iPhone descriptor and WebKit; the unproven CSS was removed and a permanent no-exclusions side-scroll guard with an element report stays (`tests/e2e/fixtures/sideScroll.ts`)

### Trip deletion — Phase 42 (owner request 2026-10-15)

- **TRIP-DEL-01**: The owner can delete a trip from the trip editor. A separated "Danger zone" on step 1 (existing trips only; the API answers 404 for anyone else's trip, so the control is owner-only by construction and no collaborator role exists) opens an accessible confirmation dialog (`alertdialog`, focus on Cancel, Escape/Cancel close, focus returns to the opener) that names the trip and what is lost (destinations, days with plans, places) and has a filled destructive confirm button, disabled while the request runs so a double click sends one `DELETE /api/trips/:id`. On success the editor goes to `dashboard.html` (`location.replace`, no unsaved-changes prompt), which fetches the list fresh and shows a one-shot "Trip ... was deleted" toast. Errors stay in the dialog and never leave it stuck: 401 (the API client's session notice, no redirect), 403/404 (already deleted or not yours), 409 `concurrent_update` (retry), 429, network failure. **Acceptance:** `fe/delete-trip-dialog.test.ts` (18) and `e2e/trip-delete.spec.ts` (17 tests) on chromium, mobile and mobile-android; 44 px targets and no side scroll at 390 px. Dashboard card overflow menu deliberately not added (cards are links; one entry point). Unverified: WebKit engines and real devices
- **OWNER-ADMIN-01**: The owner has a Keycloak admin-console account that can run any action on every realm, managed by Terraform and reachable only through the loopback port over the server's Tailscale (SSH tunnel to `127.0.0.1:28081`; Caddy never proxies `/auth/admin` or the master realm). `OWNER_ADMIN_USERNAME` / `OWNER_ADMIN_PASSWORD` (empty = none) in `deploy/selfhost/.env.example` reach Terraform as `owner_admin_username` (tfvars) and `TF_VAR_owner_admin_password` (environment only); `keycloak_user.owner_admin` lives in the MASTER realm with master's realm role `admin` (composite over every realm), `temporary = false`, e-mail verified, no required actions, `exhaustive = false`. Both or neither; username `^[a-z0-9][a-z0-9._-]{2,63}$` and never `admin`; password 14+ characters, not containing the username, not `KC_ADMIN_PASSWORD`. The state (initial password inside) is forced to 700/600; the bootstrap `admin` is NOT disabled automatically because `keycloak-apply.sh` logs in with it (manual step documented). Replaces the realm-level `admin_username`/`admin_password` variant (could not open the master console). **Acceptance:** `terraform/keycloak/tests/owner-admin.tftest.hcl`, `deploy/selfhost/tests/scripts.test.sh`, `e2e/idp-config.spec.ts`; docs/SELF-HOSTING.md "Admin console". Unverified: a real apply against a live Keycloak (first login, no profile prompt)
- **REG-08**: Open sign-up (`REGISTRATION_ENABLED=true`) is validated WITHOUT reCAPTCHA. Nothing requires captcha keys (`require_recaptcha` is false and unset by the kit); the compensating controls are listed in docs/SELF-HOSTING.md "Open sign-up" (passkey or mailed-code password, 403 `email_not_verified`, per-address sign-up throttle, per-user/IP/address code limits, hourly purge of never-verified accounts, brute force <= 10 enforced by the plan, recovery client). The stale comments claiming a plan guard requires reCAPTCHA were corrected. **Acceptance:** `guards.tftest.hcl` `production_registration_on_without_recaptcha_plans`, shell tests "sign-up without reCAPTCHA", `stack-e2e.sh register` (no captcha widget), owner checklist in the docs. Default stays off

### Passkey sign-in — Phase 42

- **PASSKEY-LAST-01**: With several passkeys on one device the login prompt asks for the one used last instead of listing every provider's passkeys. The credential id (and transports) of the last passkey sign-in or enrolment is kept in `localStorage` on the Keycloak origin (`jp.passkey.last.<realm>`, versioned, 180 days, try/catch, cleared by "Use another account" and by a rejected answer); the page's own passkey prompts send `allowCredentials` with that one id; one failed try, then the plain discoverable request (no loop, cancel keeps the user on the page); an answer without a user handle is retried once without `allowCredentials`; autofill and Keycloak's username-first credential step are untouched. **Acceptance:** unit tests of `passkey-last.js`; on a real Keycloak 26.6.1 with a Chromium virtual authenticator the second sign-in sends exactly that id and is accepted, a missing credential falls back once (`e2e/idp-passkey-last.spec.ts`). Research with verified vs unverified findings in `docs/design/PASSKEY-CHOOSER.md`. **Not verified:** that Chrome, Safari or Firefox on real devices skip their chooser; `hints` and the Signal API were researched and not used; Terraform unchanged
- **AUTOFILL-01**: Browser and password-manager autofill follow best practice on every sign-in, recovery, verification and code field, in the Keycloak theme and in the app: passkey autofill (`autocomplete="username webauthn"`, conditional request after `isConditionalMediationAvailable()`, aborted before any modal request), `username` / `current-password` / `new-password`, `one-time-code` with `inputmode=numeric`, `passwordrules` on new-password fields, the account repeated (hidden, never submitted) in the password step and in the new-password forms, no `autocomplete="off"` on credential fields. **Acceptance:** static and mocked tests listed in `docs/design/PASSKEY-SIGNAL.md` (audit table). **Not verified:** password managers and conditional UI on real Safari/iOS, Firefox and Android
- **PASSKEY-SIGNAL-01**: When Keycloak answers that it does not know the passkey this tab just posted (`webauthn-error-user-not-found`), the login page calls `PublicKeyCredential.signalUnknownCredential({rpId, credentialId})` so the device may drop it: feature-detected, try/catch, fire and forget, once per post, never blocks sign-in. **Acceptance:** unit tests with stubs (called with the posted id; not called without the API; errors swallowed) and the real script on the captured pages. **Not built:** `signalAllAcceptedCredentials` (the app origin cannot claim the Keycloak rpId; the Account API id encoding is unverified; a wrong list hides valid passkeys); proposal in `docs/design/PASSKEY-SIGNAL.md`. **Not verified:** live Keycloak message text on this path, and any real device's reaction

### Session audit — Phase 43 (owner request 2026-10-15)

Audit in `docs/design/SESSION-AUDIT.md` (41 requirements against RFC 6749/9700/7636/7009/6750/9110, the OAuth browser-based-apps draft, OIDC Core/Logout/Session, OWASP ASVS 5.0 and cheat sheets; live probes on Keycloak 26.6.1). No Critical findings. Fixed in the audit PR: `WWW-Authenticate: Bearer` on 401, 5 s JWKS timeout, unknown `crit` header rejected, service worker ignores requests with `Authorization`. Open items:

- **SESS-AUDIT-01** [Complete: rotation on by default in Terraform and the self-host kit, `e2e/idp-session-hardening.spec.ts` on real Keycloak. Keycloak 26.6.1 counts reuse only for the most recently used token, so interleaved replay is weaker than assumed (SESSION-MANAGEMENT.md)] (High): refresh-token rotation is off by default in Terraform (`revoke_refresh_token`); the owner's server already runs it on. Make it the default and exercise it in CI
- **SESS-AUDIT-02** [Complete: SPA client has no optional scopes, spec shows `invalid_scope` for `offline_access`] (Medium): the SPA client can request `offline_access` (a 30-day offline token outliving the 10 h SSO max); remove it from optional scopes
- **SESS-AUDIT-03** [Complete: recovery ends every session, verified accounts included; real recovery spec] (Medium): account recovery does not end the existing sessions of a verified account (`backend/src/auth/keycloak-admin.ts`), unlike the signed-in password change
- **SESS-AUDIT-04** [Accepted and documented (SESSION-AUDIT.md §7)] (Medium): the API accepts an access token for up to 5 minutes after logout (stateless verification); accept and document, or check `sid` liveness on sensitive endpoints
- **SESS-AUDIT-05** [Complete: `script-src` is `'self'` plus a hash of the one inline script, build fails on inline handlers, `csp.spec.ts` loads all 14 built pages under enforcement; `frame-ancestors` stays a documented Pages limitation; open: `csp.spec.ts` does not run on WebKit, where the Open-Meteo stub is not applied (widget shows 16 instead of 12), cause undiagnosed] (Medium): the SPA CSP is a `<meta>` tag with `'unsafe-inline'` scripts and no `frame-ancestors` (GitHub Pages sends no headers)
- **SESS-AUDIT-06** [Accepted risk under "no untrusted JS under manudubo.github.io" (SESSION-AUDIT.md §7)] (Medium): the `manudubo.github.io` origin is shared with every Pages site of the account
- **SESS-AUDIT-07** [Not required: the mailbox OTP is the re-authentication (SESSION-AUDIT.md §7)] (Low): require a recent `auth_time` for password change
- **SESS-AUDIT-08** [Complete: Keycloak does not enforce `exp` of `id_token_hint` (302, session ended), no code change; real spec] (Low): logout with an expired `id_token_hint`; revoke the refresh token on logout
- **SESS-AUDIT-09** [Complete with deviation: per-account localStorage cleared on logout, `pnk_<sub>` gets Path and Secure but is kept (it throttles the once-per-device passkey nudge)] (Low): clear per-user client storage on logout; `Secure` and `Path` on the `pnk_<sub>` cookie
- **SESS-AUDIT-10** (Low): rate limit in front of Keycloak login and registration (see REG-06)
- **SESS-AUDIT-11** (Low): session list and concurrent-session policy in the UI
- **SESS-AUDIT-12** [Complete: three drifts fixed in SESSION-MANAGEMENT.md] (Info): `SESSION-MANAGEMENT.md` drifted from the code in three places
- **SESS-AUDIT-13** [Complete: Bearer scheme case-insensitive, exactly one space required] (Info): case-insensitive `Bearer` scheme
- **SESS-AUDIT-14** (Info): run the unverified checks in section 5 of the audit

- **RI-01** (done): per-user security epoch (`users.tokens_valid_after`, migration 0013); recovery sets it before marking the address verified, older access tokens get 401 `token_revoked`. Residual: a token minted in the same second as the recovery is accepted
- **IAM-B05** (done): `exp <= now` is expired, payload shape checked first

### Registration gaps — Phase 43

- **REG-06** (Complete, residual noted): per-IP sign-up throttle. Caddy `forward_auth` on `POST /auth/realms/*/login-actions/registration` asks the backend `/internal/signup-gate` (not under `/api`, never published); over the limit Caddy answers 429 with `Retry-After`. `SIGNUP_THROTTLE_LIMIT` (default 10, 0 = off) per `SIGNUP_THROTTLE_WINDOW_MIN` (default 15), IPv6 per /64; a forged leftmost `X-Forwarded-For` buys nothing. Residual: botnets and many addresses, other Keycloak forms, real Funnel client IP unverified until the phone check in `docs/SELF-HOSTING.md`, real reCAPTCHA keys not validated
- **REG-07** (Complete): expired code, UI double submit and two simultaneous confirms of one code on the real stack (`e2e/registration-verify-edge.spec.ts`); the extended Keycloak flow job concluded green on Actions (main runs `f914254`, `eb312e5`)
- **QA-01** (Complete, informational job): same Actions evidence, both browsers in the `idp-flow` step
- **REG-01** (Unverified, narrowed): a real passkey on the real `.ts.net` relying party id on a phone (human checklist in `docs/SELF-HOSTING.md`); WebKit not tried

### Codex audit triage — Phase 44 (owner request 2026-10-15)

An independent audit by Codex is on main under `docs/audits/` (13 reports, README with scope and limits). The lead re-checked the main claims against the code before accepting them; none is taken on trust. Owner decisions on the open session-audit points: the 5-minute access-token window after logout is accepted and documented; `'unsafe-inline'` scripts are removed from the SPA CSP (frame-ancestors stays a documented Pages limitation); the shared github.io origin is an accepted risk under the rule "no untrusted JS under manudubo.github.io" (other repositories of the account could not be enumerated from this session); `auth_time` is not required for password change (the mailbox OTP is the re-authentication). Status: C = confirmed in code by the lead, A = assigned to an agent, D = deferred.

- **IAM-B01 / ID-D02** (C, done: a real address change clears `email_verified_at` and pending OTPs): changing the e-mail keeps `email_verified_at` and pending OTPs (`backend/src/db/queries/users.ts` `refreshProfile`). Fix: clear both on change
- **IAM-B02** (C, A): recovery of a verified account ends no sessions (`backend/src/auth/keycloak-admin.ts`); same as SESS-AUDIT-03
- **IAM-B05** (C, A): `exp == now` accepted (`backend/src/auth/keycloak.ts`, RFC 7519 4.1.4)
- **IAM-B03 / ID-D01 / IAM-B04 / ID-D04 / ID-D03** (D): OTP binding to address and session, stale token reverting the e-mail, login OTP is not step-up, no freshness requirement, disabled users keep a JWT up to 5 min — covered by the owner decisions above or by IAM-B01; revisit with a product decision on assurance levels
- **IAM-KC-01** (A): refresh rotation default (SESS-AUDIT-01). **IAM-KC-02** (D): `travelmap-recovery` has realm-management `manage-users`; evaluate fine-grained admin permissions in the Keycloak upgrade study. **IAM-KC-05 / KC-EVENTS-01** (A): credential-change events. **IAM-KC-06 / IAM-KC-07** (D): IdP CSP and scope breadth, check during the upgrade study
- **OPS-01..04** (done in code and docs, restore round trip against real Postgres not run: `deploy/selfhost/scripts/realpg.sh`; 275 script checks with a stateful fake docker): restore deletes its own source when rotation removes it (`deploy/selfhost/scripts/restore.sh` + `backup.sh`, confirmed), drill does not restore Keycloak, rclone missing is a warning, two dumps are not one snapshot (docs)
- **OPS-05** (done; merge `<merge hash>`; run against a fake local stack only, not the real server): `deploy/selfhost/scripts/smoke.sh`, a read-only end-to-end check of the live site (API ready, every `LOGIN_REDIRECT_PAGES` entry accepted by Keycloak and unregistered redirects refused, issuer, language, sign-up state, admin/master not public, 401 on protected paths, security headers, CORS, optional sign-in with `SMOKE_USERNAME`/`SMOKE_PASSWORD`), run at the end of `update.sh` (fatal, no rollback) and `deploy.sh` (warning). Docs: `docs/SELF-HOSTING.md` "Smoke test".
- **FE-01 / FE-02** (A): CSP inline scripts, frame-ancestors limitation. **FE-03 / IR-01 / IR-02** (done in code: activation deletes only `japan-trip-*` caches and the hashed JS/CSS are part of the install, a failed one rejects it; open: coordination between releases, keeping the old chunks for open tabs): SW cache deletion of foreign caches (confirmed, `frontend/public/sw.js` lines 71-75), partial installs. **UX-01 / UX-02 / AQ-02** (done in code: `modalFocus.ts` for the create-trip dialog, `mapLoadError.ts` with retry for the lazy map chunk, `passwordRules.ts` aligned with the backend policy and pinned by `password-policy-contract.test.ts`; open: static map imports on trip and editor pages): create-trip dialog focus and Escape, lazy map failure, password checklist vs policy. **IR-05 / AQ-03** (partly done: `boundedFetch` bounds weather, news proxies and geocoder with one time budget, fake-timer tests; open: cancel on unmount)
- **CI-01 / CI-02 / CI-03 / dependencies** (done: `deploy-frontend.yml` split into `secrets-scan`, `build` (`contents: read`) and `deploy` (only job with `pages: write` / `id-token: write`, no repository code), `.github/dependabot.yml` (npm, actions, docker, compose; weekly, grouped, capped, no auto-merge), DOMPurify 3.4.17, Hono 4.13.13, @hono/node-server 1.19.17, `@hono/node-server` and `pg` in backend `dependencies`, pinned by `workflows.test.ts` and `supply-chain.test.ts`; residual: possible duplicate Dependabot PRs for workspace roots, `ARG KC_IMAGE` may not be resolved by Dependabot (Keycloak upgrades follow the runbook); original wording: split build and deploy privileges in `deploy-frontend.yml`, make the secrets scan a deploy gate, dependabot, DOMPurify and Hono advisories, backend runtime packages declared as devDependencies
- **TA-01** (A): the generic API mock answers 200 for unmodelled routes; make it fail loudly. **TA-02..04** (D)
- **AQ-01 / AQ-04 / AQ-05 / AQ-06 / AQ-07 / AQ-08 / DP-01..05 / IR-03 / IR-04 / IR-06 / UX-03..05 / ID-D05 / ID-D06** (D): idempotent create after a lost response, DTO types, circular runtime import, quotas and pagination, public DTO allowlist, Drizzle index drift, release compatibility matrix, geocoder byte limit, dashboard waiting for the profile, republish reusing the old link (product decision)
- **GitHub repository settings** (owner action): `main` has no branch protection or ruleset, secret scanning, push protection and Dependabot security updates are disabled (reported by the audit through the API; not changed by the lead)

### Security notices — Phase 43

- **PWD-NOTIFY-01** (Complete locally): after a successful `POST /api/auth/password-change/confirm` and `/recovery/confirm` the account gets a branded es/en notice (UTC and human time, whether the other sessions were really ended, recover link, advice). Background send, never blocks or fails the change, audit lines without addresses, origin only when `TRUSTED_PROXY_HOPS>0` (IP masked, nothing stored). Bounded by the OTP flow (5 parallel confirms give 1 change and 1 mail)
- **PWD-NOTIFY-02** (Complete, design): exactly one mail per change: the admin API used by the backend raises no user event; Keycloak's own `UpdatePassword` raises both `UPDATE_PASSWORD` and `UPDATE_CREDENTIAL`, so only `UPDATE_CREDENTIAL,REMOVE_CREDENTIAL` are mailed (server option `include-events`; the realm's `enabled_event_types` does not filter listeners, without the option every `LOGIN_ERROR` would be mailed)
- **KC-EVENTS-01** (Complete locally, CI unverified): `keycloak_realm_events` through `security_notice_emails` (module default off, self-host `SECURITY_NOTICE_EMAILS` default on); nothing stored by default, opt-in storage of the two credential event types with retention (default 90 days); admin events always off; only verified addresses are mailed. Verified on a real Keycloak 26.6.1 with a local SMTP sink (`e2e/idp-security-notices.spec.ts`, chromium 6/6, firefox 4 + 1 fixme)
- **KC-I18N-01** (Complete in code, owner decision 2026-10-16: follow the browser language, English when it is absent or unsupported, no language picker; realm `internationalization` en/es default en, picker removed from the login theme, the frontend deliberately sends no `ui_locales` (`docs/design/I18N.md`), 22 live tests on real Keycloak 26.6.1 + Mailpit in `idp-i18n.spec.ts` plus `idp-i18n-static.spec.ts` and `i18n.tftest.hcl`; open: first run on 26.8.1 in CI, whether the registration page language is stored on new accounts, the owner applies it with `keycloak-apply.sh` and a Keycloak image restart): realm internationalization was off, so every Keycloak mail was English

### UI standards — Phase 47 (owner request 2026-10-21)

- **UI-STD-01** (Complete locally): square corners everywhere. The site's rule is `--jp-radius: 0` and NO component may have a rounded border: cards, pills, buttons, inputs, avatars, spinners, swatches, status dots, Leaflet's own controls, attribution, popups and tooltips, the Keycloak login theme and the e-mail templates. Circular things that were round "by function" (spinner, colour swatch, save dot) are square too: the owner's rule wins over convention. A new UI element uses `var(--jp-radius)` or nothing. Guard: `frontend/tests/ui-square-corners.test.ts` (sources: CSS, TS, HTML, FTL; also asserts the Leaflet vendor corners are overridden in `main.css`) and the computed-style check in `tests/e2e/ui-visual-rules.spec.ts`.
- **UI-STD-02** (Complete locally): no emojis anywhere on the web. Pictographic characters (Unicode `Extended_Pictographic`, emoji presentation, keycaps, VS16) are replaced by inline SVG icons (24 viewBox, `stroke="currentColor"`) or plain words; typographic arrows and dashes in prose are fine, comments may use them. State is never carried by a glyph or colour alone (the password checklist keeps its visually hidden "(met)" / "(not met)"). Guard: `frontend/tests/ui-no-emoji.test.ts` (tiny justified allowlist) and the rendered-text check in `tests/e2e/ui-visual-rules.spec.ts`. Open: the route-view edit-days button still carries a pencil emoji until the route-view rework lands (allowlisted, one entry).
- **UX-HOME-01** (Complete locally, chromium; merge `<merge hash>`): the explicit Home action always reaches the landing for a signed-in user, also when the session was found by the load-time `prompt=none` round trip (iframe blocked: private windows, Safari ITP). Root cause: the landing read `?home` once at page load, but that round trip returns to the bare registered page and auth restores the marker with `history.replaceState` just before answering. Now read at the answer (`landing.ts`); marker constants in `auth/homeIntent.ts`; the empty dashboard's demo link carries `?home`. Rule (SESSION-MANAGEMENT.md G9): bare site URL or bare `index.html` while signed in goes to the dashboard, `?home` is the landing. Tests: `fe/auth-status-ui.test.ts`, `e2e/home-session-recovery.spec.ts` (8). Open: `tripDetail.ts` "Back to home" still links the bare `index.html` (another owner's file). Not confirmed on a real private window or real Keycloak
- **UX-SESS-02** (Complete locally, chromium; merge `<merge hash>`): the "Checking sign-in" notice appears only after `AUTH_PENDING_DELAY_MS` (700 ms) of a still-pending check; the dashboard draws trip-card placeholders from a fresh session hint (rendering hint only: no account data, no API call before the answer); one keycloak init per document (tested); the cross-tab `BroadcastChannel` closes on `pagehide` and reopens on a restoring `pageshow` (bfcache). Why the check exists at all: SESSION-MANAGEMENT.md section 8. Tests: `fe/dashboard-auth-pending.test.ts` (11), `fe/auth-single-check.test.ts` (3), `fe/auth-cross-tab.test.ts` (+2), `e2e/session-checking-notice.spec.ts` (5, fake IdP with `authLatencyMs`). Not measured on a real network, real Safari or a real bfcache restore
- **ARCH-SESS-01** (Proposed, awaiting owner approval; merge `<merge hash>`): `docs/design/SESSION-ARCHITECTURE-DECISION.md` compares keeping multi-page (A), a single-page app for the authenticated area (B) and a same-origin BFF with an HttpOnly cookie (C), plus same-site hosting (A2). Recommendation: keep A, evaluate A2 on a real device if the redirect in blocking browsers keeps hurting; C needs leaving GitHub Pages. No migration implemented
- **UX-WIDGET-01** (Complete locally): the dashboard "today / next trip" widget and the trip page "Today in <city>" card use the same card as the trip cards (surface, 1px strong border, square, accent bar), centred, aligned with the trip grid gutter, no inline `style=`, trip and city names escaped, heading levels h1 then h2, 44px action on touch. Evidence: `docs/design/ui-validation-2026-10/` (before/after screenshots at 390 and 1280, light and dark) and `tests/e2e/ui-visual-rules.spec.ts`.

### Platform

- **INFRA-KC-UPGRADE-01** (code merged to 26.8.1 with the owner's go-ahead; the server upgrade is the runbook in `docs/SELF-HOSTING.md`, irreversible once the database migrates, rollback = restore the pre-upgrade dump; e-mail flows, the Docker build and STARTTLS are covered by CI only, see `docs/design/KEYCLOAK-UPGRADE.md` "Not verified"): Upgrade the Keycloak image from 26.6.1 to the latest stable (>= 26.7.0). Why: the `discoverable_credential` passkey setting (flag `WEBAUTHN_DISCOVERABLE_CREDENTIAL`) needs 26.7.0, and newer releases may bring features and fixes worth having (read the release notes first: security fixes, WebAuthn/passkey changes, the login/theme API, session handling). Scope: bump the pinned image in `keycloak/Dockerfile`, `deploy/selfhost/keycloak/Dockerfile` and `scripts/ci/keycloak-flow.sh` (and the tests that assert the version: `frontend/tests/workflows.test.ts`, `tests/e2e/idp-config.spec.ts`), re-run `idp-flow`, the real-stack journeys and contract specs, check the theme against the new base theme, take a backup before deploying, then optionally set `WEBAUTHN_DISCOVERABLE_CREDENTIAL=true`. Complete in PR #40 (one in-repo helper `modules/mapGestures.ts`, no plugin; chromium, webkit, mobile and mobile-webkit; real touch devices and trackpads unverified)

### E2E Quality (deferred from v3.1)

- **E2E-01**: OTP brute-force lockout: add `attackDetection.del` to `beforeEach` in OTP specs to reset KC lockout state between tests
- **E2E-02**: Per-recipient Mailpit isolation (`search?query=to:...`) to support parallel OTP tests
- **E2E-03**: Playwright `webkit` project in CI (Safari/iOS engine; the sandbox has no WebKit, so this is the main mobile coverage gap). Scope: login, create trip, mobile layout. The virtual WebAuthn authenticator is Chromium-only, so passkey steps stay on Chromium. Added 2026-10-13 after evaluating `tester-army/e2e` (LLM agent steps, not adopted: tests here must be deterministic and spend no tokens). Implemented in PR #35 as projects `webkit` (65 tests) and `mobile-webkit` (57 tests) in job `e2e-webkit`; Unverified until the first CI run (the sandbox has no WebKit)

## Out of Scope

| Feature | Reason |
|---------|--------|
| Mobile native app | Web-only by design |
| Social features (likes, comments, trip following) | Not needed |
| AI/LLM trip suggestions | User builds itineraries manually |
| Trip marketplace / public discovery feed | Not a social platform |
| Payment or monetization | Free personal tool / portfolio project |
| Java KC SPIs | All KC customization via built-in flows + FreeMarker themes; re-evaluated in ANALISIS pass 6 — constraint confirmed |
| ROPC / username-password API auth in tests | PKCE only; passkey flows cannot use ROPC |
| Production deployment | Prerequisite (INFRA-03) is in v3.2; the self-hosting kit and hardening (PROD-01/02) make it deployable, but nothing is deployed yet |

## Traceability

Which phase covers which requirement, and how far it got. Evidence (commits, tests, docs) per ID is in `.planning/phases/TRACEABILITY.md`.

**Status vocabulary:** `Complete` = implemented and proven by tests or a recorded manual check. `Partial` = part of the acceptance criteria met. `Deferred` = consciously not done, reason recorded. `Unverified` = implemented, but a required verification (for example a run on GitHub Actions) has not happened.

| Requirement | Phase | Status | Notes |
|-------------|-------|--------|-------|
| SEC-01 | Phase 20 | Complete | Single Uint32 draw via crypto.getRandomValues; residual `% 1_000_000` bias ~0.02%, accepted by the Phase 20 criterion |
| SEC-02 | Phase 20 | Complete | renderList rebuilt with DOM APIs; weather/RSS hardened again in QA (e048732) |
| SEC-03 | Phase 20 | Complete | Sanitised at render (DOM APIs, http(s)-only links). The RSS relay through allorigins/corsproxy is unchanged (still referenced in `widgets.ts`); it is not covered by SEC-18, which now means Nominatim only |
| SEC-04 | Phase 20 | Complete | CSP meta built from resolved env (1b9ba1d); production build fails on bad/missing origins. `script-src` still has `unsafe-inline`; `frame-ancestors` needs an HTTP header |
| SEC-14 | Phase 20 | Complete | Cloudflare secret removed from Terraform; Worker never deployed so the `wrangler tail` check is moot |
| INFRA-01 | Phase 21 | Complete | Live CI gating UAT passed on push to main (3c147f6). Since 2fa0560 the e2e job is no longer `continue-on-error`, so it now also gates deploys |
| INFRA-02 | Phase 21 | Complete | test-backend job has a Postgres service; observed green on Actions (PR #23 head 2200c6e, and the push to main at ed49639) |
| INFRA-03 | Phase 21 | Complete | `wrangler deploy --dry-run` OK at every later verification |
| INFRA-04 | Phase 21 | Complete | wrangler pinned `^3.101.0`; deploy via `npm run deploy` |
| INFRA-05 | Phase 21 | Complete | bash /dev/tcp healthcheck |
| DEP-01 | Phase 21 | Complete | drizzle-orm ^0.45.2, dompurify ^3.4.12 |
| BUG-01 | Phase 22 | Complete |  |
| BUG-02 | Phase 22 | Complete |  |
| BUG-03 | Phase 22 | Complete |  |
| BUG-04 | Phase 22 | Complete | Refined by be3551f: only the `hotel_not_found` 404 maps to null |
| BUG-05 | Phase 22 | Complete |  |
| BUG-06 | Phase 22 | Complete |  |
| BUG-07 | Phase 22 | Complete |  |
| BUG-08 | Phase 22 | Complete | Keycloak is source of truth for name/email; SELECT-first path added in 5001faf |
| BUG-09 | Phase 22 | Complete |  |
| BUG-10 | Phase 22 | Complete |  |
| BUG-11 | Phase 22 | Complete |  |
| BUG-12 | Phase 22 | Complete |  |
| BUG-13 | Phase 22 | Complete |  |
| BUG-14 | Phase 22 | Complete |  |
| BUG-15 | Phase 22 | Complete |  |
| BUG-16 | Phase 22 | Complete | Cap made atomic in 6f7990f (migration 0009) |
| SEC-15 | Phase 23 | Complete |  |
| SEC-16 | Phase 23 | Complete | Cache name = content hash; navigations network-first; hardened in d439e21 |
| INFRA-06 | Phase 23 | Complete | Offline map tiles are intentionally not cached |
| DEP-02 | Phase 23 | Partial | 14 findings triaged, leaked local KC secret redacted at HEAD (history not rewritten). Rotation of the `japan-trip-worker` secret NOT verified (owner action) |
| DEP-03 | Phase 23 | Complete | security.yml (gitleaks, axe, Lighthouse) ran on Actions: `gitleaks` and `accessibility` success on PR #23 head 2200c6e and on the push to main (ed49639; the `Security & Accessibility Scans` run succeeded). It needed 2200c6e to triage two test-fixture hits by fingerprint in `.gitleaksignore`. Lighthouse LCP on a real network is still unmeasured |
| A11Y-01 | Phase 23 | Complete |  |
| A11Y-02 | Phase 23 | Complete | axe 0 violations on 7 pages, light and dark (local run, not on Actions) |
| A11Y-03 | Phase 23 | Complete |  |
| A11Y-04 | Phase 23 | Complete | Overlapping markers are spread in screen space (`frontend/src/modules/declutter.ts`, 8de5e7f). axe wcag2a/2aa/21a/21aa/22aa: 0 violations on 9 pages x light/dark x 375/1280; Lighthouse a11y tokyo 0.96 to 1.00. Evidence: `qa/A11Y-LCP-FOLLOWUP.md`; tests `declutter.test.ts`, `lcp-target-size.spec.ts`. Local run, not re-run on Actions |
| A11Y-05 | Phase 23 | Complete | Landing LCP 5415 ms to 1304 ms, Lighthouse performance 0.68 to 1.00 (sandbox, mobile emulation, median of 3). Tokyo LCP 2749 to 2261 ms (noisy; its LCP element is the tile-failure notice in the sandbox). Body opacity gate removed, hero served as AVIF/WebP/JPEG `image-set` with preloads, Leaflet lazy-loaded. Tests `lcp-budget.test.ts`, `lcp-target-size.spec.ts`. Real-network LCP on GitHub Pages not measured |
| ARCH-01 | Phase 24 | Complete |  |
| ARCH-02 | Phase 24 | Complete |  |
| ARCH-03 | Phase 24 | Complete | Matrix over all nested endpoints, DB snapshot asserted |
| ARCH-05 | Phase 24 | Complete | Delivered by BIZ-06/08/09 |
| ARCH-06 | Phase 24 | Complete | Real Postgres 16 via globalSetup; the Actions `postgres:16-alpine` service is now observed: `test-backend` success on 2200c6e and ed49639 |
| ARCH-07 | Phase 24 | Complete | Original 31 sleeps / 35 skips cleared. Later specs added 3 `waitForTimeout` and 6 `test.skip(` (idp-flow, idp-config, qa-sw, overview-map, qa-frontend). Specs needing a real Keycloak were typecheck-only |
| ARCH-08 | Phase 24 | Complete | Done with SEC-13 (Phase 26) |
| ARCH-09 | Phase 24 | Complete | `e2e` job success on PR #23 head 2200c6e and on the push to main (ed49639), after 2200c6e fixed the last expectation (`trip-edit.spec.ts`, zoom_level). It gates deploys, so it must stay green. Earlier local CI-mode runs: 144 passed / 41 fixme / 0 failed |
| M-01 | Phase 24 | Complete |  |
| M-02 | Phase 24 | Complete |  |
| M-09 | Phase 24 | Complete |  |
| PWA-01 | Phase 24 | Complete |  |
| DATA-01 | Phase 24 | Complete | Migration 0004 |
| DATA-02 | Phase 24 | Complete | Migration 0005 aborts if duplicate emails exist; `db:preflight` reports them first |
| DATA-03 | Phase 24 | Complete | Migration 0006 nulls BOTH coords of out-of-range rows before adding the CHECKs |
| BIZ-01 | Phase 25 | Complete | Optional labels are derived (A/B/C), not stored |
| BIZ-02 | Phase 25 | Complete |  |
| BIZ-03 | Phase 25 | Complete |  |
| BIZ-04 | Phase 25 | Complete |  |
| BIZ-05 | Phase 25 | Complete | Slider 1-19; a stored 20 shows as 19 |
| BIZ-06 | Phase 25 | Complete |  |
| BIZ-07 | Phase 25 | Complete | Done by migration 0008 DB triggers (Neon HTTP has no transactions), not route handlers; answers 422 `date_conflict` |
| BIZ-08 | Phase 25 | Complete |  |
| BIZ-09 | Phase 25 | Complete |  |
| BIZ-10 | Phase 25 | Complete |  |
| BIZ-11 | Phase 25 | Complete | Tested across 13 time zones |
| SEC-05 | Phase 26 | Complete | 60 s cooldown per isolate |
| SEC-06 | Phase 26 | Complete |  |
| SEC-07 | Phase 26 | Complete | Attempts atomic (7e5d975); issuance atomic via `otp_issue()` (6f7990f, migration 0009) |
| SEC-08 | Phase 26 | Complete |  |
| SEC-09 | Phase 26 | Complete |  |
| SEC-10 | Phase 26 | Complete |  |
| SEC-11 | Phase 26 | Complete | The prod Keycloak image has no theme (Dockerfile never copies themes/), so the fix only applies where the theme is mounted |
| SEC-12 | Phase 26 | Complete | Verified on live KC 26.6.1 in the sandbox; not run in CI (S3) |
| SEC-13 | Phase 26 | Complete | apply-local-settings.sh and realm-export.json deleted |
| SEC-17 | Phase 26 | Partial | The `production` Keycloak profile now refuses any plan with `ssl_required != all` (precondition in `terraform/keycloak/main.tf`). Realm dumps show `sslRequired=all` on a TLS Keycloak under `/auth` and on the self-host kit stack (a TLS front stood in for Funnel). The Railway check no longer applies (the target is a self-hosted server). Not validated: proxy-header behaviour (`KC_PROXY_HEADERS=xforwarded`) behind the real Funnel to Caddy chain; no production realm has been applied |
| SEC-18 | Phase 26 | Complete | Delivered after the first consolidation (7dbb9b2, 070af9c): `GET /api/geocode`, authenticated, per-IP 30/min and per-user 20/min, identifying User-Agent, 1 req/s process-wide gate, 24 h LRU, only lat/lon/display_name returned. The frontend uses it when `VITE_API_URL` is set and the CSP drops the Nominatim origin. Tests: `adv/geocode.test.ts`, `fe/geocoder-proxy.test.ts`, `fe/csp-plugin.test.ts`. `NOMINATIM_USER_AGENT` is honoured since ec2f546. Caveats: cache and gate are per process; demo-only builds still call Nominatim directly; tested against a fake upstream, not live Nominatim |
| SEC-19 | Phase 26 | Complete |  |
| SEC-20 | Phase 26 | Complete |  |
| SEC-21 | Phase 26 | Complete | `user_id` projected out; remaining fields documented as intentional (26-APPSEC-SUMMARY). 26-IDP-SUMMARY lists it as Deferred; superseded |
| SEC-22 | Phase 26 | Complete | 404 on every nested route (ea1f511); 16 `403` branches removed |
| SEC-23 | Phase 26 | Complete | Now driven by `ALLOWED_ORIGINS` (exact origins; default = the Pages origin from `config/deploy-defaults.json`). The original value `https://manud.github.io` was a typo for the real site `https://manudubo.github.io`; fixed and defined once in PROD-02 (0325e75) |
| SEC-24 | Phase 26 | Complete | Minimised to `{"status":"ok"}`; not rate-limited by design |
| SEC-25 | Phase 26 | Complete |  |
| KC-01 | Phase 26 | Complete | The old flow was a live auth bypass: treat any prod Keycloak that ran it as exposed (see STATE.md) |
| DATA-04 (extra) | Phase 24 | Complete | Not in the original list. `hotels` unique on `destination_id` plus atomic upsert (migration 0007, 623917b); found by the new concurrency tests |
| PROD-01 (extra) | Post-v3.2 batch | Partial | Self-hosting kit (`deploy/selfhost/`, `backend/src/server.ts`, `backend/src/node/`, `docs/SELF-HOSTING.md`). `stack-e2e.sh` 40/40 on a fresh sandbox stack (a TLS front and Mailpit stood in for Funnel and Gmail), `scripts.test.sh` 52/52, shellcheck clean. Not validated: real Tailscale Funnel, real Gmail delivery, real passkeys on the `.ts.net` rpId, Ubuntu 26.04 specifics, Cloudflare Tunnel and Let's Encrypt modes (config level only), the legacy state move |
| PROD-02 (extra) | Post-v3.2 batch | Complete | CORS fix and env allow-list, access-token-only verifier (a real Keycloak ID token was accepted before), rate limits, SMTP transport, log scrubbing, header fixes, Keycloak `production` profile; `qa/PROD-HARDENING.md` lists 12 findings. Last integration run: backend 1928 tests, frontend 1148 tests. The production-profile realm was applied to a real Keycloak 26.6.1 and `idp-hardening.spec.ts` ran against it. Residual: per-process rate limiter, username enumeration in the username-first flow, tokens valid up to 5 min after logout |
| PROD-03 (extra) | Post-v3.2 batch | Complete | `loginRedirectUri()` in `frontend/src/auth/keycloak.ts` (bda9027); `auth-redirect.test.ts` (23) and the `@qa-noauth` `auth-return-to.spec.ts`, which fails on the old code. Chromium only |
| PROD-04 (extra) | Post-v3.2 batch | Complete | Migration 0010 (297dba5), `db:preflight` fix (e8b2d5a), `/api/health/ready` reports an unreachable database (ad852aa; later one `SELECT 1` per probe), pool error listener (f2a3edb). `backend/tests/system/` (5 files, 92 tests) runs on a Neon HTTP emulator, not on real Neon; the Neon smoke checklist is still unrun |
| QA-01 (extra) | Post-v3.2 batch | Unverified | `e2e-hygiene.test.ts` guard (253cd65) and 8 spec fixes are in the frontend suite (`test-frontend` success on Actions for PR #24 head 2d7a734). The `Keycloak flow` workflow (`keycloak-flow.yml`, `scripts/ci/keycloak-flow.sh`) passes locally (31 passed / 4 fixme; 51 passed / 5 fixme with idp-hardening) but had not concluded on Actions when checked. It is informational, not a deploy gate |

| REG-01 (extra) | Third batch (registration) | Unverified | `4649ea4` (flow `registration-passkey`, `travelmap-recovery`, guards), `74d7556`, `bd34659`. `terraform test` 23/23 (3 valid profiles plan, 20 misconfigurations fail), fresh apply then "no changes". Live: passkey sign-up creates one credential and no password, no code before enrolment, credential-less account rejected, registration closed means no form. Not validated: real passkeys on the `.ts.net` rpId, GitHub Actions run, Firefox/WebKit |
| REG-02 (extra) | Third batch (registration) | Complete | `995bab6` (migration 0011), `85f9824`, `0c26e86`. Verified = `email_verified_at` set OR token `email_verified === true` (boolean only). `be/routes/email-verify.test.ts`, `adv/email-verification.test.ts` (a test enumerates `app.routes`, so a new route cannot ship ungated), `be/db/migrations.test.ts`. Existing users are grandfathered by the migration backfill |
| REG-03 (extra) | Third batch (registration) | Complete | `fdb3395`, `b6463b8` (recovery token had no roles until the scope mapping; found by the integration run), `86c5512` (theme link). `adv/recovery.test.ts` (enumeration, brute force, Keycloak stubs), `e2e/idp-registration.spec.ts` (squatting test), `ss/stack-e2e.sh recover`. Gmail not exercised |
| REG-04 (extra) | Third batch (registration) | Complete | `ea9662b`, `c2e9b36`, `64c1269`, `074e7e1`, `31e4472`, `f0c51f1`, `912970b`. `fe/verify-email.test.ts`, `fe/passkey-onboarding.test.ts`, `fe/recover-view.test.ts`, `fe/password-backup.test.ts`, `fe/auth-gate.test.ts`, `e2e/registration-ui.spec.ts`, `e2e/registration-ui-a11y.spec.ts` (axe 0 violations, 24 combinations), `e2e/registration-integration.spec.ts`. Chromium only; UI not run in a browser against the self-host stack |
| REG-05 (extra) | Third batch (registration) | Complete | `17a2493` (root cause: Keycloak lists sibling branches only when the current execution is first in its subflow). `e2e/idp-flow.spec.ts` with WebAuthn on and off (`b061473`). Trade-off: Keycloak shows the preferred credential first (enrolment order) |
| REG-06 (extra) | Third batch (registration) | Partial | `a85ed2f` (`purge-unverified.sh`, systemd timer), `4649ea4`, `74d7556`, `3160610`, `823c180`. `ss/purge-unverified.test.sh` 34/34 (queries also run on Postgres 16). NOT implemented: per-IP sign-up throttle (see requirement). Not validated: real reCAPTCHA keys |
| REG-07 (extra) | Third batch (registration) | Unverified | `d12959b` (fixture; fixed `max_attempts` classified as a wait), `b431ae3`, `8c70a4d`, `7425a2d`, `5b1544c`. `be/routes/auth-flows-contract.test.ts`, `fe/auth-flows-contract.test.ts`; stack `registration-stack.sh`: `idp-registration` 9/9 + `registration-integration` 7/7; self-host `stack-e2e.sh` 67/67. Not observed: the extended `keycloak-flow.yml` on Actions; expired code and double click against the real stack
| UX-KC-01 | Phase 27 | Complete | Theme rebuilt on the base theme (no PatternFly), one flat card per screen; PR #27 |
| UX-KC-02 | Phase 27 | Complete | Passkey label generated from the device; PR #27 |
| UX-KC-03 | Phase 27 | Complete | Production client `root_url`/`base_url` derived from `config/deploy-defaults.json`, loopback guard in Terraform and `keycloak-apply.sh`; PR #27 |
| UX-NAV-01 | Phase 28 | Complete | Home link `index.html?home`; PR #27 |
| UX-SEARCH-01 | Phase 28 | Complete | Search scope: user trips on dashboard/trip/profile, demo elsewhere; PR #27 |
| UX-TRIP-01 | Phase 29 | Complete | Guided editor with autosave queue, undo and live demo-style preview; PR #27 |
| UX-TRIP-02 | Phase 30 | Complete | Trip view parity with the demo, dashboard trip cards and states; PR #27 |
| UX-MOB-01 | Phase 31 | Complete | Mobile Playwright projects, 11 fixes, `e2e-mobile` CI job; PR #28 (`460a449`). Real-device gaps in `docs/design/MOBILE-COVERAGE.md` |
| PKF-01 | Phase 32 | Complete | Passkey-first prompt (marker + auto prompt); PR #29 (`38b9108`). Chromium virtual authenticator only |
| PKF-02 | Phase 32 | Complete | Device memory and privacy (180 days, no identifying data); PR #29 (`38b9108`) |
| PKF-03 | Phase 32 | Complete | Credential step `passkey-done` ALTERNATIVE branch; a CONDITIONAL subflow fails open (finding); PR #29 (`38b9108`) |
| PKF-04 | Phase 32 | Complete | Provider `>= 5.8.0` (lock 5.10.0) and SEC-25 `add_to_token_introspection=false`; PR #29 (`38b9108`) |
| UX-KC-04 | Phase 33 | Complete | Theme assets linked as `?v=${properties.jpAssetVersion}` (30-day Keycloak cache was serving the old `login.css`), friendly error pages, mobile audit; PR #31 (`7b22618`). Real iPhone, real HTTP cache and Inter webfont Unverified |
| UX-NAV-02 | Phase 33 | Complete | `silentCheckSsoFallback: false` (no `redirect_uri` error on iOS); PR #30 (`432aba5`), `frontend/tests/auth-redirect.test.ts` |
| TEST-PARITY-01 | Phase 33 | Complete | Demo-parity acceptance test, 3 gaps fixed, 1 documented (`takayama-option-labels`); PR #30 (`432aba5`) |
| INFRA-APPLY-01 | Phase 34 | Complete | Complete in the repo (PR #32, `5fd4367`, `f39e060`): data sources read the realm by name, `keycloak-apply.sh` stops on any destroy/replace. Unverified on the real realm until the owner's `--dry-run` shows 0 destroy/replace |
| INFRA-CFG-01 | Phase 34 | Complete | `deploy_default` reads `config/deploy-defaults.json`; PR #32 (`f39e060`) |
| UX-SESS-01 | Phase 34 | Complete | "Remember me" and session lengths as opt-in Terraform variables and `keycloak-apply.sh` env vars, defaults unchanged; PR #32 (`babb1d2`, `f39e060`) |
| UX-KC-05 | Phase 34 | Complete | Theme ES module imports versioned through the import map (`jpModules`); PR #32 (`d2efb61`). Older WebKit not seen |
| UX-MOB-02 | Phase 34 | Complete | Landscape editor, profile inset, pointer-aware pin hint, `<nav>` semantics; PR #32 (`9ec0973`, `68471a0`, `95e87be`). No WebKit/Firefox |
| UX-SEARCH-02 | Phase 34 | Complete | Search deep links open the day and focus the activity; PR #32 (`6799585`, `a5a4b26`) |
| UX-TRIP-03 | Phase 34 | Complete | Open-Meteo weather on the trip city view; PR #32 (`d686c95`). News widget not added |
| TRIP-DEL-01 | Phase 42 | Complete locally (chromium, mobile, mobile-android); WebKit unverified | Delete trip: Danger zone + confirmation dialog on the editor, dashboard refresh and notice; `fe/delete-trip-dialog.test.ts`, `e2e/trip-delete.spec.ts` |
| UI-STD-01 | Phase 47 | Complete locally (chromium) | Square corners everywhere; `<merge hash>`. `fe/ui-square-corners.test.ts`, `e2e/ui-visual-rules.spec.ts`. Spinner, swatch and save dot are square by decision |
| UI-STD-02 | Phase 47 | Complete locally (chromium) | No emojis; password checklist uses SVG + hidden state words; `<merge hash>`. `fe/ui-no-emoji.test.ts`. One allowlisted pencil emoji in the route view until that rework lands |
| UX-HOME-01 | Phase 49 | Complete locally (chromium) | Home reaches the landing after session recovery; marker read at the answer; `<merge hash>`. `fe/auth-status-ui.test.ts`, `e2e/home-session-recovery.spec.ts`. Not confirmed on a real private window |
| UX-SESS-02 | Phase 49 | Complete locally (chromium) | Session notice only after 700 ms, placeholders from the hint, one check per document, bfcache-friendly channel; `<merge hash>`. `fe/dashboard-auth-pending.test.ts`, `e2e/session-checking-notice.spec.ts`. No real-network measurement |
| ARCH-SESS-01 | Phase 49 | Proposed, awaiting owner approval | Session architecture decision (multi-page vs SPA vs BFF); `<merge hash>`. `docs/design/SESSION-ARCHITECTURE-DECISION.md`. No migration |
| UX-WIDGET-01 | Phase 47 | Complete locally (chromium) | Dashboard today/next widget and trip "Today" card redesigned on the trip-card look; `<merge hash>`. `e2e/ui-visual-rules.spec.ts`, screenshots in `docs/design/ui-validation-2026-10/` |

| OWNER-ADMIN-01 | Phase 47 | Complete in the repo; real apply unverified | Master-realm owner console admin from `.env`, state 700/600, bootstrap admin untouched; `owner-admin.tftest.hcl`, `scripts.test.sh` |
| REG-08 | Phase 47 | Complete in the repo; real sign-up unverified | Open sign-up without reCAPTCHA: guards, tests, docs checklist |

**Coverage:**
- v3.2 requirements: 82 total (85 audit findings minus 3 duplicates consolidated: ARCH-04 to BUG-08, ARCH-08 to SEC-13, one KC-02 informational), plus 1 extra (DATA-04), plus 5 added by the second batch (PROD-01..04, QA-01), plus 7 added by the third batch (REG-01..07): 95 rows; v3.3 adds 7 owner-reported rows (UX-*), UX-MOB-01 (PR #28), PKF-01..04 (passkey-first login, PR #29), then UX-KC-04, UX-NAV-02 and TEST-PARITY-01 (Phase 33), then 7 residual rows (INFRA-APPLY-01, INFRA-CFG-01, UX-SESS-01, UX-KC-05, UX-MOB-02, UX-SEARCH-02, UX-TRIP-03; Phase 34, PR #32): 117 rows
- Mapped to phases: 82 (DATA-04 and the 12 batch rows are outside the original phase plan; the 7 UX rows are mapped to phases 27-30, UX-MOB-01 to 31, PKF-01..04 to 32, UX-KC-04, UX-NAV-02 and TEST-PARITY-01 to 33, the 7 Phase 34 rows to 34)
- Unmapped: 0
- Status: **110 Complete, 4 Partial** (DEP-02, SEC-17, PROD-01, REG-06), **0 Deferred**, **3 Unverified** (QA-01, REG-01, REG-07), **0 In progress** (v3.3: the 7 UX-* and UX-MOB-01 are Complete and merged; PKF-01..04 are Complete and merged as PR #29; UX-NAV-02 and TEST-PARITY-01 are Complete and merged as PR #30; UX-KC-04 is Complete and merged as PR #31 (`7b22618`); the 7 Phase 34 rows are Complete in PR #32 except INFRA-APPLY-01, Complete in the repo but Unverified on the real realm; nothing validated on a real device)
- Change since the first consolidation (76 Complete including DATA-04, 4 Partial, 1 Deferred, 2 Unverified): A11Y-04, A11Y-05, SEC-18, DEP-03 and ARCH-09 became Complete; PROD-02/03/04 are new and Complete; PROD-01 and QA-01 are new and open. The earlier line "75 Complete" excluded DATA-04

---
*Requirements defined: 2026-07-24*
*Last updated: 2026-10-09 with Phase 34 (residual items, PR #32: INFRA-APPLY-01, INFRA-CFG-01, UX-SESS-01, UX-KC-05, UX-MOB-02, UX-SEARCH-02, UX-TRIP-03). Before that: Phase 33 (UX-NAV-02 and TEST-PARITY-01 via PR #30 `432aba5`, UX-KC-04 via PR #31 `7b22618`). Before that: v3.3 shipped (UX-* Complete via PR #27 `c7d54dc`, UX-MOB-01 via PR #28 `460a449`, PKF-01..04 via PR #29 `38b9108`). Before that: 2026-10-08, the v3.3 requirements (UX-*, In progress). Before that: after the third batch (registration, 53 commits after `d2dd404`; REG-01..07). Before that: the second batch (PR #24, 89 commits): statuses re-checked against code, tests, commits and GitHub check runs; see phases/TRACEABILITY.md*
