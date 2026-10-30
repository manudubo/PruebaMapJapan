# AI itinerary generation with the user's own key (BYOK)

Status: analysis only, for the owner's go/no-go. No code, dependency, CSP or migration change follows from this document. Date: 2026-10-27. Task DESIGN-GEMINI-01, part 1 of 4. Source of the idea: `docs/audits/2026-10-26-AUDITORIA-GEMINI.md` section 14.

Every statement carries a tag:

* VERIFIED: read in this repo at the commit this branch is based on (file given).
* SOURCED: stated by a page I fetched or searched on 2026-10-27 (link given).
* ASSUMED: my inference; not checked.
* not verified: I tried and could not confirm it.

## 1. Summary

The audit proposes a "Plan with AI" button: the user pastes a key, the browser sends it to our backend in an `X-User-AI-Key` header, the backend calls the provider and writes the trip. It calls this "zero-knowledge". **That is wrong.** A key that arrives in a request header is read by our server process, and by every layer that logs headers on the way (VERIFIED: the Caddy `access_log` snippet, `deploy/selfhost/caddy/snippets.caddy` line 10, writes JSON logs to stdout; ASSUMED: Caddy's JSON log includes request headers and redacts only a fixed set such as `Authorization` and `Cookie`, so a custom `X-User-AI-Key` would be written in clear; check against the running Caddy before any proxy design). "Stateless" is true (we do not store it); "zero-knowledge" is not. The honest wording for design B is "the server sees the key for the duration of the request and promises not to keep it".

Three designs, all at zero cost to the owner:

| | A. Browser calls the provider | B. Stateless server proxy | C. OpenRouter OAuth PKCE |
|---|---|---|---|
| Server sees the key | No | Yes (in memory, and in any log that records headers) | No, if the browser makes the exchange and the calls |
| New server code | One validating endpoint for the result (or none, see 5) | Proxy, redaction, allow-list, rate limit, timeouts | Same as A |
| CSP change | `connect-src` gains the provider hosts | None | `connect-src` gains `openrouter.ai` |
| Owner cost | 0 | 0 in money; CPU and open sockets for long model calls | 0 |
| Main risk | Key stored in the browser; XSS reads it | We become a place where keys pass; logging mistake leaks them | Key still ends up in browser storage; depends on one third party |

Recommendation (section 9): **go for A, as the only provider path in v1, with the key kept in memory per tab; C as a later add-on to A (it only changes how the key is obtained); no-go for B.**

## 2. What exists today (VERIFIED)

* Tokens are held in memory only; the audit forbids token storage in `localStorage`/`sessionStorage` (`docs/design/SESSION-ARCHITECTURE-DECISION.md` section 1; `frontend/src/auth/keycloak.ts`). Storage that exists is a timestamp hint (`SESSION_HINT_KEY`), a return-to path and a recovery marker; logout runs `clearUserStorage()` over a list of key prefixes (`frontend/src/auth/clientState.ts`).
* CSP is generated at build time by `frontend/build/cspPlugin.ts`. `connect-src` is `'self'`, the API origin, the Keycloak origin, and the static list `CONNECT_SRC_STATIC` (allorigins, corsproxy, open-meteo, fonts). Missing API or Keycloak origins fail the build unless `CSP_ALLOW_MISSING_ORIGINS=true`. The tests are `frontend/tests/csp-plugin.test.ts`, `tile-guard.test.ts` and `tile-provider.test.ts`.
* The trip tree is `trips -> destinations -> days -> activities` plus one `hotels` row per destination (`backend/src/db/schema.ts`). Coordinates are `numeric(10,7)` with a DB range check (migration 0006).
* Validation lives in `backend/src/validation/schemas.ts` (Zod): `CreateTripSchema`, `CreateDestinationSchema`, `CreateDaySchema`, `CreateActivitySchema`, `UpsertHotelSchema`. It already rejects NUL characters, non-decimal and out-of-range coordinates, non-http(s) URLs (`javascript:`), bad clock times, and an end date before the start date.
* All trip routes sit behind `authMiddleware`, `ensureUserProvisioned` and `requireVerifiedEmail`, with per-IP and per-user rate limits (`backend/src/routes/trips.ts`, `backend/src/middleware/rate-limit.ts`). Every ownership check is "trip id and owner in one query" (SEC-22: foreign trip looks like a missing one).
* The logger scrubs `Authorization` bearer values and a list of sensitive keys (`backend/src/observability/logger.ts`); it has no rule for an AI key.
* No AI code, no provider host, no `X-User-AI-Key` exists anywhere in the repo.

## 3. Threat model

Assets: the user's provider key (costs the user money; does not give access to a TravelMap account), the user's trip data, the owner's server and its single IP.

| Threat | A | B | C |
|---|---|---|---|
| Our server or logs leak the key | Not possible by construction | Possible; needs redaction work and review | Not possible |
| XSS on our origin reads the key | Yes if the key is in storage or memory | Same | Same |
| Malicious model output reaches the DOM | Same in all three | | |
| Prompt injection from content the user pastes | Same in all three | | |
| Our server is used as an open relay (SSRF, spam) | No | Yes unless host allow-list | No |
| Provider abuse hits our IP reputation | No | Yes (all calls come from one IP) | No |
| A provider changes CORS or key rules | Breaks that provider | Unaffected | Breaks C |

XSS is the case that decides the storage question, section 5.

## 4. Design A: the browser calls the provider directly

Flow: user opens the dialog, pastes a key (or, later, connects via C), the browser sends the prompt and the response schema to the provider, validates the answer, shows a **preview**, and only on confirmation sends the validated tree to our API. The server never learns that an AI was involved.

Provider facts:

* Anthropic: browser calls need the header `anthropic-dangerous-direct-browser-access: true` (SOURCED: https://simonwillison.net/2024/Aug/23/anthropic-dangerous-direct-browser-access, a 2024 blog; not verified against Anthropic's current docs). The name is a warning, not a technical barrier.
* Google Gemini, OpenAI, Groq, DeepSeek: whether each answers CORS preflight from an arbitrary origin and which header carries the key: not verified. Test with `curl -i -X OPTIONS` and an `Origin` header before listing a provider. Treat every provider as unsupported until that one command passes.
* Gemini free tier: the audit says "15 RPM / 1,500 RPD". Search results on 2026-10-27 disagree: a December 2025 report says 20 requests per day for 2.5 Flash, other guides say 250 per day, one third-party page says about 1,500 (SOURCED, unreliable: https://www.technobezz.com/news/google-slashes-free-gemini-api-requests-to-20-per-day-2025-12-20-gl06; Google says limits are per project and vary by model, https://ai.google.dev/docs/increase_quota). **The audit's number is not usable.** The feature must not promise a free quota; it must say "your key, your provider's limits".

CSP and tests (VERIFIED structure, proposal):

* Add provider hosts to a new constant next to `CONNECT_SRC_STATIC` in `frontend/build/cspPlugin.ts`, for example `AI_PROVIDER_ORIGINS` (`https://generativelanguage.googleapis.com`, `https://api.openai.com`, `https://api.anthropic.com`, `https://openrouter.ai`; the exact list is the set that passed the preflight test above). Keep one source of truth, as `src/data/tiles.ts` does for tiles, and import it from the UI so the dialog cannot offer a host the CSP blocks.
* Extend `frontend/tests/csp-plugin.test.ts` to pin the list (no wildcard, https only, no provider outside the constant) and add a test that every host the UI offers is in `connect-src`.
* Cost of widening `connect-src`: an XSS payload could use those hosts as an exfiltration channel (it can send data to a provider with its own key). ASSUMED to be a small increment: allorigins.win and corsproxy.io are already in the list and are far worse relays. Note it in the CSP comment.
* A Service Worker must not cache provider responses (they carry the user's prompt). `public/sw.js` should be checked for a rule that only caches same-origin GETs: not verified here.

Persistence of the result: reuse the normal authenticated routes. Two shapes:

1. N calls to the existing endpoints (trip, then destinations, then days, then activities). No new server surface, but a failure mid-way leaves a half trip, and the per-user create limits will bite (a 10-day trip is about 60 calls).
2. One new `POST /api/trips/import` taking the whole tree, validated with the same Zod schemas and written in one transaction. One new endpoint, no AI code on the server, and it also serves a future "import a trip" feature. **Recommended shape**, rate-limited like trip creation. Whether the existing code already has a bulk write path: not verified.

## 5. Where to keep the key in the browser

The project's posture is: nothing credential-like in web storage (tokens are in memory). A provider key is a different credential (costs money, no account access), but the same XSS that reads it can read it from any storage.

| Option | Survives reload | Survives tab close | Readable by XSS | Fits the current posture |
|---|---|---|---|---|
| In memory, per tab | No | No | Yes, while the tab lives | Yes, same as tokens |
| `sessionStorage` | Yes | No | Yes | Partly: the repo already uses it for non-secret markers |
| `localStorage` | Yes | Yes | Yes, any time, from any tab | No |
| Not stored, paste each time | n/a | n/a | Only while typed | Yes; the browser's password manager can fill it |

Recommendation: **in memory per tab**, held in a module variable that is cleared on logout and on `pagehide`. It costs the user one paste per session, which password managers soften. Offer `sessionStorage` only if testing shows users lose the key on reload while a long generation runs; never `localStorage`. If any storage is ever used, its key prefix goes into `USER_STORAGE_PREFIXES` so `clearUserStorage()` removes it on logout, and a test pins it. Never put the key in a URL, a cookie or the service-worker cache. Tell the user in the dialog that the key stays in this tab and that a restrictive key (per-app, with a spend cap) is better than a master key.

## 6. Design B: stateless server proxy

Only worth it for a provider that fails the CORS test in A. Honest description to show the user: "Your key is sent to our server, used for this one request, and not stored. Our server can see it."

Requirements if built:

* Header, not body or query string; the route must not use the generic request-body logger. Add the header name to the logger's redaction list and to a Caddy `log` redaction (the JSON access log is the likely leak, section 1). Add a test that sends a canary key and greps the captured log output.
* Provider allow-list in code (exact hostnames, https, no redirects followed, no user-supplied URL). The user picks a provider id; the server maps it to a fixed base URL. This removes SSRF by design.
* Rate limit per user and per IP (`rateLimit(POLICIES...)` pattern), a hard timeout, a maximum response size, and a concurrency cap, because one call can hold a socket for tens of seconds on the owner's single server.
* No retry that re-sends the key after a 401; no key in error messages; the response never echoes the header.
* Same output rules as section 8, then the same import endpoint as in section 4.

Costs: a new place where third-party secrets pass, a standing review burden, and egress from the owner's IP. Benefit: works for providers without CORS, and keeps the provider call out of the page's CSP. For a hobby-scale, trust-sensitive project that benefit is small.

## 7. Design C: OpenRouter OAuth PKCE

Endpoints and flow, from OpenRouter's current docs (SOURCED: https://openrouter.ai/docs/guides/overview/auth/oauth, fetched 2026-10-27):

1. Redirect the user to `https://openrouter.ai/auth` with `callback_url`, `code_challenge`, `code_challenge_method=S256`, and optionally `state` and `key_label`.
2. OpenRouter redirects back to `callback_url` with `?code=...`. A headless mode without `callback_url` shows the code to paste; it requires a challenge and the code expires after 10 minutes.
3. Exchange: `POST https://openrouter.ai/api/v1/auth/keys`, `Content-Type: application/json`, body `{ code, code_verifier, code_challenge_method }`. The documented response field is `key`.

What the audit got right: the authorize URL, the S256 method, the exchange endpoint and the `key` result all match the docs. What it did not say or got wrong:

* The result is a long-lived API key, not an OAuth access token with a scope or an expiry. After step 3 the key has exactly the same storage problem as a pasted key (section 5). PKCE protects the exchange, not the key afterwards.
* `state` is optional and not returned on denial or in headless mode; we must generate and check our own CSRF value.
* The page documents no key limits and no revocation flow, and no CORS statement for the exchange endpoint. Whether the browser may call `/api/v1/auth/keys` cross-origin: not verified (the docs' own examples use browser `fetch`, which suggests yes). Whether a spend limit can be set on the issued key: not verified. The audit claims the user can cap spend and revoke from the OpenRouter panel; not verified in the page I read.
* The audit's free-model claims (`:free` models usable with a zero balance, the three model ids listed) are not on the page I read and model ids churn: not verified. Do not hard-code model ids.
* The page states no HTTPS or allow-list rule for `callback_url`; localhost works on any port. In this repo a callback needs a real page: the MPA has no router, so it would be a new HTML entry (for example `openrouter-callback.html`) added to the Vite inputs, the service-worker rules and the base-path handling (`/PruebaMapJapan/` vs `/`).

C is therefore "A with a nicer way to obtain the key". It adds one third party and one callback page, and needs `https://openrouter.ai` in `connect-src`.

## 8. Output contract, validation and trust (all designs)

Structured output. Ask the provider for JSON that matches a schema derived from the existing Zod schemas rather than a second hand-written one: build one Zod `AiTripDraft` that composes `CreateTripSchema` fields, an array of destinations (`CreateDestinationSchema`) each with `days` (`CreateDaySchema`) each with `activities` (`CreateActivitySchema`) and an optional `hotel` (`UpsertHotelSchema`). Put the schema in a module both front and back can import, or generate JSON Schema from it, so the three layers (prompt schema, browser check, server import) cannot drift. Whether the repo can share a module between `frontend/` and `backend/`: not verified; the fallback is the server import endpoint being the only authority and the browser using a looser parse for the preview.

Mapping (provider JSON -> table): trip name/description/dates -> `trips`; `city`, `country`, `lat`, `lng`, dates -> `destinations`; `date`, `label` -> `days` (colour assigned by us, not the model); `name`, `time`, `notes`, `optional`, `lat`, `lng` -> `activities`; `order_index` assigned by us from array position, never taken from the model.

Rules (all must be tests):

1. **Never render model output with `innerHTML`.** Use `textContent` or the existing escaping helpers; the preview is built with DOM nodes. A test feeds `<img src=x onerror=...>` and a `javascript:` link and asserts nothing executes and no element is created from the string.
2. **Output is untrusted input.** It goes through the same Zod schemas as hand-typed data, at the browser and again at the server. Strings are length-clamped (schema maxima already exist), NUL stripped (already rejected), URLs must be http(s) (already enforced) and are not auto-fetched.
3. **Clamp and verify coordinates.** Models invent coordinates. Reject values outside range (the schema already does), and then check each destination against `placeScope` (400 km around the stop, trip countries) and each activity against its destination. Anything farther is dropped to "no coordinates" and flagged in the preview; it is never silently moved. Optionally re-geocode through the existing `/api/geocode` proxy by name and keep the model's coordinates only if they agree within a small radius.
4. **Verify places.** The model may name places that do not exist. Show every AI-added activity as "unverified" with the existing free Google Maps search link (`mapsLink.ts`, no Places API) so the user can check. No claim of accuracy.
5. **Prompt injection.** The only text we send is the user's own request. Do not append fetched web pages, other users' trips or shared-trip text to the prompt. Treat the prompt as the user's data: the system part is fixed, the user part is delimited, and the model is told to return the schema only. Injection cannot be prevented, only contained, so the containment is rules 1 to 4 plus a mandatory preview: nothing is saved before the user confirms.
6. **Size and shape limits** on the draft (for example at most 20 destinations, 31 days per destination, 12 activities per day) so a hostile or looping model cannot create thousands of rows; the import endpoint enforces the same limits.
7. **No tool use, no function calling, no model-chosen URLs** in v1.
8. Dates: validate with the existing `dateOrder` rules; reject drafts whose days fall outside the trip or destination range instead of repairing them.

## 9. Cost and the no-paid-services rule

Rule from `.planning/NEXT-STEPS.md` section 4: Google Places was dropped for cost, and no paid services are to be suggested. Consequences:

* A and C cost the owner nothing: the user pays their provider; the owner's server is not in the call path. Only the single import request reaches the server.
* B costs no money but spends the owner's CPU, sockets and IP reputation; so it is not "zero cost" in the sense that matters on a single self-hosted box.
* The feature must not ship with an owner-paid fallback key, a shared demo key, or a hosted proxy service. If a user has no key, the dialog says so and links to the provider's own key page; the manual editor remains the product.
* Provider terms may restrict a key being used from a third-party web app or require a billing account: not verified; the dialog must not tell users a provider is free (section 4, Gemini quota evidence).
* The OpenRouter route is optional and its free-model behaviour is unverified, so it is not part of the cost argument.

## 10. Slices, if the owner says go

1. Spike (S): CORS preflight test for each candidate provider (the `curl` command in section 4), result written into this document. Exit criterion: at least one provider passes.
2. `POST /api/trips/import` with the Zod draft schema, limits and tests (M). Useful without AI.
3. Dialog: key in memory, prompt, preview with "unverified" markers, confirm (M). `AI_PROVIDER_ORIGINS` and CSP tests land here.
4. Optional: OpenRouter connect (S/M), only after the spike shows its exchange works from a browser.

## 11. What I could not verify

* Browser CORS behaviour and key header of every provider except the Anthropic header (blog source only).
* The current Gemini free quota (sources contradict each other).
* OpenRouter: CORS on the exchange endpoint, key limits, spend caps, revocation, free models with zero balance.
* Caddy's header redaction in the deployed version and config.
* Whether the service worker caches cross-origin POSTs (it should not) and whether a bulk trip write already exists.

## 12. Recommendation

**GO for design A (browser-direct, key in memory per tab, mandatory preview, one validated import endpoint). NO-GO for design B. C is a later add-on, only after its endpoint is shown to work from a browser.** The audit's "zero-knowledge" claim must not be repeated in any user-facing text or code comment.

Exact owner decision needed: "Approve building the AI itinerary dialog as browser-direct calls to providers that pass a CORS preflight, with the key kept in memory per tab and never sent to our server, plus a `POST /api/trips/import` endpoint? Yes / No. If yes: may `frontend/build/cspPlugin.ts` `connect-src` widen to the listed provider hosts?" A "no" to the CSP widening ends the feature, because B is rejected.
