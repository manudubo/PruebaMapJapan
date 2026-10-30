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

## Streaming, idle timeout, retries (v4.2.1)

Why: with a Gemini 3.x flash key the dialog ended with "The provider took too long". The models think before they answer and a whole structured trip is a long answer, so one blind 120 s total timeout on a single non-streamed response failed. Later, a real 503 ("This model is currently experiencing high demand") showed that transient overload deserved a retry.

Design (`modules/ai/providers.ts`, `modules/ai/sse.ts`):

* The answer is streamed: Gemini `:streamGenerateContent?alt=sse`, OpenAI and OpenRouter chat completions with `stream: true`. Same hosts, no CSP change (`streamPath` in `data/aiProviders.ts`).
* `SseParser` is a small incremental WHATWG event-stream parser: any chunk boundary (including inside a CR LF pair), multi-line `data:`, `:` comments (OpenRouter keep-alives), BOM, bounded pending line. Bytes are decoded with `TextDecoder` in stream mode, so a multi-byte character cut between chunks is safe.
* Per event: provider error objects (`{ error: { code | status, message } }`) become typed errors with the key scrubbed; Gemini `promptFeedback.blockReason`, `finishReason`; chat `delta.content`, `delta.refusal`, `finish_reason`, `[DONE]`; usage-only chunks (`choices: []`) are ignored; Gemini thought parts (`thought: true`) are skipped.
* The accumulated text gets the same verdicts as before (`MAX_TOKENS` / `length` is `truncated`, safety stops are `blocked`, empty is `bad_response`; a stream that ends without any finish signal is `network`: connection dropped) and then the unchanged strict `parseModelJson` + `validateDraft`. The text cap (`MAX_RESPONSE_CHARS`) applies to the accumulated text, and a line without end is capped too; reading stops at once.
* Timeouts: idle timeout 60 s (reset by every received byte, keep-alive comments included) and an overall cap of 6 min per attempt. A stall says "The provider stopped answering for 60 seconds."; the cap says it was still working after 6 minutes. The Cancel button aborts the fetch and the read at any moment. `listModels` keeps its own plain 120 s timeout (a short GET).
* An OK response whose content type is not `text/event-stream` is still read as one JSON document (the old path), in case a provider or proxy does not stream.
* Retry: a 503 / overloaded / "high demand" error, or a 429 that is not a used-up quota (a `Retry-After` up to 30 s is honoured when the browser can read it; longer ones and quota/billing/daily messages are shown instead), is retried up to 3 times after about 2, 5 and 12 s (each with +-25 % jitter), only while no answer text has arrived, never after Cancel (the wait is abortable, no further request is made). 400/401/403/404 and validation failures are never retried. The dialog says it in words: "The provider is busy. Retrying in 5 seconds (retry 2 of 3)...". Note: this is 3 retries, i.e. up to 4 requests.
* After the retries the error pane keeps the provider's message and offers "Try another model": it lists the models of the key, preselects a different one (a `-lite` / `-mini` / `-nano` sibling first, then the best ranked other model, never the one that failed) and runs the request again.
* Progress: the "working" status region (polite live region) says "Receiving the plan... N characters", refreshed at most once a second; "Elapsed: N seconds" next to it; an indeterminate `progress` element and the Cancel button. Nothing relies on colour. The form warns in text when more than 10 days are requested.

Gemini thinking level: the request sends `generationConfig.thinkingConfig.thinkingLevel = "low"` for ids starting `gemini-3`..`gemini-9` or `gemini-2.5`. A 400 whose message mentions "thinking" makes the client ask once more without it. `low` is the lightest level that every listed 3.x flash model and 2.5 accepts (3.6 flash and older also take `minimal`; 3.8 flash does not).

### Verified against the official docs (fetched 2026-10-30) and not

Verified:
* `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:streamGenerateContent` exists and returns a stream of `GenerateContentResponse` objects; the shell examples use `?alt=sse`.
* `candidates[].finishReason` includes `STOP`, `MAX_TOKENS`, `SAFETY`, `RECITATION`, `BLOCKLIST`, `PROHIBITED_CONTENT`, `SPII`; `promptFeedback.blockReason` exists; `Part.thought` marks a thought part; `usageMetadata.thoughtsTokenCount` exists.
* The thinking guide lists, per model, which levels are accepted (low for all listed 3.x and 2.5 models).

NOT verified:
* The exact SSE framing (that each `data:` line is one whole `GenerateContentResponse`), whether an error can arrive as an event mid-stream, and that errors use `{ error: { code, status, message } }` there. The parser handles both a mid-stream error object and a normal HTTP error status.
* The REST field name for generateContent. The thinking guide only showed the snake_case `generation_config.thinking_level` of a different (interactions) request shape and no generateContent example; the camelCase `generationConfig.thinkingConfig.thinkingLevel` is from the usual JSON mapping, not from a page we could read. That is why the one-time fallback without it exists. Whether `low` actually shortens the wait is not measured.
* OpenAI and OpenRouter streaming were not re-read in their docs in this change (the `stream: true`, `data: [DONE]`, `delta.content`, usage chunk with `choices: []` and OpenRouter `: OPENROUTER PROCESSING` comment / mid-stream `error` object shapes are from prior knowledge). Tests use fakes.
* CORS for the streaming endpoint (`alt=sse`, same origin and headers as generateContent) was not preflight-checked with curl; no real generation with a real key was made.

The i18n ratchet allowance of `src/pages/aiPlanner.ts` went from 69 to 76 for the new English texts (the file is not migrated yet).
