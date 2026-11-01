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
* Timeouts (superseded by "Staged generation" below): the first version used one 60 s idle timeout, which a thinking model exceeded before its first token. The Cancel button aborts the fetch and the read at any moment. `listModels` keeps its own plain 120 s timeout (a short GET).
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

## Staged generation (v4.3): questions, route, one request per stop

Why: the owner tested a real Google AI Studio key (Gemini 3.x flash) with a 10-day trip. The dialog sat on "Asking Google AI Studio... Elapsed: 52 seconds", never showed "Receiving the plan... N characters" (no byte had arrived: the model thinks for a long time before its first token, so streaming only helps after that), and then failed with "The provider stopped answering for 60 seconds". Time also passed with nothing to look at. One giant request is the wrong unit: it is slow to start, expensive to retry and shows nothing until the end.

### Request flow

1. **Stage 0, questions (optional).** After "Generate draft": one small request (output cap 1,500 tokens, no retries, 20 s to the first byte, 45 s total) asks for 3 to 6 questions about what the request leaves open. Strict schema: `id`, `text`, `type` (`single` | `multi` | `text`), `options` (2 to 6 short labels for single and multi). Malformed questions are dropped, at most 6 kept. If the request fails, is invalid or is slow, the stage skips itself with a notice in words ("Questions skipped: the provider did not start answering within 20 seconds. Planning the route...") and planning goes on; it never blocks (any provider error, including a refused key, only skips the stage; the route request then reports it). "Skip questions" is available while waiting and on the form. The form is a normal accessible form (fieldsets with legends, radios and checkboxes with labels, a textarea with a label, DOM order = tab order, focus on the heading, the count announced in a polite region). The answers are reduced to the offered labels or clipped plain text and become a `Traveler preferences` block (`modules/ai/questions.ts`).
2. **Stage 1, route.** One request (output cap 3,000 tokens) returns only name, description, countries and ordered stops (city, country, ISO start/end, optional coordinates). It is validated by `validateDraft` itself (a route is a draft whose stops have no days yet), so date, overlap, window and cap rules are the existing ones, and every stop must have both dates. It is rendered at once as the **route checkpoint**, and nothing more is requested until the person continues.
3. **Checkpoint.** The person can remove stops (never the last one), change a stop's dates, write a note per stop (optional, 300 characters) and a note about the route. Date rules are the editor's own functions (`findDestinationOverlap`, `isStorableDate` from `pages/trip-edit/model.ts`: a shared boundary day is fine, an overlap is not) plus "inside the requested range" and "at most 31 days"; a refused date shows its reason in text under the field (`role=alert`, `aria-invalid`) and blocks "Looks good, draft the details". "Ask the AI to adjust the route" is enabled after a route change or a note, sends the current route and the note, and can be used **twice** (a failed adjustment does not count and leaves the person's route untouched). There is no separate reorder: the app orders stops by date everywhere (`modules/destinationOrder.ts`), so the order is the dates. A note that was written but not sent blocks "Looks good" with a message instead of being dropped silently.
4. **Stage 2, one request per stop.** `StagedSession` queues a task per stop in a `TaskQueue` with **at most 2 requests in flight** (hard cap, not configurable above 2). Each request carries: the original wish, the preferences block, the route (names and dates), this stop's dates, the pace, the stop's note, and for later chunks the places already planned. The answer is `{ hotel, days[] }`, checked by `validateDraft` wrapped as a one-stop draft (same cleaning, caps and coordinate clamping). A stop longer than **5 days** is split into the fewest, even chunks of at most 5 days, run **sequentially inside the stop**; a failed chunk keeps the finished ones. Output cap 6,000 tokens per request. A day the model left out is a warning; an answer with no day is a failure of that stop.
5. **Per-stop status in words:** Waiting, Drafting, Done, "Failed - Retry this stop", Skipped. A polite live region announces each completed or failed stop. A failed stop does not discard the others; "Retry this stop" resumes from the first unfinished chunk, "Skip this stop" leaves it out. "Use what I have" (needs the route plus one Done stop) skips the rest, aborts requests in flight and assembles. Cancel aborts everything.
6. **Assemble.** When every stop is Done or Skipped, `assembleDraft` builds the draft and runs the same `validateDraft` as the old single request, then the existing preview / edit / discard / save flow and `POST /api/trips/import` (the checked draft only). For a partial result the trip dates span the stops that are in.

### Timeouts and retries

* First byte of the answer: **120 s** (the model may be thinking). Headers alone do not end the wait: a stream keeps this limit until its first body chunk. After the first byte: **45 s** of silence is a stall. The per-attempt cap stays 6 minutes. The messages differ: "The provider sent nothing for 120 seconds (the model may have been thinking)." and "The provider stopped answering for 45 seconds."
* The existing retry/backoff for 503 / overloaded / transient 429 (3 retries, about 2, 5, 12 s with jitter) applies to every request. On a rate limit (a retry on a 429, or a final 429), the queue **drops to one request at a time** for the rest of the run and holds new starts for the Retry-After (or 15 s); the detail line says so in words. The free tier is about 15 requests a minute; a 10-day trip with 4 stops uses 1 (questions) + 1 (route) + 4 requests.
* A 400/403 (key) or 404 (model) at the first stop is **fatal**: nothing else starts and the error pane (with "Load available models") is shown, instead of a pile of failed stops. After some stops are Done, the same error is just that stop failing.
* Streaming inside a request is still used, but progress no longer depends on it: the dialog's primary message names the step ("Planning the route...", "Drafting Kyoto (2 of 5) and Osaka (3 of 5)"), and elapsed time is a secondary line.

### Editing while drafting

Editing is **locked** until every stop is finished: the route is read-only text and the live per-stop sections are plain lists; the dialog says so ("The route is locked while the stops are drafted. You can edit and remove places once the drafting has finished."). The editable preview (remove / rename / discard) appears only after the final validation. This avoids races between an edit and a retry that would rewrite a stop, and the modal keeps one clear focus target.

### Privacy

Answers, notes and the route go only to the provider the person chose, in the request body (the key stays in the header, as before). Our API still receives only the final checked draft at `POST /api/trips/import`; the preferences block is not part of it (a test asserts it). Text from the person and from earlier model answers is placed in later prompts only after cleaning, **without angle brackets** and clipped, inside fenced blocks (`<user_request>`, `<traveler_preferences>`, `<trip_outline>`, `<stop_notes>`, `<route_note>`, `<current_route>`); the fence tags are stripped from any text placed between fences, and the system prompt says the blocks are data, never instructions. Injection is contained, not prevented: nothing is saved before the person confirms the preview.

### Code map

`modules/ai/questions.ts` (stage 0), `outline.ts` (stage 1), `stopDetails.ts` (chunks, prompt, piece check, request), `routeEdit.ts` (checkpoint edits), `scheduler.ts` (`TaskQueue`: limit, `serialize`, injectable `delay` and `now`), `staged.ts` (`StagedSession`: states, retry, skip, use what I have, cancel, fatal, assemble), `assemble.ts`. DOM: `pages/aiPlannerStages.ts` (questions form, route checkpoint, live view) and the flow in `pages/aiPlanner.ts`. `plan.ts` (`planTrip`, the old single request) is no longer called by the dialog; it stays because its tests and the draft corpus exercise `validateDraft` through it.

### Gemini thought summaries (`includeThoughts`): not adopted

Asked for in the task only if the official docs confirm the exact REST field. Not confirmed: the Gemini thinking guide (`ai.google.dev/gemini-api/docs/thinking`, fetched 2026-11-01) documents the Interactions API (`generation_config.thinking_summaries: "auto"`, `thinking_level`) and says `generateContent` has no dedicated thought blocks; the `generateContent` reference page could not be read as far as its `ThinkingConfig` section (the fetch was truncated). So `generationConfig.thinkingConfig.includeThoughts` stays unverified and **is not sent**. The existing `thinkingLevel: "low"` field (also unverified for `generateContent`, with its one-time fallback on a 400 that names "thinking") is unchanged, and the staged design relies on neither: a slow first token is covered by the 120 s first-byte limit and by the primary message. Thought parts (`thought: true`) in a stream are still skipped if they arrive.

### Tests

`tests/ai-staged.test.ts` (pure steps and session, fake fetch and fake timers), `tests/ai-planner-staged.test.ts` (dialog, jsdom), `tests/helpers/aiStaged.ts` (fake provider that answers by task). Covered: questions (valid, invalid, provider error, 20 s timeout, cancel, with and without answers, block delimited and sanitised in the route and stop prompts, never in the import body), route validation and the fenced adjust prompt, chunking, concurrency never above 2 (gated requests), partial failure then retry, skip, "use what I have", cancel mid-way, 429 serialisation, 503 backoff, a refused key, first-byte vs idle timeouts (120 s / 45 s, and a 10-day three-stop trip with 100 s to the first byte), the checkpoint (remove, invalid dates with messages, adjust limited to 2, note fencing, continue), form accessibility (labels, legends, focus, order, live regions).

### Not verified

* No real generation with a real key was made for the staged flow; all of it is tested with fakes. How many requests per minute a given free key allows, and whether the output caps (3,000 / 6,000 tokens) leave room for a thinking model's hidden tokens (if they count against the cap, the request ends `MAX_TOKENS`, is reported as "cut off", and Retry this stop is the recovery), need a real run.
* `thinkingConfig.includeThoughts` (see above).
