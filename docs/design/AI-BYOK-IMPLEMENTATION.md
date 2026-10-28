# AI itinerary (BYOK): what was built and what is unverified

Task AI-BYOK-01. Implements design A of `AI-ITINERARY-BYOK.md` (browser calls the provider with the user's own key; key in memory per tab; mandatory preview; one validated import endpoint).

## Built

* `frontend/src/data/aiProviders.ts`: provider registry (Gemini, OpenAI, OpenRouter). Single source for adapters, picker and CSP.
* `frontend/src/modules/ai/`: `keyStore` (memory only, cleared on `pagehide` and logout), `prompt`, `providers` (adapters, typed errors, size and time caps, key scrubbing), `draft` (untrusted-output validation), `plan` (orchestration).
* `frontend/src/pages/aiPlanner.ts`, `aiPlannerView.ts`: dialog opened by "Plan with AI" in the create-trip modal. Model text is only ever set with `textContent`/`value`.
* `frontend/build/cspPlugin.ts`: `connect-src` gains the three exact origins, on `dashboard.html` only (the design doc did not ask for a per-page flag; this is least privilege).
* `POST /api/trips/import` (`backend/src/validation/import.ts`, `db/queries/import.ts`, `routes/trips.ts`): same field rules as the editor routes, caps (20 destinations, 31 days per stop, 12 activities per day, 120 days and 600 activities total), date coherence, 256 KB body cap, per-IP 20/h and per-user 10/h limits. Order, colours, URLs and `is_public` are never taken from the input.
* `contracts/ai-draft-corpus.json`: browser check and server schema held to the same verdicts.

## Decisions to confirm

* Atomicity: a transaction on node-postgres (self-hosted). The Neon HTTP driver has no interactive transactions, and `tests/system/neon-http.test.ts` forbids them, so there the trip row is deleted if a later insert fails (a process crash in between would leave a partial trip). I added one narrow exception to that static audit for `db/queries/import.ts`; a test shows the Neon path never opens a transaction.
* `tests/autofill-attributes.test.ts` now exempts `pages/aiPlanner.ts`: the provider key field is `autocomplete="off"` by the owner's rule, unlike account passwords.
* Anthropic was left out (needs the `anthropic-dangerous-direct-browser-access` header; one fewer host). Adding it is one registry entry plus an adapter style.

Service worker: `public/sw.js` returns early for any non-GET request (line 105), so provider POSTs are never cached.

## Unverified against real providers

* Only the CORS preflight was checked (curl, 2026-10-27): all three answered with an allow-origin and the headers the adapters send. No real generation with a real key was made.
* Request fields: Gemini `systemInstruction`, `generationConfig.responseMimeType`, `maxOutputTokens`; OpenAI `response_format`, `max_completion_tokens`; OpenRouter `max_tokens`. Default model ids (`gemini-2.0-flash`, `gpt-4o-mini`, `openai/gpt-4o-mini`) may be retired; the model field is editable.
* Whether `Retry-After` is readable from the browser (not CORS-safelisted), so the wait hint may be absent.
* Quotas and free tiers: nothing is promised in the UI.
* Real model output quality, and how often it fails the checks.
* Not run in a real browser (jsdom only); no Playwright spec.
