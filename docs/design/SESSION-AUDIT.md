# Session management audit

Independent audit of how the app creates, keeps, renews and ends sessions, against the standards that
apply to a public-client SPA + Keycloak + stateless JWT API. Date of audit: 2026-10-15. Code state:
branch `worktree-agent-aa2b3a870e84b55c3` (based on `f914254`). The intended design is
`docs/design/SESSION-MANAGEMENT.md`; this document checks code against it and against the standards.

Labels: **VERIFIED** = observed in this audit (code read with file:line, standard text fetched, or
a real Keycloak 26.6.1 probed). **UNVERIFIED** = recalled or not exercised, with how to verify in §5.
Line numbers are for the tree after the audit fixes (the three commits listed in §7).

## 1. Architecture as implemented

| Aspect | Implementation | Evidence |
|---|---|---|
| Pattern | Public OAuth client in a static SPA (GitHub Pages) doing Authorization Code + PKCE S256 with `keycloak-js` (resolved 26.2.4, server 26.6.1). No BFF, no app cookie session. | `frontend/src/auth/keycloak.ts:591-608`, `frontend/package.json:27` |
| Where the session lives | The Keycloak SSO session (cookies on the Keycloak origin: `KEYCLOAK_IDENTITY`, `KEYCLOAK_SESSION`). The app holds only tokens, in keycloak-js memory of each tab. | `keycloak.ts:752-756`; probe P7 |
| Lifetimes (Terraform) | access token 5 m; SSO idle 30 m (var default); SSO max 10 h; remember-me off by default; offline idle/max 720 h; auth code 1 m; refresh-token rotation OFF (`revoke_refresh_token=false`, reuse 0). | `terraform/keycloak/main.tf:111-128`, `variables.tf:312-378`; live realm: probe `p1.sh` output (300 / 1800 / 36000 / revokeRefreshToken=false) |
| Login | `check-sso` in a hidden iframe (`silent-check-sso.html`), no fallback redirect; response mode `fragment`; interactive `login()` returns to a registered page, real target kept as return-to in sessionStorage; G7 load-time `prompt=none` recovery for browsers blocking third-party cookies. | `keycloak.ts:231, 294-315, 433-448, 591-608`; `frontend/public/silent-check-sso.html:2` |
| Renewal | keycloak-js `onTokenExpired` -> `updateToken`; also on visibility/online/bfcache; a refresh answered 400 ends the tab session with a notice (no redirect). | `keycloak.ts:539-589` |
| API calls | `Authorization: Bearer <access token>` header only, no cookies, `fetch` without `credentials`. A 401 revalidates once, retries once, then shows a notice. | `frontend/src/api/client.ts:48-67, 136-160` |
| Logout | RP-initiated logout with `id_token_hint` (keycloak-js adds it when held), `client_id`, registered `post_logout_redirect_uri`; other tabs told by BroadcastChannel/`storage` event after the redirect lands. No `/revoke` call. | `keycloak.ts:865-871`, `crossTab.ts:12-85` |
| Backend auth | Stateless JWT verification: RS256 only, JWKS cached 1 h, forced refresh at most once per 60 s, then `iss`, `typ=Bearer`, `aud`, `azp`, `exp`, `nbf`, `iat` (+60 s). Unauthenticated per-IP and per-user rate limits on OTP/recovery/password endpoints. | `backend/src/auth/keycloak.ts:41-57, 163-240, 250-400`, `backend/src/middleware/rate-limit.ts:208-240` |
| Credential changes | Signed-in password change: mailbox OTP, then Keycloak Admin API (`travelmap-recovery` service account); other sessions of the user are ended except the caller's `sid`. Recovery (not signed in): mailbox OTP, then admin reset. | `backend/src/routes/password-change.ts:236-305`, `backend/src/auth/keycloak-admin.ts:222-330` |
| Browser storage | Tokens: memory only. localStorage: `travelmap.auth.hint` (timestamp), `travelmap.auth.signal`, keycloak-js `kc-callback-<state>` (state, nonce, **PKCE verifier**, redirect URI; <=1 h, removed when consumed), cooldown timers, per-user keys `travelmap.passkeyCampaign.<sub>`, `travelmap.emailVerified.<sub>`, theme/cache entries. sessionStorage: return-to, markers, recovery attempt. Cookie set by the app: `pnk_<sub>=1; max-age=30d; SameSite=Strict` (no `Secure`, no `Path`). | `keycloak.ts:140-151`; keycloak-js `lib/keycloak.js:1752-1834`; `passkeyCampaign.ts:27-31, 105`; `cooldown.ts:10` |
| Service worker | Network-first for navigations (stores `basic` OK responses of the app's own pages), cache-first for other same-origin GETs; API, tiles, weather bypass or are cross-origin. | `frontend/public/sw.js:112-120, 164-215` |
| Headers | SPA: CSP `<meta>` (`script-src 'self'` plus the SHA-256 of the one inline theme bootstrap since SESS-AUDIT-05; it was `'unsafe-inline'` when this audit was written, `frame-src 'self' <keycloak>`, `connect-src` derived from env). API: CSP `default-src 'none'; frame-ancestors 'none'`, XFO DENY, HSTS on https, `Cache-Control: no-store` when the request had `Authorization`. Keycloak: realm headers XFO SAMEORIGIN, CSP `frame-ancestors 'self'`, HSTS, `no-referrer`. | `frontend/build/cspPlugin.ts:116-137`, `backend/src/middleware/security.ts:185-235`, `main.tf:153-162` |
| Proxy | Caddy single-host: `/auth/*` -> Keycloak with `X-Forwarded-Proto https`, `-Host`, `-Port 443`, `X-Forwarded-For {client_ip}`; admin console and `master` realm blocked; `/api/*` -> backend. | `deploy/selfhost/caddy/snippets.caddy:57-89` |

## 2. Requirements table

Status: Met / Partially / Not met / N/A / Unverified. "Live" = observed on Keycloak 26.6.1 (§6 commands).

| ID | Source | Requirement | Status | Evidence | Notes |
|---|---|---|---|---|---|
| R-01 | RFC 7636 §4.2/§4.6; RFC 9700 §2.1.1; ASVS 5.0 10.4.6 | Code grant uses PKCE; server rejects `plain`, missing challenge, wrong verifier | Met | `keycloak.ts:601`; `main.tf:440`; live P1 (missing challenge -> `invalid_request`), P2 (`plain` -> error), P4 (wrong verifier -> `invalid_grant`), P6 (no verifier -> `invalid_grant`) | Server-enforced per client (`pkce.code.challenge.method=S256`), not only client-side. |
| R-02 | RFC 9700 §2.1.2; ASVS 10.4.4, 10.6.1 | No implicit, no password grant for the SPA client | Met | `main.tf:439,441`; live P31 (`unauthorized_client`), P32 (ROPC refused) | Realm-wide discovery still advertises them (other clients). |
| R-03 | RFC 9700 §2.1, §4.1; ASVS 10.4.1 | Exact redirect URI matching, no wildcards | Met | `main.tf:30-31,443`; live P29, P30 (a registered URI + `?x=1` is refused) | Four pages + silent page per origin. |
| R-04 | RFC 6749 §4.1.2/§10.12; OIDC Core §3.1.2.1; ASVS 10.2.1 | `state` + `nonce` per request; callback bound to the initiating browser | Met | keycloak-js `lib/keycloak.js:1023,1136,1205-1243`; id token carries `nonce` (live P10) | Stored in localStorage (R-24). |
| R-05 | OIDC Core §3.1.3.7; ASVS 10.5.1/10.5.4 | RP validates ID token: `iss`, `aud`, `exp`, `nonce` | Partially | keycloak-js 26.2.4 checks only `nonce` (`lib/keycloak.js:1136`); token comes straight from the token endpoint over TLS (signature check may be skipped, §3.1.3.7 step 6) | Library behaviour; low risk, see finding 12. |
| R-06 | RFC 9207; ASVS 10.2.2 | `iss` in authorization response validated (mix-up) | N/A (single AS) | KC sends `iss` (live P1/P3/P27); keycloak-js parses and discards it (`lib/keycloak.js:1039`) | One issuer only; becomes relevant if a second IdP is added. |
| R-07 | RFC 9700 §2.2.2, §4.14; draft-ietf-oauth-browser-based-apps §6.3.2.3; ASVS 10.4.5 (L1) | Refresh tokens of public clients are sender-constrained or rotated; reuse detected | **Not met** | `main.tf:123-124` (`revoke_refresh_token=false`); live P12: the same refresh token accepted twice | Opt-in already exists (`revoke_refresh_token`). Finding 1. |
| R-08 | draft-ietf-oauth-browser-based-apps §6.3.2.3; ASVS 10.4.8 | Refresh token has absolute lifetime, bound to the user session | Met | refresh `exp-iat`=1800 s and tied to SSO session (live P11, P16, P23); SSO max 10 h `main.tf:113` | |
| R-09 | draft-ietf-oauth-browser-based-apps §8 (token storage); OWASP HTML5 Cheat Sheet | No long-lived tokens in Web Storage | Met (tokens) / Partially (other secrets) | tokens: memory only `keycloak.ts:752-756`. `pkceCodeVerifier` + nonce in localStorage <=1 h: keycloak-js `lib/keycloak.js:1752-1800` | Finding 9. |
| R-10 | draft-ietf-oauth-browser-based-apps §6.1 (BFF recommended for sensitive apps) | BFF considered | Deliberate deviation | §4 | Data is trip itineraries + e-mail; no payment data. |
| R-11 | RFC 9700 §2.3; ASVS 10.3.1, 10.4.11 | Access tokens audience-restricted, least privilege scopes | Partially | `aud` contains `japan-trip-frontend` + `account` (live P9); backend requires one of `VALID_AUDIENCES` (`keycloak.ts:335`) and `azp` (`:342`); `full_scope_allowed=true` (`main.tf:453`), client can request `offline_access`, `address`, `phone` (live realm optional scopes) | Finding 2. |
| R-12 | RFC 6749 §5.1 | Token responses `Cache-Control: no-store`, `Pragma: no-cache` | Met | live P8, P14 | |
| R-13 | RFC 7009; OIDC Session Mgmt/RP-Logout; ASVS 7.4.1 | Logout ends the session server-side and invalidates refresh tokens | Met | `keycloak.ts:865`; live P22-P24 (refresh 400 `Session not active`, userinfo 401) | App does not call `/revoke`; live P15-P17 show revoking the refresh token ALSO ends the SSO session on 26.6.1. |
| R-14 | OIDC RP-Initiated Logout 1.0 §2/§3 (VERIFIED by fetch); ASVS 10.6.2 | `post_logout_redirect_uri` pre-registered, exact; OP confirms without `id_token_hint` | Met | live P19 (no hint: 200 confirm page, **session left alive** P20), P21 (unregistered URI: 400, session alive P21b), P22 (hint+registered: 302 and session dead) | Matches the doc; hint is RECOMMENDED by the spec, mandatory in practice here (finding 8). |
| R-15 | ASVS 7.4.1 (L1); RFC 9068 §6 | Terminated/expired session no longer usable; self-contained tokens need revocation or short life | Partially | JWT checked offline (`auth.ts:50`); live: userinfo 401 right after logout, but the unexpired access token is still accepted by the API for <=5 min | Finding 3. |
| R-16 | ASVS 7.4.2 (L1) | Disabling/deleting a user ends sessions | Met (Keycloak) / Partially (API window as R-15) | SESSION-MANAGEMENT §3 (verified there) | |
| R-17 | ASVS 7.4.3 (L2) | After a credential change (incl. password reset) offer/end other sessions | Partially | change: `password-change.ts:277` ends others (keeps `sid`), `keycloak-admin.ts:296-322`; **recovery does not** (`keycloak-admin.ts:258-275`, sessions ended only for unverified accounts) | Finding 4. |
| R-18 | ASVS 7.5.1 (L2); 10.3.4; NIST 800-63B-4 (UNVERIFIED section numbers) | Re-authentication / recent auth before sensitive changes | Partially | OTP from the mailbox gates the change (`password-change.ts:267`); backend never reads `auth_time`/`acr`; bypass `kc_action=UPDATE_PASSWORD` mitigated by `max_auth_age` 120 s (`main.tf:541-543`) | Finding 7. |
| R-19 | ASVS 7.1.1, 7.3.1, 7.3.2 (L2) | Documented idle + absolute timeouts | Met | SESSION-MANAGEMENT §1, `main.tf:112-113`; production cap 90 days `main.tf:245` | Idle 30 m / 10 h; NIST AAL2 values UNVERIFIED (§5). |
| R-20 | ASVS 7.1.2, 7.5.2 (L2) | Concurrent sessions documented; user can list/end sessions | Not met | No UI; Keycloak account console exists but is not linked for sessions (`passkeyCampaign.ts:157` links credentials only) | Finding 11. |
| R-21 | ASVS 7.4.4 | Visible logout on authenticated pages | Unverified | `logout()` exists; button placement not audited | |
| R-22 | ASVS 7.2.4 | New session token on (re-)authentication | Met | new code/tokens per login; `KEYCLOAK_IDENTITY` re-issued by Keycloak (not observed rotating) | Cookie rotation UNVERIFIED. |
| R-23 | RFC 6265bis §4.1.2, OWASP Session Mgmt CS | Session cookies `Secure`, `HttpOnly`, `SameSite` | Met (KC) / Partially (app cookie) | live P7: `KEYCLOAK_IDENTITY` and `AUTH_SESSION_ID` `Secure; HttpOnly; SameSite=None`, `KEYCLOAK_SESSION` `Secure; SameSite=None` (not HttpOnly, by design), `KEYCLOAK_IDENTITY` has no Max-Age (browser-session cookie). App cookie `pnk_<sub>` has no `Secure` (`passkeyCampaign.ts:30-31`) | `SameSite=None` is needed for the cross-site silent iframe; finding 9. Observed over http://localhost (Keycloak sets `Secure` even there); real https attributes UNVERIFIED. |
| R-24 | OIDC Session Management 1.0 | check_session_iframe | N/A (deliberate) | `keycloak.ts:603-606` `checkLoginIframe:false` | Needs third-party cookie; replaced by signals + refresh. |
| R-25 | OIDC Front/Back-channel Logout | RP receives logout notifications | N/A | Static SPA, no server-side RP session; `frontchannelLogout=false`, no backchannel URL (live client JSON) | |
| R-26 | RFC 9110 §11.6.1, RFC 6750 §3/§3.1 | 401 carries `WWW-Authenticate: Bearer` | Met (fixed) | `backend/src/middleware/auth.ts:44-47,57`; test `auth.test.ts` | Was missing on the no-header branch. |
| R-27 | RFC 7519 §4.1, RFC 8725 §3.1/§3.2, ASVS 9.1.1-9.1.3, 9.2.1-9.2.3 | Signature before trust, allowlisted alg (no `none`/HS), keys only from trusted JWKS, `exp`/`nbf`, type, audience | Met | alg RS256 only `keycloak.ts:278`; `jku/x5u/jwk` never consulted (keys only from configured URL `:127-135`); `crit` rejected `:274`; typ `:268`, `Bearer` `:329`; aud `:335`; azp `:342`; tests `middleware/auth.test.ts` (alg none, HS256, tamper, same-kid forgery) | Claims are parsed before the signature is checked (harmless; no claim is used before verify). |
| R-28 | RFC 8725 §3.8-3.11 | Issuer validated exactly, key id handling, JWKS rotation | Met | `keycloak.ts:320`; JWKS 1 h TTL + one forced refresh/60 s `:41-57,359,387`; fetch now bounded `:208` | A rotation burned inside the 60 s window is picked up on the next window. |
| R-29 | RFC 7519 §4.1.4 | Small leeway for clock skew | Partially | `exp`/`nbf` strict, `iat` +60 s (`keycloak.ts:301-315`) | Info: edge hosts are NTP-synced; no failure observed. |
| R-30 | RFC 9111 §3.5; RFC 7234 | Authenticated responses not stored in shared caches | Met | `security.ts:55-56` (`no-store` if `Authorization` present and no explicit `Cache-Control`), `password-change.ts:188-191`, `recovery.ts` | The rule keys on the request header; any unauthenticated endpoint returning user data would not be covered (none exists). |
| R-31 | OWASP HTML5 / privacy on shared devices | Service worker does not cache authenticated data | Met (fixed) | `sw.js:86`; test `frontend/tests/sw-authorization-bypass.test.ts`; API is cross-origin so responses are not `basic` (`sw.js:177,202`) | Cached HTML is static (no per-user content). |
| R-32 | CORS (Fetch standard), ASVS 3.4.x/13 | Exact allow-list, no credentials | Met | `backend/src/middleware/cors.ts:92-177`; token endpoint refuses ACAO for unlisted origin (live P13) | `Vary: Origin` UNVERIFIED. |
| R-33 | OWASP CSRF CS | CSRF | N/A for API (bearer in header, no cookies, `credentials:false`); Keycloak forms use its own session_code/state | `cors.ts:177`, `client.ts:141-145` | |
| R-34 | OWASP ASVS 6.x / NIST 800-63B | Brute-force and rate limiting on authentication | Met (partly outside app) | KC brute force `main.tf:141-152` (temporary lockout, 10 failures in production `main.tf:75`); backend OTP/recovery/password limits `rate-limit.ts:208-240` | No rate limit in front of Keycloak login (finding 10). |
| R-35 | RFC 9700 §2.4; OWASP Logging CS | No tokens/credentials in logs or error bodies | Met | generic `invalid_token` body, claims JSON-encoded and clipped `auth.ts:14-19`, logger scrubs token/authorization/password/otp names `logger.ts:26`; frontend logs `sub[:8]` only in DEV `keycloak.ts:656` | |
| R-36 | RFC 9700 §4.2 (open redirect), OWASP | Return-to cannot leave the app | Met | `sameAppPath` `keycloak.ts:254-265`; tests `auth-redirect.test.ts` | |
| R-37 | OWASP Clickjacking CS | App pages cannot be framed | **Not met** (platform) | CSP is a `<meta>` (`cspPlugin.ts:116-137`): `frame-ancestors` and XFO are ignored in meta; GitHub Pages sets no headers | Finding 5. Keycloak pages are protected (live P28). |
| R-38 | OIDC Core §3.1.2.6 / `prompt=none` | Silent auth errors handled without loops | Met | live P27 (`login_required`, with `iss`); `keycloak.ts:433-448` once per tab session | |
| R-39 | OIDC Core §3.1.2.1 `max_age`, `auth_time` | Recency claim available | Met | `auth_time` + `acr` + `sid` present (live P9/P10); unused by backend (R-18) | |
| R-40 | RFC 9700 §2.1.1/§2.6; DPoP RFC 9449; ASVS 10.3.5/10.4.14 (L3) | Sender-constrained access tokens | Not met (L3, out of scope) | `dpop.bound.access.tokens=false` (live client JSON) | Keycloak supports DPoP (discovery). |
| R-41 | WebAuthn L2/L3 | Passkey step: user verification, rpId | Met | `user_verification_requirement="required"`, `relying_party_id` pinned `main.tf:171-198` | Session is not bound to the credential (standard). |

## 3. Findings (ranked)

No Critical findings.

### High

**1. Refresh-token rotation is off for the public SPA client** (R-07).
Scenario: an XSS on any page of the origin, or a hostile script on a sibling Pages site (findings 5 and 6), reads a refresh
token from memory once; because the same token stays valid and refreshes without limit until the SSO session ends
(live P12), the attacker uses it in parallel to the victim for up to the SSO max (10 h) without being detected.
RFC 9700 §2.2.2 ("MUST be sender-constrained or use refresh token rotation"), the browser-apps draft §6.3.2.3 and
ASVS 5.0 10.4.5 (L1) all require rotation here. Recommendation: apply the existing opt-in
(`revoke_refresh_token = true`, `refresh_token_max_reuse = 1`; self-host `REVOKE_REFRESH_TOKEN=true`). The design doc
already analysed concurrency (one keycloak-js instance per tab). Not changed here: it affects every live session at
the next refresh. Effort: S (config) + one live smoke test. Practical risk today is Medium because tokens are memory-only.

### Medium

**2. `offline_access` can be requested by the SPA client** (R-11). Live P18: `scope=openid offline_access` on the public
client returned an `Offline` refresh token valid 30 days (`refresh_expires_in=2592000`), which survives logout-less
inactivity and the 10 h SSO max. The SPA never asks for it (`main.tf:126` says so) but nothing forbids it, and a crafted
login link, or any script on the origin, can mint one. Recommendation: remove `offline_access` (and `address`, `phone`,
`microprofile-jwt`) from the client's optional scopes with `keycloak_openid_client_optional_scopes`, list exactly what the
SPA uses. Effort: S; must be applied authoritatively (the resource replaces the list), so test with `terraform plan` first.

**3. API accepts an access token for up to 5 minutes after logout / user disable** (R-15/R-16).
Live: after the proper logout, `userinfo` answered 401 while the (unexpired) access token still verifies offline. For a
trip-planner API this is the standard trade-off (SESSION-MANAGEMENT §3 says so), but ASVS 7.4.1 (L1) asks for a revocation
method for self-contained tokens. Cheap, targeted option: for the few sensitive endpoints (password change, account
deletion, e-mail verify) additionally require the `sid` to be alive (Keycloak `userinfo` or introspection through the
internal URL, cached 30 s). Effort: M. Alternative: accept and record the decision (ASVS 7.1.1 asks for a documented
justification).

**4. Account recovery does not end existing sessions of a verified account** (R-17).
`resetKeycloakPassword` only logs the user out when the account was never verified (`keycloak-admin.ts:258-275`).
Scenario: a phone is stolen while signed in; the owner runs "recover account" from another device and sets a new
password; the thief's session (and refresh token, finding 1) keeps working until SSO idle/max (up to 10 h, indefinitely
with activity up to the max). ASVS 7.4.3 (L2). Recommendation: always `POST /admin/realms/<r>/users/<id>/logout` after a
successful recovery (the signed-in change already does the per-session variant). Effort: S + test. Not changed: it signs
the user out on their other devices, an intended but visible behaviour change for the owner to approve.

**5. App pages are served without framing/inline-script protection** (R-37, XSS exposure of in-memory tokens).
GitHub Pages cannot set headers and CSP in a `<meta>` cannot carry `frame-ancestors`; the policy also allows
`script-src 'unsafe-inline'` (`cspPlugin.ts:123`, accepted trade-off T-20-03-02). Scenario: any other site frames
`dashboard.html` (clickjacking on trip deletion), and an injected inline script can read tokens from keycloak-js memory.
Recommendation: hash/nonce the two inline FOUC scripts and drop `'unsafe-inline'` (M); to get real headers
(`frame-ancestors 'none'`, `Referrer-Policy`, `Permissions-Policy`) serve the SPA through the existing Caddy (S-M, deploy
change). Keycloak's own pages are protected (XFO + frame-ancestors, live P28).

**6. Shared Pages origin** (R-09/R-37). `https://manudubo.github.io` is the origin of every Pages site of that account
(`config/deploy-defaults.json` `pagesOrigin`, used in `main.tf:23` and CORS `cors.ts:66`). Any other repository site under
it shares localStorage (the `kc-callback-*` PKCE entries, the session hint), can open or frame this app same-origin and
read its in-memory tokens, and is trusted by the API's CORS list and Keycloak web origins. Recommendation: do not host
less-trusted content on that account's Pages, or move the app to its own origin (custom domain or Caddy). Effort: S
(policy) / M (move). Conditional: Low if the account only hosts this app.

### Low

**7. Sensitive operations never look at `auth_time`/`acr`** (R-18). The mailbox OTP is the compensating control and the
Keycloak-page bypass is capped at 120 s; the backend would accept an OTP-confirmed change on a day-old session. ASVS
7.5.1/10.3.4 (L2). Recommendation: in `password-change` reject when `auth_time` is older than N minutes with a code the UI
maps to "sign in again" (the UI path exists for `kc_action`). Effort: S-M.

**8. Logout depends on holding an `id_token_hint`** (R-14). Without it Keycloak shows a confirmation page and leaves the
session alive (live P19/P20; same as spec §2 "MUST ask the End-User"). keycloak-js always has it after a code exchange, so
the normal path is fine, but: (a) a failed/expired hint is not exercised (UNVERIFIED), (b) a hint-less logout looks
successful to the app (it posts the `logout` signal after navigation, `keycloak.ts:619-621`). Recommendation: a test with
an expired hint (§5) and, as belt and braces, revoke the refresh token (RFC 7009) before navigating (live P15-P17: ends
the session on 26.6.1). Effort: S.

**9. Browser storage on shared devices** (R-09, R-23). (a) keycloak-js keeps the PKCE verifier + nonce in localStorage up to
1 h (library design; XSS- and sibling-origin-readable); (b) per-account keys (`travelmap.passkeyCampaign.<sub>`,
`travelmap.emailVerified.<sub>`) and the `pnk_<sub>` cookie (no `Secure`, `Path` defaults to the page directory, 30 days,
contains the Keycloak user id) survive logout, so the next person on a shared browser can tell which accounts used it. None
is a secret. Recommendation: clear the per-user keys in `logout()`, add `Secure` when `location.protocol==='https:'`,
`Path=/PruebaMapJapan/`. Effort: S. Not fixed here to keep the commits to security-relevant, single-purpose changes with
clear failure scenarios; the cookie fix needs a jsdom https test harness.

**10. No rate limit in front of Keycloak's login endpoints** (R-34). Brute-force detection is per user; credential
stuffing across many users, or the registration endpoint, is bounded only by Keycloak. Caddy has no limiter configured
(`snippets.caddy:70-89`). Effort: M (rate-limit module or Tailscale/Funnel-side). Documented residual in SELF-HOSTING.

**11. No session list / concurrent-session policy** (R-20). ASVS 7.1.2, 7.5.2 (L2). Keycloak's account console shows
sessions; link it from the profile page and write the policy ("unlimited, ended by logout / password change").
Effort: S.

**12. Library validation gaps** (R-05, R-06). keycloak-js 26.2.4 validates only `nonce` of the ID token and ignores `iss`
in the response. Single issuer, TLS to the configured token endpoint: low. Re-evaluate on adding a second IdP.

**13. `Bearer` scheme is case-sensitive** (`auth.ts:43`; pinned by `auth.test.ts` "lower-case scheme"). RFC 9110 §11.1 says
auth schemes are case-insensitive. No client in this repo sends it; fix and invert the test if a third-party client is
ever supported. Effort: XS.

### Info

* Cookies of Keycloak are `SameSite=None; Secure` (needed for the cross-site silent iframe). Safari and Firefox block
  third-party cookies by default; Chrome kept them (secondary sources, search 2026-10): hence G7 (§4 of the design doc).
* SESSION-MANAGEMENT.md drifts from the code in three places (update when convenient, SESS-AUDIT-12): (1) §3 lists the API
  checks as "signature, issuer, `exp`, `azp`"; code also checks `typ`, `aud`, `nbf`, `iat`, `crit`; (2) §1 says storage never
  holds token material: true for tokens, but the PKCE verifier/nonce are in localStorage (finding 9); (3) §3 calls
  `/revoke` "redundant": live P15-P17 show on 26.6.1 that revoking the refresh token also ends the SSO session.
* `frontchannelLogout` / backchannel logout: not configured and not needed (R-25).
* Login OTP endpoints (`/api/auth/otp-request|verify`) return success without binding anything to the session; their
  authorization role was not audited here (UNVERIFIED).

## 4. What we deliberately do differently, and why

| Choice | Standard-preferred | Why it is acceptable here | Residual |
|---|---|---|---|
| SPA public client with memory tokens | BFF (browser-apps draft §6.1) | Static hosting (Pages), no server session; tokens 5 min; PKCE S256 enforced server-side; no payment/sensitive data class. | XSS can read tokens; mitigated by short life, finding 1/5 fixes. |
| No `check_session_iframe` | OIDC Session Management 1.0 | It needs a third-party cookie, fails where silent SSO fails; replaced by signals, refresh, bfcache revalidation. | Cross-tab logout noticed within one refresh when storage is blocked. |
| No front/back-channel logout | OIDC Front/Back-Channel Logout | No server-side RP session to terminate. | None. |
| Stateless JWT verification | Introspection per request (RFC 7662) | Cloudflare/Node edge, no extra Keycloak hop; 5 min tokens. | Finding 3. |
| `silentCheckSsoFallback:false` | keycloak-js default redirect | Registered redirect URIs are exact; fallback would use unregistered URLs. G7 does the one-shot `prompt=none` instead. | One extra redirect for ITP browsers. |
| Mailbox OTP instead of re-auth for password change | ASVS 7.5.1 full re-authentication | Passkey-first accounts have no password to re-enter. | Finding 7. |
| No automatic redirect on 401 | Typical SPA redirect to login | Prevents redirect loops (G5). | None. |

## 5. Unverified items and how to verify

**Verified since the audit**

| Item | Result |
|---|---|
| `id_token_hint` that has expired still logs out (SESS-AUDIT-08) | **VERIFIED** on Keycloak 26.6.1 by `tests/e2e/idp-session-hardening.spec.ts` (client `access.token.lifespan` = 5 s for one sign-in, restored afterwards; waits until the ID token's `exp` has passed): `end_session` with the expired hint answers **302** straight to the registered post-logout URI, the SSO session is gone and the refresh token answers 400 `invalid_grant`. The hint only identifies the session; Keycloak does not enforce its `exp`. No code change needed. |

**Still unverified**

| Item | How |
|---|---|
| Real https cookie attributes (`Secure`, `SameSite`, `__Host-`/path) in production | `curl -si https://<host>/auth/realms/japan-trip/protocol/openid-connect/auth?...` and read `Set-Cookie`. Only plain http on loopback was probed. |
| Safari ITP / Firefox strict: silent iframe fails, G7 recovers | Real device matrix (already listed as unverified in SESSION-MANAGEMENT §7). |
| Chrome third-party cookie status | Secondary sources only; check Chrome release notes before relying on it. |
| NIST SP 800-63B-4 timeout numbers (AAL2 24 h absolute / 1 h inactivity recalled) | Fetch `pages.nist.gov/800-63-4/sp800-63b.html` (the `/sessions/` URL returned 404); compare with SSO 30 m / 10 h (stricter, so compliant if recalled correctly). |
| `Vary: Origin` on CORS responses | `curl -i -H 'Origin: https://manudubo.github.io' <api>/api/health` and a second origin; expect `Vary: Origin`. |
| Logout button on every authenticated page (ASVS 7.4.4) | UI walk-through / Playwright assertion. |
| `KEYCLOAK_IDENTITY` rotates on re-authentication (ASVS 7.2.4) | Log in twice in one jar and diff the value. |
| Production proxy headers end to end | `curl` through Funnel: `Strict-Transport-Security`, absence of `Server`, `X-Forwarded-*` effects in `ssl_required=all`. |
| Login OTP endpoints' authorization role | Trace `dashboard.ts` usage. |
| Offline-session cleanup after probe P18 | The probe revoked its offline token; confirm in admin console (throwaway realm only). |

## 6. Live verification record (Keycloak 26.6.1 `start-dev`, realm `japan-trip` applied from this Terraform, http loopback)

Probe script (stdlib Python, repeatable, outside the repo): drives the real login forms with a hand-rolled cookie jar
(Python's jar refuses `Secure` cookies over http) and calls the discovery, authorize, token, revoke, userinfo and
end_session endpoints. Admin reads via `master` `admin-cli`. Nothing in the realm was changed; probe P18 created and then
revoked one offline token. Observed output (abridged):

```
P1  authorize without code_challenge     302 #error=invalid_request&error_description=Missing parameter: code_challenge_method&iss=...
P2  code_challenge_method=plain          302 #error=invalid_request ... method is not matching the configured
P4  wrong code_verifier                  400 invalid_grant "PKCE verification failed: Code mismatch"
P5  same code, right verifier, after P4  400 invalid_grant "Code not valid"        (code burned by the failed attempt)
P6  no code_verifier                     400 invalid_grant "PKCE code verifier not specified"
P7  Set-Cookie AUTH_SESSION_ID=..;Secure;HttpOnly;SameSite=None
    KEYCLOAK_IDENTITY=..;Secure;HttpOnly;SameSite=None   (no Max-Age)
    KEYCLOAK_SESSION=..;Max-Age=36000;Secure;SameSite=None
P8  token: Cache-Control: no-store, Pragma: no-cache, ACAO http://localhost:5173, ACAC true
P9  access token: typ Bearer, azp+aud japan-trip-frontend (+account), sid, auth_time, acr 1, header RS256/JWT/kid
P10 id token: typ ID, aud japan-trip-frontend, nonce echoed, sid, at_hash
P11 expires_in 300, refresh_expires_in 1800, refresh typ Refresh
P12 same refresh token used twice -> 200, 200            (rotation off)
P13 token endpoint, Origin https://evil.example -> 200 without Access-Control-Allow-Origin
P15-17 /revoke refresh_token -> 200; refresh -> 400 "Session not active"; userinfo with the access token -> 401
P18 scope=offline_access -> Offline refresh token, refresh_expires_in 2592000
P19 logout, client_id + registered URI, no hint -> 200 confirmation page; P20 refresh still 200 (session alive)
P21 hint + unregistered URI -> 400 page; P21b refresh 200
P22 hint + registered URI -> 302 .../index.html; P23 refresh 400; P24 userinfo 401
P25 garbage hint -> 400 page
P26 3p-cookies/step1.html: CSP "frame-src 'self'; object-src 'none';" (no frame-ancestors/XFO: embeddable)
P27 prompt=none, no session -> 302 ?error=login_required&iss=...
P28 login page: XFO SAMEORIGIN, CSP frame-ancestors 'self', Cache-Control no-store, Referrer-Policy no-referrer
P29 unregistered redirect_uri -> 400; P30 registered URI + "?x=1" -> 400
P31 response_type=token -> #error=unauthorized_client; P32 password grant -> unauthorized_client
```

Realm reads: `sslRequired=external` (local profile; production forces `all` by precondition `main.tf:216`),
`bruteForceProtected=true`, `permanentLockout=false`, client `publicClient=true`, `standardFlowEnabled=true`,
`implicitFlowEnabled=false`, `directAccessGrantsEnabled=false`, `frontchannelLogout=false`,
`optionalClientScopes=[address, phone, offline_access, organization, microprofile-jwt]`, `use.refresh.tokens=true`,
`dpop.bound.access.tokens=false`. Discovery: `code_challenge_methods_supported=[plain,S256]` (server-wide; the client pins
S256), `authorization_response_iss_parameter_supported=true`, `check_session_iframe` advertised but unused.

## 7. Fixes made in this change (each its own commit, tests included)

1. `5244da3` Send `WWW-Authenticate: Bearer` on the 401 for a missing bearer token (R-26). Test: `backend/src/middleware/auth.test.ts`.
2. `abcd3b4` Bound the JWKS fetch (5 s `AbortSignal.timeout`) and reject unknown `crit` headers (R-27/R-28). Tests: same file (two new cases).
3. `861b0b7` Service worker never intercepts requests carrying `Authorization` (R-31). Test: `frontend/tests/sw-authorization-bypass.test.ts`.

Not changed on purpose: Keycloak lifetimes, rotation, scopes, redirect URIs, relying party id, anything that signs users out.

Round 2 (owner delegated the decisions; each its own commit, tests included):

| ID | What changed | Evidence |
|---|---|---|
| SESS-AUDIT-01 | `revoke_refresh_token` defaults to true (reuse 1) in Terraform, `keycloak-apply.sh`, `.env.example`, SELF-HOSTING | `terraform test`, `scripts.test.sh`, `idp-session-hardening.spec.ts` (real Keycloak). Observed: reuse is counted only for the most recently used token; an older token is still accepted once a newer one was used |
| SESS-AUDIT-02 | `keycloak_openid_client_optional_scopes` empty for the SPA client | tftest, real spec (`invalid_scope` for `offline_access` at authorize and token endpoint) |
| SESS-AUDIT-03 | Recovery ends all sessions, verified accounts included | backend tests, real recovery spec (sessions 0, refresh `invalid_grant`) |
| RI-01 | Per-user security epoch `users.tokens_valid_after` (migration 0013): API refuses tokens issued before a recovery (`401 token_revoked`) | backend integration (squat case 403 to 401, fresh token 200), migration + guard tests, real spec |
| IAM-B01 | A changed address clears `email_verified_at` (unless the token says verified) and pending OTP codes | `email-verification.test.ts` |
| IAM-B05 | `exp <= now` is expired; payload must be an object | `auth.test.ts` (frozen clock) |
| SESS-AUDIT-08 | Expired `id_token_hint` verified (section 5); no code change | real spec |
| SESS-AUDIT-09 | Per-account localStorage keys cleared at logout; `pnk_<sub>` cookie gets `Path` and `Secure` on https. **Deviation:** the cookie is not deleted at logout (it is the only throttle of the once-per-device passkey nudge; deleting it would re-nudge at every sign-in) | jsdom http/https units, mocked-IdP e2e, real-stack logout journey |
| SESS-AUDIT-12 | Three doc drifts fixed in SESSION-MANAGEMENT.md | review |
| SESS-AUDIT-13 | `Bearer` scheme is case-insensitive (one space still required) | `auth.test.ts` |

### Decisions (owner, delegated)

* **SESS-AUDIT-04, accepted.** The up-to-5-minute window in which the API accepts an access token after logout is
  accepted and documented: short-lived stateless access tokens (RFC 9068, RFC 9700) revoke by short lifetime.
  Sensitive endpoints do not rely on revocation: they rely on the mailbox OTP and the short lifetime. The window is NOT
  accepted across an account recovery (RI-01, above).
* **SESS-AUDIT-05, done afterwards.** `script-src` is `'self'` plus a hash of the single inline theme bootstrap (`cspPlugin` hashes the final HTML and fails the build on any inline `on*=` handler). `frame-ancestors` cannot be set from a `<meta>` and GitHub Pages sends no headers: clickjacking protection needs a CDN or proxy in front of Pages (tokens stay in memory only).
* **SESS-AUDIT-06, accepted risk.** The shared `manudubo.github.io` origin stays, on the condition that **no untrusted
  JavaScript is ever hosted under `manudubo.github.io`** (any Pages site of the account shares storage and can read the
  in-memory tokens of a same-origin page).
* **SESS-AUDIT-07, not required.** The mailbox OTP is the re-authentication for a password change; `auth_time` is not
  checked.

## 8. Proposed requirement IDs

| ID | Finding | Sev |
|---|---|---|
| SESS-AUDIT-01 | Turn on refresh-token rotation (`revoke_refresh_token`, max reuse 1) and smoke-test it live | High |
| SESS-AUDIT-02 | Remove `offline_access`/unused scopes from the SPA client's optional scopes | Medium |
| SESS-AUDIT-03 | End all other sessions after a successful account recovery | Medium |
| SESS-AUDIT-04 | Decide: accept the 5-minute access-token window or check `sid` liveness on sensitive endpoints | Medium |
| SESS-AUDIT-05 | Drop `'unsafe-inline'` scripts and serve the SPA with real headers (`frame-ancestors`) | Medium |
| SESS-AUDIT-06 | Resolve the shared `github.io` origin (policy or own origin) | Medium |
| SESS-AUDIT-07 | Require recent `auth_time` for password change | Low |
| SESS-AUDIT-08 | Test expired `id_token_hint` logout; revoke refresh token on logout | Low |
| SESS-AUDIT-09 | Clear per-user client storage on logout; `Secure`/`Path` on `pnk_<sub>` cookie | Low |
| SESS-AUDIT-10 | Rate limit in front of Keycloak login/registration | Low |
| SESS-AUDIT-11 | Session list / concurrent-session policy (link account console) | Low |
| SESS-AUDIT-12 | Update SESSION-MANAGEMENT.md drift (§3 checks, storage claim, `/revoke`) | Info |
| SESS-AUDIT-13 | Case-insensitive `Bearer` scheme | Info |
| SESS-AUDIT-14 | Run the §5 unverified checks (https cookies, ITP devices, NIST numbers, Vary) | Info |
