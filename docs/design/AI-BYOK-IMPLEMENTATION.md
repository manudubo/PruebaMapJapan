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
* Request fields: Gemini `systemInstruction`, `generationConfig.responseMimeType`, `maxOutputTokens`; OpenAI `response_format`, `max_completion_tokens`; OpenRouter `max_tokens`.
* Whether `Retry-After` is readable from the browser (not CORS-safelisted), so the wait hint may be absent.
* Quotas and free tiers: nothing is promised in the UI.
* Real model output quality, and how often it fails the checks.
* Not run in a real browser (jsdom only); no Playwright spec.

## Model ids (checked against the official docs on 2026-10-29)

The owner's first real test failed with Google answering that `models/gemini-2.0-flash` is no longer available. Ids churn, so the fix is two parts: current defaults, and a model list loaded from the provider (see below).

Verified in the provider docs:

* Gemini (`ai.google.dev/gemini-api/docs/models`, `/pricing`): current stable `gemini-3.8-flash`, `gemini-3.6-flash`, `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`; `gemini-2.0-flash` and `gemini-2.0-flash-lite` are listed as shut down; `gemini-2.5-*` are restricted to past users. `gemini-3.8-flash` has a free tier, so it is the default.
* Gemini API choice: the Interactions API (`POST /v1beta/interactions`) is recommended for new projects, but the docs say `generateContent` "remains fully supported". It is not required, so the adapter keeps `generateContent` (one request shape, `responseMimeType` already in use). The docs say new features will land on Interactions first; moving there is a later, separate change. The `generateContent` reference still shows `response_mime_type`/`responseSchema` and `maxOutputTokens`.
* Gemini `models.list`: `GET /v1beta/models` with `pageSize` (max 1000) and `pageToken`; each model has `name` (`models/...`) and `supportedGenerationMethods`.
* OpenAI (`developers.openai.com/api/docs/models`, `/deprecations`): current models `gpt-6-astra`, `gpt-6.1-sol`, `gpt-6.1-terra`, `gpt-6-luna`; `gpt-4o-mini` is scheduled for removal on 2027-01-14 with `gpt-6-luna` as the named replacement, so `gpt-6-luna` is the default. `GET /v1/models` objects carry `id`, `created`, `owned_by` and `shutdown_date` only.
* OpenRouter: `GET /api/v1/models` returns `data[]` with `id`, `architecture.output_modalities` and `supported_parameters`. Ids carry an organisation prefix.

Not verified:

* CORS of the three list endpoints from a browser, and a real call with a real key. The list requests use the same origins and headers as the generation calls, whose preflight was checked, but a preflight for `GET` with `x-goog-api-key` / `Authorization` was not repeated for the list paths. No new host is needed, so the CSP is unchanged.
* `gpt-6-luna` accepting `response_format: json_object` and a `temperature` field on Chat Completions (the model page only lists "structured outputs"). The OpenAI body therefore no longer sends `temperature`, which newer OpenAI models may reject.
* The OpenRouter default `openrouter/auto` (the docs fetched did not describe it); after "Load available models" the default is chosen from the real list.
* Whether OpenRouter's list needs a key (the spec suggests so; the adapter sends it).
* Which OpenAI ids from `/v1/models` accept Chat Completions: the list is filtered by name (the endpoint gives no capability field), so an id can still be rejected.

## Choosing a model in the dialog

* "Load available models" (after the key is entered) calls the provider's list (`GET` on the same origin as generation, same key header, so the CSP is unchanged), keeps text-generation models, drops models past `shutdown_date` (OpenAI), and fills a labelled "Available models" select. The default is the registry default if still listed, else the newest plain fast model (Gemini flash, then flash-lite; OpenAI small alias; OpenRouter `openrouter/auto`). The editable text field stays and is kept in sync.
* A 404, or a 400/403/410 whose message says the model is retired or unknown, is the error kind `model_unavailable`: the dialog shows the provider's own message, a specific hint and a "Load available models" button.
* Filtering is by id and by the fields the list returns. Gemini and OpenRouter give capability fields; OpenAI does not, so its filter is by name and an id can still be rejected at generation time (then the retired-model message appears).
* Pagination: Gemini is asked for `pageSize=1000`; `nextPageToken` is not followed.
