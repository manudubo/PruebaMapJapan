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
/** How long one generation may take before we stop waiting. */
export const DEFAULT_TIMEOUT_MS = 120_000;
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
  timeoutMs?: number;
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
export function buildBody(provider: AiProvider, model: string, system: string, user: string): Record<string, unknown> {
  if (provider.style === 'gemini') {
    return {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: {
        ...(provider.sendTemperature ? { temperature: 0.7 } : {}),
        [provider.maxTokensParam]: MAX_OUTPUT_TOKENS,
        ...(provider.jsonMode ? { responseMimeType: 'application/json' } : {}),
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
    [provider.maxTokensParam]: MAX_OUTPUT_TOKENS,
    ...(provider.jsonMode ? { response_format: { type: 'json_object' } } : {}),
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
  const detail = clipError(providerMessage(bodyText), apiKey);
  const s = res.status;
  if (s === 404 || ((s === 400 || s === 403 || s === 410) && MODEL_GONE.test(detail))) {
    return new AiProviderError('model_unavailable', detail || 'The provider does not know this model.', s);
  }
  if (s === 429) {
    return new AiProviderError('rate_limit', detail || 'The provider says too many requests or the quota is used up.', s, parseRetryAfter(res));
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

/**
 * Send the prompt and return the model's text. Resolves only with non-empty text; every other outcome
 * throws an AiProviderError whose message is safe to show (the key is scrubbed from it).
 */
export async function callProvider(opts: CallOptions): Promise<string> {
  const { provider, apiKey, system, user, signal, fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = opts;
  if (!apiKey.trim()) throw new AiProviderError('auth', 'Enter your API key first.');
  const model = normalizeModel(provider, opts.model);
  // The URL is built from the registry origin plus an encoded model: it cannot leave the provider's host.
  const url = providerUrl(provider, model);

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }

  try {
    let res: Response;
    try {
      res = await fetchImpl(url, {
        method: 'POST',
        headers: headers(provider, apiKey.trim()),
        body: JSON.stringify(buildBody(provider, model, system, user)),
        signal: controller.signal,
        // Nothing of ours goes along: no cookies, no referrer to the provider, no cache.
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        redirect: 'error',
      });
    } catch (err) {
      if (timedOut) throw new AiProviderError('timeout', 'The provider took too long to answer.');
      if (controller.signal.aborted) throw new AiProviderError('aborted', 'Cancelled.');
      void err;
      throw new AiProviderError('network', 'Could not reach the provider. Check your connection and try again.');
    }

    const body = await readCapped(res, MAX_RESPONSE_CHARS).catch((err: unknown) => {
      if (err instanceof AiProviderError) throw err;
      if (timedOut) throw new AiProviderError('timeout', 'The provider took too long to answer.');
      if (controller.signal.aborted) throw new AiProviderError('aborted', 'Cancelled.');
      throw new AiProviderError('network', 'The connection to the provider dropped.');
    });

    if (!res.ok) throw statusError(res, body, apiKey);

    let json: unknown;
    try {
      json = JSON.parse(body);
    } catch {
      throw new AiProviderError('bad_response', 'The provider did not answer with JSON.');
    }
    return extractText(provider, json);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
