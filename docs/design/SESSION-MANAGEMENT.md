# Session management

When a session must be ended, when it must be left alive, and what each part of the app does about
it. Every Keycloak behaviour below marked **(verified)** was observed against a real local
Keycloak 26.6.1 (`start-dev`, a realm with the same client settings as `terraform/keycloak/main.tf`),
not recalled from memory. Anything marked **(documented)** is Keycloak/spec behaviour that was not
exercised here.

Code: `frontend/src/auth/keycloak.ts` (lifecycle), `crossTab.ts` (tab signals),
`authStatusUI.ts` + `authMessages.ts` (notices). Tests: `frontend/tests/auth-session*.test.ts`,
`auth-cross-tab.test.ts`, `auth-recovery.test.ts`, `tests/e2e/session-lifecycle.spec.ts`,
`tests/e2e/session-recovery.spec.ts`.

## 1. Model

* **The Keycloak SSO session is the source of truth.** It lives in Keycloak's cookies
  (`KEYCLOAK_IDENTITY`, `KEYCLOAK_SESSION`) and is shared by every tab and every app in the browser.
  Realm limits (`terraform/keycloak/main.tf`): access token 5 min, SSO idle 30 min, SSO max 10 h
  (remember-me variants optional).
* **Tokens are a lease on that session**, held only in each tab's memory (never in
  `localStorage`/`sessionStorage`; the library's own PKCE verifier and nonce are the exception: they sit in
  `localStorage` for up to an hour during a login, and per-account keys are cleared at logout, see
  `frontend/src/auth/clientState.ts`). Access token: 5 min. Refresh token: bound to the SSO session.
* **The app learns the state in three ways:** the silent `check-sso` iframe at page load, refresh
  responses while the page is open, and signals from other tabs.
* **Nothing redirects by itself.** When the app finds the session gone it says so and offers
  "Sign in"; only a user click starts a login. That is what makes a redirect loop impossible.
* **No automatic Keycloak navigation after a failed account load.** Passkey-enrolment redirects
  (`checkPasskeyCampaign`, a `keycloak.login({action})` for devices without a `pnk_<sub>` cookie)
  run only after `GET /users/me` succeeded. If it failed (401, 5xx, network) the dashboard starts
  no campaign, so a persistent 401 on a new device ends in the notice, not in Keycloak. Audited:
  `profile.ts` and `tripDetail.ts` only call `login()` from a click; `trip-edit.ts` calls it for an
  anonymous visitor, never after an API failure. Tests: `frontend/tests/dashboard-account-failure.test.ts`,
  `tests/e2e/session-401-new-device.spec.ts`.

Standards followed: OpenID Connect Core 1.0 (§3.1.2.1 `prompt=none` → `login_required`; §3.1.2.6
error responses); OpenID Connect RP-Initiated Logout 1.0 (§2 `id_token_hint`, `client_id`,
`post_logout_redirect_uri`, exact registered match); RFC 6749 §5.2 (`invalid_grant` = the grant is
dead); RFC 7009 (revocation); RFC 9700 / OAuth 2.0 Security BCP (§4.14 refresh-token protection);
OAuth 2.0 for Browser-Based Apps (tokens in memory, no long-lived storage); W3C BroadcastChannel and
HTML `storage` event for tab signals. Deliberately **not** used: OIDC Session Management 1.0
(`check_session_iframe`; polls a third-party cookie and fails exactly where silent SSO fails) and
Front/Back-Channel Logout (need a server-side RP session; this is a static SPA).

## 2. Session state matrix

States (rows) × what the user does (columns). "Notice" is `#session-ended-notice`: *Your session
ended. Sign in to continue.* with a Sign in button (en/es), non-blocking, page left as it is.

| State | Load page | Sign in | Sign up | API call 401 | Sign out | Back button | New tab |
|---|---|---|---|---|---|---|---|
| **A. Anonymous, no SSO cookie** | Silent check answers `login_required`; anonymous view. With a stale hint (an expired session) on a registered page: one `prompt=none` that answers `login_required`, back on the same page with no error, hint cleared (G7). | Keycloak login page; back to the page the user was on (return-to). | Straight to the registration form (no hint, so no extra hop). | No token; public calls only. | Not offered. | Normal. | Anonymous too. |
| **B. Anonymous-looking, SSO cookie alive** (iframe cannot answer: iOS/ITP, blocked third-party storage, LNA blocked) | **Fixed (G7):** with the session hint, on a registered page, the app asks Keycloak once top-level with `prompt=none` (§4): a live session comes back signed in on the page that was opened, at the price of one extra redirect. Without a hint, on a demo/unregistered page, offline, after Sign out, or once the tab session already tried: looks like A (`silentCheckSsoFallback:false` on purpose). | Normal `/auth` request: Keycloak sees its cookie and answers with a code at once, signed in silently **(verified)**. | **Fixed:** with the session hint the app first asks Keycloak top-level with `prompt=none`; a live session comes back signed in and lands in the app. Without a hint it still reaches the form, which Keycloak shows to a signed-in user and then refuses with a dead-end page **(verified)**, gap G3. | n/a | Not offered (the app believes it is anonymous). | Normal. | Same as load (the new tab has its own once-per-tab-session attempt). |
| **C. Authenticated** | Silent SSO restores it. Landing goes to the dashboard unless `?home`. | Hidden. | Hidden. | `client.ts` revalidates and retries once; still 401 or session gone: the notice, never a redirect (G5, §4). | RP-initiated logout (§3): lands on `index.html`, SSO session ended **(verified)**, other tabs signalled. | A bfcache-restored page after a logout re-validates (`pageshow` persisted, forced refresh, 400) and shows the notice; a reloaded page is anonymous. | Silent SSO: signed in with no login. |
| **D. Access token expired, refresh token valid** | n/a (a reload redoes SSO). | n/a | n/a | `getToken()` refreshes when under 30 s remain, so a 401 is a real rejection. | As C. | n/a | n/a. Mid-use: refreshed transparently (`onTokenExpired`); a hidden or throttled tab refreshes when visible; a refresh failing on the network keeps the session and retries on visibility/`online`. |
| **E. SSO session expired** (idle 30 min, max 10 h, admin logout, user disabled or deleted) | Silent check answers `login_required`, so A. | n/a | n/a | n/a | n/a | n/a | n/a. Mid-use: refresh answers `400 invalid_grant` **(verified)**, keycloak-js clears the token, this tab becomes anonymous once with the **notice**; no redirect, unsaved work stays; Sign in returns to the same page and query. |
| **F. Logged out in another tab** | Tab B holds a token for at most 5 min; tab A, once its logout landed, signals `logout`; tab B verifies with a forced refresh (400, so notice). With storage blocked there is no signal: noticed at the next refresh (5 min at most), `pageshow` or when visible. | A signs in again: `login` signal, tab B re-checks and becomes authenticated. | n/a | The API still accepts the access token until it expires (stateless JWT, §3). | n/a | n/a | n/a |
| **G. Keycloak unreachable** | Bounded at 4 s (`AUTH_INIT_TIMEOUT_MS`): "Can't reach the sign-in service" with Retry on gated pages, a small notice on public ones; auto-retry on `online`. | The redirect cannot complete: Retry first. | Same. | Existing behaviour. | The redirect cannot complete; the tab stays signed in locally. | Normal. | Same as load. Mid-use: the session is **kept** and retried, never logged out. |
| **H. LNA blocked or prompt pending** (HYPOTHESIS, §6) | Same as G (timeout or network error); the state adds *If your browser asked to access devices on your local network, choose Allow…* | After Allow, Retry. | Same. | Same. | Same. | Normal. | Same. |

## 3. Kill versus keep alive

**What ends the Keycloak SSO session** (and therefore every refresh token of it):

| Cause | Mechanism | Evidence |
|---|---|---|
| User clicks Sign out | `keycloak.logout()` → GET `end_session` with `id_token_hint` (when held), `client_id`, `post_logout_redirect_uri` = `…/index.html` (registered in `post_logout_uris`). Keycloak ends the session for **all** clients and redirects straight back: **no confirmation page** because the client is identified and the URI is registered. **Without `id_token_hint` a live session is NOT ended silently**: Keycloak 26.6.1 answers 200 with its "Do you want to log out?" confirmation page and leaves the session alone (an earlier version of this table said `client_id` + registered URI was enough; that was observed with no session left to end). An unregistered `post_logout_redirect_uri` is refused with a 400 page. | verified (live: `client_id,post_logout_redirect_uri,id_token_hint` sent; session count 0 afterwards; landed on `index.html`; hint-less and unregistered cases pinned by `tests/e2e/contract-idp.spec.ts`) |
| Idle 30 min / max 10 h | Realm settings; refresh then answers 400. Activity (refreshes every ≤5 min) keeps an open tab alive until the 10 h max. | verified (idle 5 s test → 400 `invalid_grant`) |
| Admin removes sessions / disables / deletes the user | Refresh 400, `userinfo` 401 even for an unexpired access token. | verified |
| Password changed | Admin reset-password does **not** end sessions. The user's own password-change form offers "sign out from other devices" (Keycloak option). | admin reset verified (refresh 200); user form documented |
| Passkey added/removed | Does not end sessions. | documented |
| Account deleted | Same as delete by admin: refresh 400 → this app shows the notice. Backend data removal is a separate concern. | verified (refresh 400) |

**What only clears local state (never touches the SSO session):** a refresh answered 400 (the session
is already dead, the app just stops pretending), a cross-tab `logout` verified by a refresh, a
`pageshow` from the back/forward cache that finds the session gone, closing the tab.

**What must NOT end anything:** a refresh that fails on the network or a 5xx; Keycloak briefly
unreachable; a `logout` signal that a forced refresh contradicts (stale or forged signal); the Home
link; going offline; the user cancelling a login/registration at Keycloak.

**Tokens and revocation.**
* Logout relies on RP-initiated logout; **no extra revocation call** is made (keycloak-js does not
  call `/revoke`). Ending the SSO session invalidates its refresh tokens: after logout the old refresh
  token answers `400 invalid_grant` and `userinfo` answers 401 **(verified)**. Calling `/revoke` as well is
  not needed for logout; note that on 26.6.1 revoking a refresh token also ends the SSO session
  (audit probes P15-P17), so it is a possible belt-and-braces, not a different effect.
* The backend verifies access tokens statelessly (JWKS: signature, `typ=Bearer`, issuer, `aud`, `azp`,
  `exp`, `nbf`, `iat` skew, `crit`; `exp <= now` is expired). An
  access token therefore stays accepted by the API for up to its 5-minute lifetime after logout.
  That is the standard trade-off for short-lived access tokens; if an endpoint ever needs immediate
  revocation it must use introspection/`userinfo`, which do see the ended session **(verified)**.
  The window is **accepted** for logout (owner decision, `SESSION-AUDIT.md` §7 (Decisions)), but not across an account
  recovery: that sets a per-user security epoch (`users.tokens_valid_after`) and the API refuses every
  token issued before it (`401 token_revoked`, RI-01); the frontend treats it as any 401 (one revalidation, one
  retry, then the "session ended" notice).
* Refresh-token rotation is **on** by default (`revoke_refresh_token = true`, max reuse 1; SESS-AUDIT-01).
  Without it (`false`) an old refresh token stays usable until the session ends **(verified)**. RFC 9700
  §2.2.2 asks public clients for sender-constrained tokens or rotation. With rotation, reuse of an old
  refresh token past the tolerated count answers 400 and kills the chain **(verified)**, pinned in CI by
  `tests/e2e/idp-session-hardening.spec.ts`. Tabs never share refresh tokens (each did its own code
  exchange, in memory), so rotation is safe for this app. Self-host: `REVOKE_REFRESH_TOKEN=false`
  opts out. Re-checked against the code: keycloak-js 26 queues
  concurrent `updateToken` calls into one request per instance (`#refreshQueue`), and `keycloak.ts`
  has one live instance per tab, so `onTokenExpired`, visibility, `online`, `pageshow` and
  `getToken()` never present the same token twice at once. Verified live on 26.6.1: with
  `refreshTokenMaxReuse=0` a second use of an old token answers 400 and kills the chain; with `1`
  the first reuse works and the second kills it. The residual hazard is a refresh whose response is
  lost on the network (the retry presents the replaced token), hence `refresh_token_max_reuse`
  defaults to 1 while rotating. Observed on 26.6.1: a token is accepted `1 + max reuse` times in a
  row (use, one retry), the next use is refused and ends the session; Keycloak only counts reuse of
  the most recently used token, so an older token is not recognised as a replay once a newer one has
  been used.

## 4. How the app implements it

| Concern | Rule | Where |
|---|---|---|
| Session ended mid-use | `onAuthLogout` (keycloak-js fires it only after a 400 refresh) → `endSession`: token cleared, hint dropped, status `anonymous`. `onTokenExpired` with no refresh token also ends it. Any other refresh failure keeps the session. | `keycloak.ts` `wireInstance`, `endSession` |
| Notice | `watchAuth` shows `#session-ended-notice` on an *authenticated → anonymous* transition only (never for a visitor who was anonymous, never for "unreachable"). Sign in = `login(window.location.href)`: registered `redirect_uri`, real target kept as return-to. | `authStatusUI.ts` |
| Re-validation triggers | forced refresh on `pageshow` (bfcache) and on a cross-tab `logout`; a normal refresh when the tab becomes visible or the browser comes `online`. | `keycloak.ts` `armSessionWatchers`, `revalidateSession` |
| Tab signals | `BroadcastChannel('travelmap-auth')`, else a `storage` event on `travelmap.auth.signal`. Payload `login` / `logout` + nonce, never a token. A signal is only a hint to re-check. `logout` is sent by the page Keycloak redirects back to (marker in `sessionStorage`), i.e. after the session really ended, so the other tabs' check cannot race it. `login` is sent after an interactive sign-in completes. | `crossTab.ts`, `keycloak.ts` |
| Sign up | `register()`: if this browser recently had a session (`travelmap.auth.hint`, a timestamp, ≤10 h) and the app is not signed in, send `prompt=none` top-level to a registered page first. Signed in → lands in the app (return-to honoured). `login_required` → continue to the registration form, hint cleared. The probe marker is consumed on return, so it cannot loop. No hint → straight to the form (no extra hop for first-time visitors). | `keycloak.ts` `register`, `startAttempt` |
| Load-time recovery (G7) | Iframe check ended anonymous **and** `travelmap.auth.hint` is fresh **and** the page is a registered redirect page (`LOGIN_REDIRECT_PAGES`: dashboard, profile, index) **and** online **and** no Sign out marker **and** the load is not itself a Keycloak callback (covers the Sign up probe) **and** this tab session has not tried yet: one top-level `login({prompt:'none'})`, status stays `pending` (no flash of the signed-out state). The attempt marker (`sessionStorage` `travelmap.auth.recoveryAttempt`) is written and read back BEFORE navigating, so a `login_required` answer, an error, a reload or the back button can never loop; storage that cannot hold it means no attempt. Live session: signed in, and the URL the user opened (a registered page with a query/hash is sent to the bare page and the rest waits as return-to) is restored **in place** with `history.replaceState`: a reload would redo the blocked iframe check and lose the in-memory tokens. `login_required`: hint cleared, no error shown, same page. Never on demo/city pages, `trip*.html`, `recover.html` (not registered redirect URIs: Keycloak would show a `redirect_uri` error page). | `keycloak.ts` `canRecoverSession`, `startRecovery`, `startAttempt` |
| Logout | `logout()` drops the hint, leaves a one-shot marker, calls keycloak-js `logout({redirectUri: index.html})`. Local tokens die with the navigation; they are not cleared earlier so a failed navigation (offline) leaves a consistent signed-in tab. | `keycloak.ts` |
| API 401 (G5) | An authenticated request answering 401 triggers **one** `revalidateSession(true)` (a forced refresh, so the retry carries a new token), shared by every 401 of the same burst, then **one** retry of that request. Success: the caller never notices. Still 401, or the session is gone (revalidation false or Keycloak unreachable): `showSessionEndedNotice()` and `ApiError(401)` to the caller; **no `login()`, no redirect**. A request that was retried and still got 401 latches "the server refuses this token": later 401s go straight to the notice without another refresh, until an authenticated request succeeds. Requests sent without credentials (`auth:false`, public trips) say nothing about the session and neither revalidate nor show the notice. 403 and 5xx are untouched. The notice is the same en/es copy as a mid-use session end; its Sign in button is the only way to a login and returns to the same page (return-to). | `client.ts` `request`, `authStatusUI.ts` |
| Unsaved editor work across a login (F2) | The editor copies the trip it shows (an allowlist of editable fields; no token, no user id, no `is_public`) to `sessionStorage` key `travelmap.tripDraft.v1.<tripId>` when a save is refused with 401 and on `pagehide`/hidden; max 200 KB; cleared after a confirmed save, Restore or Discard, and by `clearUserStorage()` at sign-out. After the login the editor diffs it against the server's copy and offers Restore (changes and additions only; deletions and publishing are never restored). The auth code stays free of any draft logic: no tokens are stored. | `pages/trip-edit/draft.ts`, `app.ts`, `clientState.ts` |
| No login-status iframe | `checkLoginIframe:false` stays: it relies on a third-party cookie and goes silent where silent SSO fails. Cross-tab detection is by signals + refresh instead. | `keycloak.ts` `initOptions` |

## 5. Findings and gaps

**Fixed in this change**

* **G1** Refresh failure was only a `console.warn`; the tab kept showing a signed-in UI with a dead
  token. Now ends the session once, with a notice (§4).
* **G2** `checkLoginIframe:false` gave no cross-tab logout/login detection. Now by signals + forced
  refresh; bfcache restore re-validates.
* **G3** "Sign up" for a browser that already holds a session. Keycloak shows the registration form
  to a signed-in user (`/registrations` and `prompt=create` both **(verified)**) and the submit is
  refused with HTTP 400 *"You are already authenticated as different user 'alice' in this session"*;
  the "Back to Login" link and `login-actions/restart` then land on a login page that says the
  attempt timed out **(verified)**. The owner's `already_logged_in` / "link has expired" pages are
  this family (the exact owner sequence, including a 400 on the GET, could not be reproduced; the
  400 reproduced on the POST). `prompt=create` does not help. A normal `/auth` request with a live
  session completes silently, and so does `prompt=none` **(verified)**, so the app asks first
  (§4). Known residual: with a live session, iframe blocked **and** no hint (storage cleared,
  different browser profile) Sign up still reaches the form.
* **G4** "Can't reach the sign-in service" gave no clue about the browser permission (§6).
* **G5** An API 401 toasted and called `login()` at once. If the 401 persisted after a silent
  login (e.g. an audience/issuer misconfiguration, a backend rejecting a valid token), every page
  load redirected again: a loop. Now (`frontend/src/api/client.ts`, rule in §4), the 401 never
  starts a login.
* **G5'** The landing "Go to dashboard" shortcut stayed after a session ended; it now reverts to
  Sign in / Sign up.

* **G9** (fixed) Home bounced to the dashboard in browsers whose iframe check is blind (private/incognito
  windows block third-party cookies; Safari ITP). Root cause: the load-time recovery (G7) sends
  `redirect_uri=index.html` (registered pages carry no query), so the page Keycloak returns to has no
  `?home`; auth puts the remembered address back with `history.replaceState` just before it answers,
  but `landing.ts` had read `isHomeIntent()` once at page load, so it saw a bare `index.html` and
  redirected. Reproduced first in `tests/e2e/home-session-recovery.spec.ts` (3 Home-from-page tests and
  the bookmarked `?home` test ended on the dashboard). Now the marker is read when the answer arrives.
  **Rule for index.html while signed in:** the bare site URL or a bare `index.html` goes to the dashboard
  (owner decision); `index.html?home` is always the landing. Every in-app Home action uses `HOME_HREF`
  (`auth/homeIntent.ts`): the navbar brand, the auth-unavailable "Home" link, the empty dashboard's demo
  link. The service worker is not involved (navigations are network-first and keyed without the query;
  offline, the cached `index.html` runs with the `?home` still in the address). There is no 404 or
  redirect page. Known remainder: `tripDetail.ts` "Back to home" (public trip error panel) still links
  the bare `index.html` (another owner's file; for a signed-in viewer it goes to the dashboard).

**Open, outside the files this change owns**

* **G6** (resolved, SESS-AUDIT-01) Terraform: `revoke_refresh_token` defaults to on (§3); the realm CI
  applies is rotating, `idp-session-hardening.spec.ts` proves reuse is refused and
  `real-stack-journeys.spec.ts` test 7 that the app shows the notice. Realm access-token lifespan (5 min) is also the window in which the
  API accepts a token after logout.
* **G7** (resolved) Load-time recovery. A browser that blocks third-party cookies/iframes (Safari ITP,
  Brave, Firefox strict) answered the iframe check anonymous while the SSO session was alive, so a
  signed-in user looked signed out on every load (Sign in worked, silently, but cost a click). Now the
  rule in §4 runs one top-level `prompt=none` per tab session for exactly those users. **Cost:** one
  extra redirect to Keycloak and back on the first registered-page load of a tab session, only for a
  browser with a fresh hint whose iframe check came back anonymous (users whose iframe works are
  never redirected; first-time and signed-out visitors have no hint and are never redirected).
  **Trade-offs:** a user whose session really ended pays that one redirect once per tab session
  (the answer clears the hint); a user who signs in again in the same tab after the attempt is not
  retried on reload (once per tab session is the loop guarantee) and uses Sign in; the attempt is
  registered pages only, so deep links such as `trip-edit.html?tripId=3` still rely on Sign in until
  the user passes through the dashboard. Not verified against real Safari/ITP or a real Keycloak.
* **G8** Keycloak's own pages (e.g. "You are already logged in") are themed under
  `keycloak/themes`; adding a way back to the app there is the theme owner's job.

## 6. Local Network Access (HYPOTHESIS, not reproducible here)

Owner's report: Chrome shows *"manudubo.github.io wants to: access other devices on your local
network [Block][Allow]"*, and not accepting stops the app reaching Keycloak. Working explanation: the
phone/laptop runs Tailscale, MagicDNS resolves `legion-server.tailad4a36.ts.net` to a tailnet address
in `100.64.0.0/10` (CGNAT, classified as private/local), and Chrome's Local Network Access check
(Chrome 142+) asks before a public page may fetch or frame such an address. *Block* makes every
request to Keycloak/API fail, which the app can only see as a timeout or network error. Users without
Tailscale resolve to the public Funnel address and never see the prompt. The app cannot avoid the
prompt (it is the browser's check on the request, not something the page can grant), so the
"unavailable" state now says what to do: *If your browser asked to access devices on your local
network, choose Allow: it is how this browser reaches the sign-in service from here.* (Spanish:
*Si tu navegador te pidió acceder a dispositivos de tu red local, elige Permitir…*). It is shown
only when the failure looks like a blocked/unreachable request (timeout or network error), not when
the browser is offline. Unverified: real Tailscale, real Chrome LNA prompt.

## 7. Verification record

* Unit (Vitest): `tests/auth-session.test.ts` (session end, retry rules, signals, logout markers,
  Sign up probe), `auth-session-ui.test.ts` (notice, landing, local-network line, en/es),
  `auth-cross-tab.test.ts` (transports). 25 of the 38 tests in the first two files fail on the
  previous code (the rest guard behaviour that must not change).
* E2E against a stateful fake IdP (`tests/e2e/fixtures/mockSessionIdp.ts`):
  `tests/e2e/session-lifecycle.spec.ts`, 14 tests; of the first 13, 10 fail on the previous
  build (the 3 that pass guard unchanged behaviour); the 14th (320 px notice) needs the notice.
* G7 (load-time recovery): `tests/auth-recovery.test.ts` (32 tests: every branch of the rule, two
  consecutive loads navigate once, storage blocked, Sign out marker, offline, demo pages, Sign up
  probe, quiet `login_required`, in-place return-to; 12 fail on the previous code, the rest guard
  "no recovery" cases) and `tests/e2e/session-recovery.spec.ts` against the fake IdP with
  `silentCheckBlind` (6 tests at desktop and 390 px, on Chromium and WebKit, WebKit through the
  fake's real HTTP server; 8 of 12 fail on the previous build on Chromium, the 4 that pass guard
  no-hint and demo pages). `session-lifecycle.spec.ts` records the recovery as already spent for its
  Sign up tests, which are about the probe that remains after it.
  Not run on real Safari/ITP or a real Keycloak.
* G5 (API 401): `tests/client.test.ts` (concurrent 401s, 401 then success, persistent 401 with
  `login()` never called, public vs authenticated requests, revalidation false or throwing,
  403/5xx untouched; 14 fail on the previous client) and `tests/e2e/session-401.spec.ts` against
  the fake IdP and a fake API that refuses every token (5 tests; 5 fail on the previous build,
  including the 375 px no-redirect-loop case). Not run against a real Keycloak and backend.
* Live, real Keycloak 26.6.1 + production build + Chromium (manual, scripts not committed): sign in;
  tab B authenticated by silent SSO; sign out in tab A (request params, landing, SSO session count 0);
  tab B shows the notice; sign in in tab A signs tab B in; iframe answers `login_required` while the
  cookie is alive → Sign up lands signed in on the dashboard (previous build: went to `/registrations`);
  hint with no session → probe → registration form, hint cleared; refresh refused after an admin
  logout → notice → Sign in goes to Keycloak only when clicked. Token semantics in §3 from direct
  token-endpoint calls.
* Not verifiable here: real Tailscale/LNA prompt, real iOS Safari (ITP, bfcache), password-change
  "sign out other devices", Funnel/TLS differences (cookies were `SameSite` as served on plain
  http://localhost).

## 8. Why "Checking your session" appears, and what is done about it

Owner question: *why does "Comprobando la sesión" appear on many actions, is it necessary?*

**Why a check exists on every page.** The app is multi-page: each action that changes page (a city,
My Trips, Home, a trip card, Profile, the editor) is a new document, and a new document starts with an
empty JavaScript heap. keycloak-js keeps the access and refresh tokens only in memory, and the audit
(`docs/audits/mobile-session-passkey-2026-10-19.md`) forbids moving them to `localStorage` or
`sessionStorage` (any script on the origin, an extension or an XSS could read a long-lived token
there). So a new document has no token and must ask Keycloak whether the browser still has an SSO
session:

1. the hidden `check-sso` iframe (`silent-check-sso.html`), one request to Keycloak's authorize
   endpoint with `prompt=none` that answers with a code if its cookie is visible, then one POST to the
   token endpoint to exchange it; or
2. in browsers that block third-party cookies and storage (Safari/ITP, Brave, Firefox strict, private
   windows in Chromium) the iframe cannot see the cookie, so the load-time recovery (G7) makes the whole
   document navigate to Keycloak with `prompt=none` (top-level, where its cookie is visible) and back:
   two extra navigations per document, plus the token POST.

Nothing in the client can skip that step without a token it is not allowed to store, so the check is
necessary; what is not necessary is telling the user about it every time.

**Where the notice shows.** `grep showAuthPending frontend/src`: only the dashboard (`dashboard.ts`)
and the owner view of a trip (`tripDetail.ts`). The profile page and the editor draw their static shell
and decide when Keycloak answers; the landing never waits (its hero is static). The search box paints
"Checking sign-in..." only when someone searches on an account page while the first check is still
running. The navbar draws its buttons when the answer arrives.

**What changed.**

| Mitigation | Rule | Where |
|---|---|---|
| Show the notice only for a slow check | `showAuthPending()` arms a timer of `AUTH_PENDING_DELAY_MS` (700 ms) and draws the line only if the status is still `pending` when it fires; the answer, the unavailable state or an anonymous result cancel it. A check that answers before 700 ms shows nothing. The bound for "Keycloak is not answering" is unchanged (`AUTH_INIT_TIMEOUT_MS`, 4 s). | `authStatusUI.ts` |
| Shell and non-personal content at once | Static HTML (header, title, trip skeleton on the trip page) was already visible; the dashboard now also draws the empty trip-card placeholders when the session hint is fresh. | `dashboard.ts` |
| The hint is a rendering hint only | `travelmap.auth.hint` (a timestamp, at most 10 h old) never authenticates anything: with it the page draws placeholders (no data, no `/users/me`, no `/trips`, no "New trip" button, no name); the data requests start only after Keycloak answered `authenticated`. A signed-out answer removes the placeholders and shows the sign-in prompt. | `dashboard.ts`, tests below |
| One check per document | The navbar, the page, the search box, `login()`, `register()` and `retryAuth()` all join the one attempt (`initKeycloak` is idempotent). A tab becoming visible or `online` only refreshes a token that is about to expire. | `keycloak.ts`, `auth-single-check.test.ts` |
| Back/forward cache | There is no `unload` handler. The cross-tab `BroadcastChannel` is closed on `pagehide` and reopened on a restoring `pageshow` (an open channel is one of the reasons Chromium lists for not restoring a page, and a page that is not restored reloads and redoes the check). A restore re-validates with one token refresh, never a new iframe check. Whether a given browser restores the page still depends on it (server `Cache-Control: no-store` would block it; GitHub Pages does not send it). | `crossTab.ts`, `keycloak.ts` |

**Timings (mocked IdP, Chromium, `tests/e2e/session-checking-notice.spec.ts`).** The fake IdP answers
the authorize request after `authLatencyMs`. At 150 ms the notice never entered the DOM (before: it
was inserted on every load). At 2000 ms it appeared after the 700 ms threshold, stayed until the answer
and was gone when the page had signed in; a returning browser with the hint saw the placeholders from
first paint and made no API request before the answer. Real-network figures (Keycloak behind the
Tailscale funnel, Safari/ITP redirects) were not measured: a real device is needed.

**What this does not remove.** In a browser that needs the top-level `prompt=none` round trip every
page still pays two extra navigations; only moving the session out of per-document memory removes
that cost (`SESSION-ARCHITECTURE-DECISION.md`).
