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

Gemini thinking level (updated in "Diagnostics, models and fallback" below: only `gemini-3` and later): the request sends `generationConfig.thinkingConfig.thinkingLevel = "low"`. A 400 whose message mentions "thinking" makes the client ask once more without it. `low` is the lightest level that every listed 3.x flash model and 2.5 accepts (3.6 flash and older also take `minimal`; 3.8 flash does not).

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

## Diagnostics, models and fallback (v4.4)

Why: with a real Google AI Studio key a 10-day trip ended with "The provider sent nothing for 120 seconds (the model may have been thinking)". Measurements made by the coordinator against the real API (below) show the cause: the default `gemini-3.8-flash` was extremely slow or hung at that moment, while the other flash models answered in seconds. This change sets a measured default, a bounded fallback chain, short per-stage waits, and the diagnostics to see the same thing on any key.

### Measured latencies (2026-11-02, the owner's key, same request shape as the app)

Same request as the app: `systemInstruction`, `responseMimeType: application/json`, `thinkingConfig.thinkingLevel: "low"`, `maxOutputTokens`, `streamGenerateContent?alt=sse`. Time to the first byte / total.

| Model | Result |
| --- | --- |
| `gemini-3.8-flash` (the old default) | trivial "Reply with OK": first byte 91.9 s (stream), no answer in 170 s (non-stream); the questions request: HTTP 503 after 2 s (high demand) |
| `gemini-3.7-flash` | no answer in 170 s |
| `gemini-3.6-flash` | questions 5.9 s / 8.1 s; one 4-day stop (6,000 tokens max, about 26 KB of JSON) 1.8 s / 9.8 s |
| `gemini-3.5-flash` | questions 8.5 s / 10.3 s; stop 1.4 s / 15.9 s |
| `gemini-3.5-flash-lite` | questions (under load) 13.1 s / 13.9 s; stop 0.8 s / 4.6 s |
| `gemini-3.1-flash-lite` | questions 12.1 s / 13.2 s |
| `gemini-3-flash-preview` | questions 4.8 s / 6.7 s; stop 5.0 s / 10.0 s |
| `gemini-flash-lite-latest` | questions 13.6 s / 14.5 s |
| `gemini-flash-latest` | HTTP 503 after 2.8 s |
| `gemini-2.5-flash`, `gemini-2.5-flash-lite` | HTTP 404 (retired) |

`thinkingLevel: "low"` was accepted (HTTP 200) by 3.6-flash, 3.5-flash, 3.5-flash-lite, 3.1-flash-lite and 3-flash-preview. The key's model list (generateContent) includes 3.8, 3.7, 3.6, 3.5 flash, 3.5 and 3.1 flash-lite, 3-flash-preview, the `-latest` aliases and the 2.5 ids.

**Warning: Google's latencies vary with load.** The same `gemini-3.5-flash-lite` took 13 s to the first byte in one measurement and 0.8 s in another; `gemini-3.8-flash` may be fine at another hour. Treat the table as one afternoon's snapshot, not as a ranking. That is why the app measures (Test the connection), marks a slow model, and falls back instead of hard-coding one choice.

### Models per stage and the fallback chain

* Registry (`data/aiProviders.ts`): Gemini default and first choice `gemini-3.6-flash` (the fastest stable in the table), then backups `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite` (`modelPreference`, in that order). OpenAI `gpt-6-luna`, OpenRouter `openrouter/auto`.
* Questions, route and route adjustment always use the first preferred model. Details use the model typed in "Model for details" or select, else the same. When the model list is loaded, only preferred ids that the list contains are used; if none is listed the best light-tier id of the list (never a preview) takes the first place (`preferredModels`, `pickFastModel`). The form says in a line which model each stage uses.
* **Automatic fallback** (`callProvider`, `fallbackModels`): when a request gets no first byte inside its limit, or a 503/overload outlasts the retries, the same request goes to the next model of the chain: chosen model, then `gemini-3.6-flash` (if it was not that), `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`. At most **2 hops**, each a single request without retries of its own, never a loop, repeats and the model that stalled skipped. Each hop is announced in the live region ("The model did not answer in time. Trying gemini-3.5-flash-lite." / "The model is overloaded. Trying ..."). A stall after bytes started (idle), an auth error or a validation failure never falls back. Cancel at any point ends the call as `aborted`.

### Timeouts per stage

| Stage | Model | Wait for the first byte | Between bytes | Retries of a 503 / transient 429 |
| --- | --- | --- | --- | --- |
| Questions | first preferred | 20 s | 20 s | none (the stage skips itself) |
| Route, route adjustment | first preferred | 30 s | 45 s | 3 (about 2, 5, 12 s) |
| One stop's details (a chunk of up to 5 days) | chosen or first preferred | 45 s, then the next model | 45 s | as above |
| Test the connection | the details model | 30 s per request | 30 s | none |

The cap for one attempt stays 6 minutes (45 s for questions). The 45 s for details applies to any model, also a heavy one the person picked: a genuinely slow-thinking model will be skipped after 45 s; the person who wants it to have longer has no knob yet (a follow-up if it matters).

### Diagnostics

Every request records an `AttemptTrace` (`modules/ai/diagnostics.ts`) and the thrown `AiProviderError` carries `diagnostics` (all attempts of that call, so each hop shows): stage ("questions", "route", "route adjustment", "stop 2 chunk 1 of 3"), model id, endpoint kind (streaming or not), request size in characters (counted, never stored), output cap, thinking level sent, the first-byte limit, the timeline in seconds since the request was sent (headers, first body byte, last byte, end), HTTP status, bytes and SSE events received, finishReason, tokens reported (`usageMetadata`), the outcome (which wait ran out) and the provider's code and message (key scrubbed, clipped). Not recorded: the key, the prompt, any answer text. Failed calls, and calls that needed a second attempt, are also `console.debug`ged as the same object.

The error pane and the drafting pane have a collapsed "Technical details" (`details`) with that text in a selectable, focusable, labelled `pre`, and a "Copy details" button with a polite status ("Details copied." or, without clipboard access, the text is selected and the status says to press Ctrl+C). Hidden when nothing was recorded (an answer that arrived but failed the checks). A cut-off answer says "cut off at the output limit of N tokens after M characters of answer and K thinking tokens" (K when the provider reports it).

### Test the connection

A button next to "Load available models". It sends "Reply with the single word OK." (cap 256 tokens, plus thinking headroom) to the details model, first via `streamGenerateContent?alt=sse`, then via `generateContent`. For each it shows works or the error, **"Time to first byte: N s"**, seconds to headers and total, then a verdict: "Everything works" / "Streaming works but the model takes N s to start: choose a faster model" (first byte at **20 s or later**) / "Non-streaming works but streaming gives no bytes: ..." (headers but no body byte in 30 s: a VPN, proxy or extension holding the stream, or a slow start) / "Streaming works, the non-streaming request failed ... not a problem for planning" / "The provider did not answer within 30 seconds, with or without streaming" / key, model and network wording. A reply cut at the token cap counts as an answer. A model that took 20 s or more, or timed out, is marked **"(slow right now)"** in the models list and in the model line of the form, as is a model that made a real request fall back for lack of a first byte. The mark lasts for the open dialog only. No key in the output; closing the dialog aborts the test.

### Request check against the official docs (fetched 2026-11-02) and measurements

Confirmed in the docs:
* `streamGenerateContent?alt=sse` is the documented REST streaming form (the generateContent reference's shell examples use it).
* The generateContent reference lists `ThinkingConfig` in camelCase inside `generationConfig`: `includeThoughts` (boolean), `thinkingBudget` (integer), `thinkingLevel` (enum `MINIMAL`, `LOW`, `MEDIUM`, `HIGH`). It says `thinkingLevel` is recommended for Gemini 3 or later and that earlier models give an error: it is therefore no longer sent to `gemini-2.5-*` (those ids were also retired when measured).
* `maxOutputTokens` is "the maximum number of tokens to include in a response candidate"; `MAX_TOKENS` is "the maximum number of tokens as specified in the request was reached"; `usageMetadata.thoughtsTokenCount` exists.
* The thinking guide's level table (Interactions wording): `gemini-3.5-flash-lite` default `minimal`, `gemini-3.6-flash` default `medium`.

Confirmed by measurement only (not in the docs): the REST request with `thinkingConfig.thinkingLevel: "low"` (lower case) returns HTTP 200 on 3.6-flash, 3.5-flash, 3.5-flash-lite, 3.1-flash-lite and 3-flash-preview. So `low` is sent to every model (the earlier idea of `minimal` for 3.5-flash-lite is dropped: not measured). A 400 naming "thinking" still retries once without the field.

NOT confirmed (treated defensively):
* Whether hidden thinking tokens count against `generationConfig.maxOutputTokens`: the thinking guide says so for the Interactions `max_output_tokens`, the generateContent reference does not. We assume they may and add 2,048 tokens of room to every request that sends a thinking level (`THINKING_TOKEN_HEADROOM`); a finish at the cap is reported with the numbers.
* Whether `responseMimeType: application/json` with a long `systemInstruction` changes latency: nothing in the docs, and the measurements above used that exact shape on fast models, so it is not the cause of the slow first byte. No change made.
* The exact SSE event shape (each `data:` one `GenerateContentResponse`): taken from the working stream parser against the real API by the coordinator's measurements, but not from a docs page.
* Why `gemini-3.8-flash` and `3.7-flash` hung: unknown (load on Google's side is the working explanation). It may be different at another time.

### Other

* i18n ratchet allowances: `src/pages/aiPlanner.ts` 102 to 109 (the later edits changed the count again: see `tests/i18n-ratchet.json`), new entries `modules/ai/connectionTest.ts`, `modules/ai/diagnostics.ts`, `modules/ai/modelPolicy.ts`, `pages/aiPlannerTech.ts` (new English texts, like the rest of the planner).
* Tests: `tests/ai-diagnostics.test.ts` (timeline with fake clocks, no key or prompt in object or text, truncated numbers, thinking field per model, model policy and first-byte waits, the fallback chain: stall, overload, 2 hops and no more, same model, idle, cancel, connection test verdicts and slow marking), `tests/ai-planner-diagnostics.test.ts` (dialog: model line, technical details disclosure, Copy details and its fallback, both attempts in the drafting pane, fallback announcements, test button states, labels and focus, abort on close). Older AI tests were adapted to the new default and the shorter waits.

## The cards redesign (v4.5): one question per screen, per-city questions

The dialog went from a long form plus walls of text to a sequence of small cards. Same requests, same key rules
(header to the provider origin only, never logged, stored or sent to our API), same strict validation.

### The flow, screen by screen

1. **Start.** One prompt, compact chips for the days (3, 5, 7, 10, 14) and the pace, **Plan my trip**, and **Surprise me**
   (express: no question of any kind, the prompt may stay empty, the route is still checked, then every stop starts at once).
   The provider, key, model and dates sit in a "AI provider, key and dates" disclosure, open while there is no key.
2. **Questions, one per screen.** The batch still comes from ONE request. The app puts its own fixed tastes question first
   ("What do you enjoy most?", seven chips plus **No preference**; a model question asking the same is dropped). The heading is the
   question and takes focus, a thin step line says "Question 2 of 5", **Skip**, **Back**, **Skip all questions**, a polite live region
   announces each card. The schema gained an optional `showIf: { id, value }` (a follow-up that only appears after one answer to an
   EARLIER question), so the flow adapts with no extra request (`modules/ai/carousel.ts`).
3. **Route.** A vertical timeline of stop cards (city, dates, nights), Remove, "Edit dates" and the per-stop note inline, the route
   adjustment note behind a small **Adjust** disclosure, **Looks good**.
4. **Per-city mini questions, while the stops draft in the background** (`modules/ai/cityPlan.ts`). For each city, in this order:
   (A) tastes ("What do you want more of in <city>?", fixed chips, pre-filled with the general tastes answer so it is not asked twice);
   a stop is queued the moment its tastes are answered or skipped, and not before, because the tastes enter that stop's prompt
   as a delimited `<stop_tastes>` block (labels of the fixed list only). (B) hotel ("Do you have a hotel in mind for <city>?"):
   **I have one** (name field), **Suggest 3**, **Later**. The hotel never blocks a draft: it is asked while the stop is already
   drafting and attached afterwards. **Skip all questions** queues every held stop at once. Two requests at a time stays the session's rule.
   **Suggest 3** is a mini request (`modules/ai/hotelSuggest.ts`: fast model, 700 token cap, same retry, fallback and diagnostics) returning
   name, a one-line why and the area; three selectable cards labelled "AI suggestion - please verify", each with a free Google Maps
   search link built only by `googleMapsPlaceUrl` (no Places API, no coordinates guessed or kept). A chosen or typed hotel becomes the
   stop's `hotel` (name, null coordinates). The details prompts no longer ask the model for a hotel (the shape has no `hotel` key and the
   rules say not to propose one); `validateStopPiece` returns `hotel: null`; the person's hotel is added at assembly.
5. **Drafting.** A calm timeline: each stop has a status word (Waiting, Drafting, Done, Needs a decision, Skipped) and a skeleton
   shimmer while it fills; a finished stop shows "4 days, 12 places" and a "Show days" disclosure with compact rows (time, name; the tip
   behind a disclosure). Retry this stop, Skip this stop, Use what I have and Cancel stay. No elapsed seconds; "Technical details"
   only appears after a failure.
6. **Review.** Trip name editable in place, one line of counts, the stops with their hotels, a short disclaimer, one primary button
   **Save and open editor**; descriptions, automatic changes and the places (remove day / place) are behind "Review places"; discard stays confirmed.

### Motion rules

Progressive enhancement, 120 to 250 ms, **transform and opacity only**: CSS transitions and `@starting-style` for entering cards,
the View Transitions API for stage changes (`modules/motion.ts`: feature-detected, skipped with reduced motion or a hidden tab; the
promises of a skipped transition are all handled, so no unhandled rejection reaches the client-error report), a shimmer made of a
transformed pseudo-element. Everything is off under `prefers-reduced-motion: reduce`. A chosen chip is shown by a check box plus a heavier
border, never by colour alone. No layout shift: chips reserve their check slot.

### Library decision: `@formkit/auto-animate` NOT added

Checked on the registry: 0.10.0, MIT, standalone bundle 7.9 KB minified, **3.1 KB gzip** (esbuild, measured). It would only add
enter/exit animation for list changes; our lists are rebuilt with `replaceChildren`, entry is already covered by `@starting-style` and
exits are instant by design, so it would simplify nothing measurable while adding a dependency and 3.1 KB. CSS only.

### Bundle

The planner stays a lazy chunk: 30.9 KB to 36.2 KB gzip. Its stylesheet moved from `dashboard.css` to the lazy `ai-planner.css`
(dashboard up-front CSS 12327, was over budget otherwise). Budget raised, measured plus 1%: total JS 297175 to 300200, total CSS 27301 to 27600
(both count lazy chunks).

### Tests

`tests/ai-carousel`, `ai-hotel-suggest`, `ai-city-plan`, `ai-planner-flow` (jsdom: focus, live regions, keyboard, express, tastes and hotel
paths, background drafting, concurrency 2), the existing planner tests updated to the new selectors. Playwright `tests/e2e/ai-planner-flow.spec.ts`
against a fake Gemini (`fixtures/mockGemini.ts`): happy path with a skipped question, "I have one", "Suggest 3", Surprise me, reduced motion,
390 px no overflow, axe 0 violations on every stage (light and dark, 390 and 1280). `ai-planner-screenshots.spec.ts` is an opt-in screenshot tool
(`AI_UI_SHOTS=<dir>`).

### Language of the model's text

Every request that produces text the person reads (questions, route, stop details, hotel suggestions, the one-shot plan) carries one more
rule line in the system prompt, `languageRules()` in `modules/ai/prompt.ts`: for the Spanish page, "write every user-facing text value in
Spanish, Argentine voseo; JSON keys, the shape and fixed values stay English; keep place, hotel and attraction names in their usual local or
romanised form". English adds nothing. The language is the page locale at request time (or `PlanRequest.language`, used by the live check);
it is part of the request, never stored. The instruction itself is English, the validators are unchanged (they clip by code points and strip
markup, so accented text passes), the app-owned tastes values stay the English words, and a Spanish "what do you enjoy" question is also
replaced by the app's tastes question.

The questions stage retries once on 503 / transient 429 (first step of the shared backoff, `QUESTIONS_RETRY_DELAYS_MS`) and then follows the
same fallback chain as the route; if it still fails the person continues without questions and is told the provider is busy.

### Live check (opt-in, NOT part of CI)

`npm run ai:live --workspace=frontend` with `AI_LIVE_KEY` (and optionally `AI_LIVE_PROVIDER=gemini|openai|openrouter`, `AI_LIVE_DAYS=10`,
`AI_LIVE_MODEL` for the details model, `AI_LIVE_LANG=en|es`, default `en`) runs the real flow with the app's own modules: questions, route, simulated per-city tastes with fixed
answers, drafts with two in flight, one hotel suggestion, final assembly and validation. It prints only seconds to first byte and in total per
request, the models, retries, fallback hops, stops done or failed, the number of activities and the verdict; never the key, the prompts or any
answer text. Exit 0 assembled with no error and no failed stop, 1 otherwise, 2 (no request made) when the key or an option is missing.
It uses YOUR key and spends your provider quota; run it deliberately, never in CI, and revoke a key you shared or pasted into a shell
history once you are done. With `AI_LIVE_LANG=es` every request asks for Spanish (as when the page is Spanish) and the check also prints how many activity tips look
Spanish (a word heuristic, a number only); read a few results in the app to judge the quality. Logic in `frontend/scripts/aiLiveCheck.ts` (unit-tested with a fake fetch), entry in `ai-live-check.ts`.

### Not verified

No real provider was called in this change (the live check exists for that). The View Transition look was only seen in Chromium.

