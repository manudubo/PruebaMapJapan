/**
 * Provider adapters: one function that sends the prompt to the person's chosen provider with their own
 * key and returns the model's text (docs/design/AI-ITINERARY-BYOK.md, design A).
 *
 * Handling of the key, which is the reason this file is small and strict:
 *  - it travels only in a request header to the provider's own origin (never in a URL, never in our API);
 *  - it is never written to the console, storage, an error message or a thrown object: provider error
 *    text is scrubbed of the key before it is kept;
 *  - the destination is chosen from the fixed registry (data/aiProviders.ts), never from user input.
 *
 * Failures are typed (`AiProviderError.kind`) so the dialog can say exactly what happened, a provider
 * 429 included, instead of a generic "something went wrong". `fetch` is injectable for tests.
 */

import { providerUrl, type AiProvider } from '@/data/aiProviders';
import { SseOverflowError, SseParser, type SseEvent } from './sse';

export type AiErrorKind =
  | 'auth' // 400/401/403: the provider refused the key
  | 'rate_limit' // 429: the provider's own limit or quota, passed on as is
  | 'server' // 5xx
  | 'network' // fetch failed (offline, blocked by CORS or CSP)
  | 'timeout' // we gave up waiting
  | 'aborted' // the person cancelled
  | 'model_unavailable' // 404, or the provider says the model is retired / unknown
  | 'blocked' // the provider declined to answer (safety / refusal)
  | 'truncated' // the answer hit the length cap before it was complete
  | 'too_large' // more text than we accept
  | 'bad_response'; // not the shape the provider documents

export class AiProviderError extends Error {
  constructor(
    public readonly kind: AiErrorKind,
    message: string,
    /** HTTP status when there was one. */
    public readonly status?: number,
    /** Seconds the provider asked us to wait (Retry-After), when it said and the browser let us read it. */
    public readonly retryAfterS?: number,
  ) {
    super(message);
    this.name = 'AiProviderError';
    Object.setPrototypeOf(this, AiProviderError.prototype);
  }
}

/** Most characters of answer we read. A 31-day trip with 12 activities a day is far below this. */
export const MAX_RESPONSE_CHARS = 400_000;
/** Cap on the output length asked of the model (tokens). */
export const MAX_OUTPUT_TOKENS = 16_000;
/** Total wait for a plain (non-streamed) request such as the model list. */
export const DEFAULT_TIMEOUT_MS = 120_000;
/**
 * Generation: the model may think for a long time before its first token, so the wait for the FIRST byte
 * of the answer is long; once bytes flow, silence this long (keep-alive comments count as something) is a stall.
 */
export const FIRST_BYTE_TIMEOUT_MS = 120_000;
export const IDLE_TIMEOUT_MS = 45_000;
/** Generation: absolute cap for one attempt, however alive the stream is. */
export const TOTAL_TIMEOUT_MS = 360_000;
/** Longest provider error text kept for display. */
const MAX_ERROR_CHARS = 300;

export interface CallOptions {
  provider: AiProvider;
  apiKey: string;
  /** Empty or missing = the provider's default model. */
  model?: string;
  system: string;
  user: string;
  signal?: AbortSignal;
  /** Wait allowed for the first byte of the answer (default FIRST_BYTE_TIMEOUT_MS): the model may be thinking. */
  firstByteTimeoutMs?: number;
  /** Silence allowed on the stream after the first byte before giving up (default IDLE_TIMEOUT_MS). */
  idleTimeoutMs?: number;
  /** Output cap for this request in tokens (default MAX_OUTPUT_TOKENS). Small requests ask for less. */
  maxOutputTokens?: number;
  /** Cap for one attempt (default TOTAL_TIMEOUT_MS). */
  totalTimeoutMs?: number;
  /** Called with the number of answer characters received so far, each time more arrive. */
  onProgress?: (chars: number) => void;
  /** Called just before waiting to retry a transient overload. */
  onRetry?: (info: RetryInfo) => void;
  /** Pauses before each retry (default RETRY_DELAYS_MS); [] turns retrying off. */
  retryDelaysMs?: readonly number[];
  /** Jitter source in [0, 1) (tests). */
  random?: () => number;
  fetchImpl?: typeof fetch;
}

/** Model ids are path- and header-adjacent: letters, digits and . _ : / - only, at most 100 characters. */
export function normalizeModel(provider: AiProvider, model: string | undefined): string {
  const m = (model ?? '').trim();
  if (m === '') return provider.defaultModel;
  if (!/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/.test(m) || m.includes('..') || m.includes('//')) {
    throw new AiProviderError('bad_response', 'The model name has characters that are not allowed.');
  }
  return m;
}

/** The request body for a provider (exported for tests; contains no key). */
export function buildBody(
  provider: AiProvider,
  model: string,
  system: string,
  user: string,
  opts: { stream?: boolean; thinking?: boolean; maxTokens?: number } = {},
): Record<string, unknown> {
  if (provider.style === 'gemini') {
    return {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: {
        ...(provider.sendTemperature ? { temperature: 0.7 } : {}),
        [provider.maxTokensParam]: opts.maxTokens ?? MAX_OUTPUT_TOKENS,
        ...(provider.jsonMode ? { responseMimeType: 'application/json' } : {}),
        // Less thinking = a much shorter wait before the first token. Unconfirmed field for generateContent:
        // a 400 that names it makes callProvider ask once more without it (docs/design/AI-BYOK-IMPLEMENTATION.md).
        ...(opts.thinking ? { thinkingConfig: { thinkingLevel: 'low' } } : {}),
      },
    };
  }
  return {
    model,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    ...(provider.sendTemperature ? { temperature: 0.7 } : {}),
    [provider.maxTokensParam]: opts.maxTokens ?? MAX_OUTPUT_TOKENS,
    ...(provider.jsonMode ? { response_format: { type: 'json_object' } } : {}),
    ...(opts.stream ? { stream: true } : {}),
  };
}

export function headers(provider: AiProvider, apiKey: string): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (provider.style === 'gemini') h['x-goog-api-key'] = apiKey;
  else h['Authorization'] = `Bearer ${apiKey}`;
  return h;
}

/** Remove the key (and any bearer-looking token) from text before it is shown or kept. */
export function scrubSecrets(text: string, apiKey: string): string {
  let out = text;
  if (apiKey.length >= 4) out = out.split(apiKey).join('[key]');
  return out
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [key]')
    .replace(/\b(?:sk|AIza)[A-Za-z0-9_-]{16,}/g, '[key]');
}

function clipError(text: string, apiKey: string): string {
  const clean = scrubSecrets(text, apiKey).replace(/\s+/g, ' ').trim();
  const chars = Array.from(clean);
  return chars.length > MAX_ERROR_CHARS ? `${chars.slice(0, MAX_ERROR_CHARS).join('')}...` : clean;
}

/** Read the body as text, giving up as soon as it passes the cap (a hostile or runaway answer). */
export async function readCapped(res: Response, maxChars: number): Promise<string> {
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxChars * 4) {
    throw new AiProviderError('too_large', 'The answer is larger than this page accepts.');
  }
  if (!res.body) {
    const t = await res.text();
    if (t.length > maxChars) throw new AiProviderError('too_large', 'The answer is larger than this page accepts.');
    return t;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    if (text.length > maxChars) {
      void reader.cancel().catch(() => undefined);
      throw new AiProviderError('too_large', 'The answer is larger than this page accepts.');
    }
  }
  return text + decoder.decode();
}

function parseRetryAfter(res: Response): number | undefined {
  const raw = res.headers.get('retry-after');
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n < 86_400 ? Math.ceil(n) : undefined;
}

/** `{ error: { message } }` (Google, OpenAI, OpenRouter) or `{ message }`, else the raw text. */
function providerMessage(text: string): string {
  try {
    const j = JSON.parse(text) as unknown;
    if (typeof j === 'object' && j !== null) {
      const o = j as Record<string, unknown>;
      const e = o['error'];
      if (typeof e === 'string') return e;
      if (typeof e === 'object' && e !== null && typeof (e as Record<string, unknown>)['message'] === 'string') {
        return (e as Record<string, string>)['message']!;
      }
      if (typeof o['message'] === 'string') return o['message'];
    }
  } catch {
    // not JSON: use the text
  }
  return text;
}

/** Provider wording for a retired or unknown model (Google, OpenAI, OpenRouter). */
const MODEL_GONE = /no longer available|is not found|not found for api version|model[^.]{0,80}does not exist|decommission|has been deprecated|is not a valid model/i;

export function statusError(res: Response, bodyText: string, apiKey: string): AiProviderError {
  return classifyFailure(res.status, clipError(providerMessage(bodyText), apiKey), parseRetryAfter(res));
}

/** HTTP status (or the status a mid-stream error object stands for) + scrubbed detail -> typed error. */
function classifyFailure(s: number, detail: string, retryAfterS?: number): AiProviderError {
  if (s === 404 || ((s === 400 || s === 403 || s === 410) && MODEL_GONE.test(detail))) {
    return new AiProviderError('model_unavailable', detail || 'The provider does not know this model.', s);
  }
  if (s === 429) {
    return new AiProviderError('rate_limit', detail || 'The provider says too many requests or the quota is used up.', s, retryAfterS);
  }
  if (s === 401 || s === 403 || s === 400) {
    // Google answers a wrong key with 400 "API key not valid"; a plain 400 can also be a bad request.
    return new AiProviderError('auth', detail || 'The provider did not accept the request or the key.', s);
  }
  if (s >= 500) return new AiProviderError('server', detail || 'The provider had an error.', s);
  return new AiProviderError('bad_response', detail || `Unexpected answer (HTTP ${s}).`, s);
}

function text(v: unknown): string | null {
  return typeof v === 'string' ? v : null;
}

/** The model's text out of a provider answer; refusals, blocks and truncation become typed errors. */
export function extractText(provider: AiProvider, json: unknown): string {
  const bad = () => new AiProviderError('bad_response', 'The provider answered in a shape this page does not understand.');
  if (typeof json !== 'object' || json === null) throw bad();
  const o = json as Record<string, unknown>;

  if (provider.style === 'gemini') {
    const feedback = o['promptFeedback'] as Record<string, unknown> | undefined;
    if (feedback && typeof feedback['blockReason'] === 'string') {
      throw new AiProviderError('blocked', `The provider declined this request (${feedback['blockReason']}).`);
    }
    const cand = Array.isArray(o['candidates']) ? (o['candidates'][0] as Record<string, unknown> | undefined) : undefined;
    if (!cand) throw bad();
    const reason = text(cand['finishReason']);
    const parts = (cand['content'] as { parts?: unknown } | undefined)?.parts;
    const out = Array.isArray(parts)
      ? parts.map((p) => text((p as Record<string, unknown> | null)?.['text']) ?? '').join('')
      : '';
    if (reason === 'MAX_TOKENS') throw new AiProviderError('truncated', 'The answer was cut off before the trip was complete. Try fewer days.');
    if (reason && ['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII'].includes(reason)) {
      throw new AiProviderError('blocked', `The provider declined to answer (${reason}).`);
    }
    if (!out.trim()) throw bad();
    return out;
  }

  const choice = Array.isArray(o['choices']) ? (o['choices'][0] as Record<string, unknown> | undefined) : undefined;
  if (!choice) throw bad();
  const msg = choice['message'] as Record<string, unknown> | undefined;
  if (msg && typeof msg['refusal'] === 'string' && msg['refusal']) {
    throw new AiProviderError('blocked', 'The model refused this request.');
  }
  const finish = text(choice['finish_reason']);
  if (finish === 'length') throw new AiProviderError('truncated', 'The answer was cut off before the trip was complete. Try fewer days.');
  if (finish === 'content_filter') throw new AiProviderError('blocked', 'The provider filtered this answer.');
  const out = text(msg?.['content']);
  if (!out || !out.trim()) throw bad();
  return out;
}

// ---------------------------------------------------------------------------
// Streaming (SSE). Reasoning models can think for minutes before the first token, and a whole trip is
// a long answer: one blind total timeout failed on real keys. We stream, so "still alive" is visible,
// and give up on silence (idle timeout) or on a generous overall cap instead.
// ---------------------------------------------------------------------------

/** Mid-stream error objects name a Google status instead of an HTTP code. */
const GOOGLE_STATUS: Record<string, number> = {
  INVALID_ARGUMENT: 400,
  UNAUTHENTICATED: 401,
  PERMISSION_DENIED: 403,
  NOT_FOUND: 404,
  RESOURCE_EXHAUSTED: 429,
  INTERNAL: 500,
  UNAVAILABLE: 503,
  DEADLINE_EXCEEDED: 504,
};

/** `{ error: { code, status, message } }` inside a stream event -> typed error (key scrubbed). */
function errorFromObject(err: unknown, apiKey: string): AiProviderError {
  const o = (typeof err === 'object' && err !== null ? err : {}) as Record<string, unknown>;
  const message = typeof err === 'string' ? err : typeof o['message'] === 'string' ? o['message'] : '';
  const code = typeof o['code'] === 'number' ? o['code'] : typeof o['code'] === 'string' && /^\d{3}$/.test(o['code']) ? Number(o['code']) : undefined;
  const named = typeof o['status'] === 'string' ? GOOGLE_STATUS[o['status']] : undefined;
  const http = code !== undefined && code >= 100 && code <= 599 ? code : (named ?? 500);
  return classifyFailure(http, clipError(message, apiKey));
}

interface StreamState {
  text: string;
  finish: string | null;
  /** The chat APIs end with `data: [DONE]`. */
  done: boolean;
}

/** Fold one decoded SSE data payload into the running state; provider errors and blocks throw. */
function applyStreamData(provider: AiProvider, data: string, st: StreamState, apiKey: string): void {
  if (provider.style !== 'gemini' && data.trim() === '[DONE]') {
    st.done = true;
    return;
  }
  let json: unknown;
  try {
    json = JSON.parse(data);
  } catch {
    throw new AiProviderError('bad_response', 'The provider sent a part of the answer this page cannot read.');
  }
  if (typeof json !== 'object' || json === null) throw new AiProviderError('bad_response', 'The provider answered in a shape this page does not understand.');
  const o = json as Record<string, unknown>;
  if (o['error'] !== undefined && o['error'] !== null) throw errorFromObject(o['error'], apiKey);

  if (provider.style === 'gemini') {
    const feedback = o['promptFeedback'] as Record<string, unknown> | undefined;
    if (feedback && typeof feedback['blockReason'] === 'string') {
      throw new AiProviderError('blocked', `The provider declined this request (${feedback['blockReason']}).`);
    }
    const cand = Array.isArray(o['candidates']) ? (o['candidates'][0] as Record<string, unknown> | undefined) : undefined;
    if (!cand) return; // a usage-only chunk
    const parts = (cand['content'] as { parts?: unknown } | undefined)?.parts;
    if (Array.isArray(parts)) {
      for (const p of parts as Array<Record<string, unknown> | null>) {
        if (p?.['thought'] === true) continue; // a thought summary is not part of the answer
        const t = text(p?.['text']);
        if (t) st.text += t;
      }
    }
    const reason = text(cand['finishReason']);
    if (reason) st.finish = reason;
    return;
  }

  const choice = Array.isArray(o['choices']) ? (o['choices'][0] as Record<string, unknown> | undefined) : undefined;
  if (!choice) return; // the final usage chunk has `choices: []`
  const delta = (choice['delta'] ?? choice['message']) as Record<string, unknown> | undefined;
  if (delta && typeof delta['refusal'] === 'string' && delta['refusal']) {
    throw new AiProviderError('blocked', 'The model refused this request.');
  }
  const piece = text(delta?.['content']);
  if (piece) st.text += piece;
  const finish = text(choice['finish_reason']);
  if (finish) st.finish = finish;
}

/** The same verdicts as extractText, for the text accumulated from a stream. */
function finishStream(provider: AiProvider, st: StreamState): string {
  const cut = new AiProviderError('truncated', 'The answer was cut off before the trip was complete. Try fewer days.');
  if (provider.style === 'gemini') {
    if (st.finish === 'MAX_TOKENS') throw cut;
    if (st.finish && ['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII'].includes(st.finish)) {
      throw new AiProviderError('blocked', `The provider declined to answer (${st.finish}).`);
    }
  } else {
    if (st.finish === 'length') throw cut;
    if (st.finish === 'content_filter') throw new AiProviderError('blocked', 'The provider filtered this answer.');
    if (st.finish === 'error') throw new AiProviderError('server', 'The provider stopped in the middle of the answer.');
  }
  if (!st.text.trim()) throw new AiProviderError('bad_response', 'The provider answered in a shape this page does not understand.');
  if (!st.finish && !st.done) throw new AiProviderError('network', 'The connection to the provider dropped before the answer was complete.');
  return st.text;
}

// ---------------------------------------------------------------------------
// Retry of transient overload
// ---------------------------------------------------------------------------

/** Pauses before retry 1, 2 and 3 (each gets +-25 % jitter); only for 503 / overloaded and transient 429. */
export const RETRY_DELAYS_MS: readonly number[] = [2_000, 5_000, 12_000];
/** A Retry-After longer than this is not waited out silently: the error is shown instead. */
const MAX_RETRY_AFTER_MS = 30_000;

export interface RetryInfo {
  /** 1-based number of the retry about to happen. */
  retry: number;
  of: number;
  delayMs: number;
  error: AiProviderError;
}

/** Overload (503, "high demand") or a rate limit that says "wait a bit"; never a quota that is used up. */
export function isTransient(err: AiProviderError): boolean {
  if (err.kind === 'server') return err.status === 503 || /overloaded|high demand|unavailable/i.test(err.message);
  if (err.kind === 'rate_limit') {
    if (err.retryAfterS !== undefined) return err.retryAfterS * 1000 <= MAX_RETRY_AFTER_MS;
    return !/quota|billing|per day|daily|exceeded your current/i.test(err.message);
  }
  return false;
}

function sleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AiProviderError('aborted', 'Cancelled.'));
      return;
    }
    const onAbort = (): void => {
      clearTimeout(t);
      reject(new AiProviderError('aborted', 'Cancelled.'));
    };
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** Gemini 3.x and 2.5 take a thinking level; older ids are left alone. */
function thinkingApplies(provider: AiProvider, model: string): boolean {
  return provider.style === 'gemini' && /^gemini-(?:3|[4-9]|2\.5)/.test(model);
}

interface Attempt {
  /** True once any answer text arrived: from then on a failure is not retried. */
  gotText: boolean;
}

/**
 * Send the prompt and return the model's text. Resolves only with non-empty text; every other outcome
 * throws an AiProviderError whose message is safe to show (the key is scrubbed from it).
 *
 * The answer is streamed. `idleTimeoutMs` bounds silence (any byte, keep-alive comments included, resets
 * it); `totalTimeoutMs` bounds one whole attempt. A 503 / overload or transient 429 that arrives before
 * any answer text is retried with exponential backoff and jitter; nothing else is.
 */
export async function callProvider(opts: CallOptions): Promise<string> {
  const { provider, apiKey, signal, fetchImpl = fetch } = opts;
  if (!apiKey.trim()) throw new AiProviderError('auth', 'Enter your API key first.');
  const model = normalizeModel(provider, opts.model);
  // The URL is built from the registry origin plus an encoded model: it cannot leave the provider's host.
  const url = providerUrl(provider, model, true);
  const delays = opts.retryDelaysMs ?? RETRY_DELAYS_MS;
  const random = opts.random ?? Math.random;
  let thinking = thinkingApplies(provider, model);
  let retried = 0;
  let droppedThinking = false;

  for (;;) {
    if (signal?.aborted) throw new AiProviderError('aborted', 'Cancelled.');
    const attempt: Attempt = { gotText: false };
    try {
      return await attemptOnce({ ...opts, apiKey, model, url, fetchImpl, thinking }, attempt);
    } catch (err) {
      if (!(err instanceof AiProviderError)) throw err;
      if (signal?.aborted) throw new AiProviderError('aborted', 'Cancelled.');
      // A wrong thinking field is a 400 that names it: ask once more without it.
      if (thinking && !droppedThinking && err.status === 400 && /thinking/i.test(err.message)) {
        thinking = false;
        droppedThinking = true;
        continue;
      }
      if (attempt.gotText || !isTransient(err) || retried >= delays.length) throw err;
      const base = delays[retried]!;
      const delayMs =
        err.retryAfterS !== undefined ? Math.min(MAX_RETRY_AFTER_MS, Math.max(err.retryAfterS * 1000, 1000)) : Math.round(base * (0.75 + random() * 0.5));
      retried += 1;
      opts.onRetry?.({ retry: retried, of: delays.length, delayMs, error: err });
      await sleep(delayMs, signal);
    }
  }
}

async function attemptOnce(
  o: CallOptions & { apiKey: string; model: string; url: string; fetchImpl: typeof fetch; thinking: boolean },
  attempt: Attempt,
): Promise<string> {
  const { provider, apiKey, model, url, fetchImpl, signal } = o;
  const idleMs = o.idleTimeoutMs ?? IDLE_TIMEOUT_MS;
  const firstMs = o.firstByteTimeoutMs ?? FIRST_BYTE_TIMEOUT_MS;
  const totalMs = o.totalTimeoutMs ?? TOTAL_TIMEOUT_MS;

  const controller = new AbortController();
  let why: 'first' | 'idle' | 'total' | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  // Until the first byte of the answer the long first-byte limit applies; after it, the silence limit.
  let gotByte = false;
  const touch = (ms: number = gotByte ? idleMs : firstMs): void => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      why = gotByte ? 'idle' : 'first';
      controller.abort();
    }, ms);
  };
  const totalTimer = setTimeout(() => {
    why = 'total';
    controller.abort();
  }, totalMs);
  const onAbort = (): void => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  const stopped = (): AiProviderError => {
    if (why === 'first') return new AiProviderError('timeout', `The provider sent nothing for ${Math.round(firstMs / 1000)} seconds (the model may have been thinking).`);
    if (why === 'idle') return new AiProviderError('timeout', `The provider stopped answering for ${Math.round(idleMs / 1000)} seconds.`);
    if (why === 'total') return new AiProviderError('timeout', `The provider was still working after ${Math.round(totalMs / 60_000)} minutes, so we stopped waiting.`);
    return new AiProviderError('aborted', 'Cancelled.');
  };
  // Rejects when the attempt is stopped, so a stalled read ends even if the stream ignores the signal.
  const whenStopped = new Promise<never>((_, reject) => {
    controller.signal.addEventListener('abort', () => reject(stopped()), { once: true });
  });
  whenStopped.catch(() => undefined);

  try {
    touch(firstMs);
    let res: Response;
    try {
      res = await Promise.race([
        fetchImpl(url, {
          method: 'POST',
          headers: headers(provider, apiKey.trim()),
          body: JSON.stringify(buildBody(provider, model, o.system, o.user, { stream: true, thinking: o.thinking, maxTokens: o.maxOutputTokens })),
          signal: controller.signal,
          // Nothing of ours goes along: no cookies, no referrer to the provider, no cache.
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          cache: 'no-store',
          redirect: 'error',
        }),
        whenStopped,
      ]);
    } catch (err) {
      if (err instanceof AiProviderError) throw err;
      if (controller.signal.aborted) throw stopped();
      throw new AiProviderError('network', 'Could not reach the provider. Check your connection and try again.');
    }
    // Headers alone are not the answer: a stream keeps the first-byte limit until its first chunk arrives.
    const isStream = res.ok && (res.headers.get('content-type') ?? '').includes('text/event-stream');
    if (!isStream) {
      gotByte = true;
      touch();
    }

    if (!res.ok) {
      const body = await Promise.race([readCapped(res, MAX_RESPONSE_CHARS), whenStopped]).catch((err: unknown) => {
        if (err instanceof AiProviderError) throw err;
        if (controller.signal.aborted) throw stopped();
        throw new AiProviderError('network', 'The connection to the provider dropped.');
      });
      throw statusError(res, body, apiKey);
    }

    if (!(res.headers.get('content-type') ?? '').includes('text/event-stream')) {
      // A provider (or proxy) that answered with one plain JSON document instead of a stream.
      const body = await Promise.race([readCapped(res, MAX_RESPONSE_CHARS), whenStopped]).catch((err: unknown) => {
        if (err instanceof AiProviderError) throw err;
        if (controller.signal.aborted) throw stopped();
        throw new AiProviderError('network', 'The connection to the provider dropped.');
      });
      let json: unknown;
      try {
        json = JSON.parse(body);
      } catch {
        throw new AiProviderError('bad_response', 'The provider did not answer with JSON.');
      }
      return extractText(provider, json);
    }

    if (!res.body) throw new AiProviderError('bad_response', 'The provider sent no answer body.');
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    const parser = new SseParser(MAX_RESPONSE_CHARS);
    const st: StreamState = { text: '', finish: null, done: false };
    const handle = (events: SseEvent[]): void => {
      const before = st.text.length;
      for (const ev of events) {
        applyStreamData(provider, ev.data, st, apiKey);
        if (st.text.length > MAX_RESPONSE_CHARS) throw new AiProviderError('too_large', 'The answer is larger than this page accepts.');
        if (st.done) break;
      }
      if (st.text.length > before) {
        attempt.gotText = true;
        o.onProgress?.(st.text.length);
      }
    };
    try {
      while (!st.done) {
        let chunk: ReadableStreamReadResult<Uint8Array>;
        try {
          chunk = await Promise.race([reader.read(), whenStopped]);
        } catch (err) {
          if (err instanceof AiProviderError) throw err;
          if (controller.signal.aborted) throw stopped();
          throw new AiProviderError('network', 'The connection to the provider dropped.');
        }
        if (chunk.done) break;
        gotByte = true;
        touch();
        try {
          handle(parser.push(decoder.decode(chunk.value, { stream: true })));
        } catch (err) {
          if (err instanceof SseOverflowError) throw new AiProviderError('too_large', 'The answer is larger than this page accepts.');
          throw err;
        }
      }
      if (!st.done) handle(parser.push(decoder.decode()) .concat(parser.finish()));
    } finally {
      void reader.cancel().catch(() => undefined);
    }
    return finishStream(provider, st);
  } finally {
    clearTimeout(idleTimer);
    clearTimeout(totalTimer);
    signal?.removeEventListener('abort', onAbort);
  }
}
