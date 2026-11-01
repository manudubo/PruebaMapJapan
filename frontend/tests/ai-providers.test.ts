import { describe, it, expect, vi, afterEach } from 'vitest';
import { AI_PROVIDERS, providerById } from '../src/data/aiProviders';
import {
  AiProviderError,
  MAX_RESPONSE_CHARS,
  buildBody,
  callProvider,
  extractText,
  normalizeModel,
  scrubSecrets,
} from '../src/modules/ai/providers';

// AI-BYOK-01: provider adapters against a fake fetch. Nothing here talks to a real provider; what the
// real ones answer is listed as unverified in docs/design/AI-ITINERARY-BYOK.md.

const KEY = 'AIzaSyFAKEKEYFORTESTS_1234567890abcdef';
const gemini = providerById('gemini')!;
const openai = providerById('openai')!;
const openrouter = providerById('openrouter')!;

const geminiOk = (text: string) => ({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] });
const chatOk = (content: string, finish = 'stop') => ({ choices: [{ message: { content }, finish_reason: finish }] });

function reply(body: unknown, init: ResponseInit = {}): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: 200, ...init });
}

function fakeFetch(res: Response | ((url: string, init: RequestInit) => Response | Promise<Response>)) {
  return vi.fn(async (url: RequestInfo | URL, init?: RequestInit) =>
    typeof res === 'function' ? res(String(url), init ?? {}) : res,
  ) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}

const base = { apiKey: KEY, system: 'SYS', user: 'USER' };

afterEach(() => vi.useRealTimers());

describe('request shape', () => {
  it('Gemini: key in a header, never in the URL; model in the path; JSON mime type', async () => {
    const f = fakeFetch(reply(geminiOk('{"x":1}')));
    const out = await callProvider({ ...base, provider: gemini, fetchImpl: f });
    expect(out).toBe('{"x":1}');
    const [url, init] = (f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]!;
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:streamGenerateContent?alt=sse');
    expect(url).not.toContain(KEY);
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe(KEY);
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('omit');
    expect(init.referrerPolicy).toBe('no-referrer');
    expect(init.redirect).toBe('error');
    const body = JSON.parse(String(init.body));
    expect(body.systemInstruction.parts[0].text).toBe('SYS');
    expect(body.contents[0].parts[0].text).toBe('USER');
    expect(body.generationConfig.responseMimeType).toBe('application/json');
    expect(body.generationConfig.maxOutputTokens).toBeGreaterThan(0);
    expect(body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'low' });
    expect(JSON.stringify(body)).not.toContain(KEY);
  });

  it('OpenAI: bearer header, json mode, completion cap', async () => {
    const f = fakeFetch(reply(chatOk('{"x":1}')));
    await callProvider({ ...base, provider: openai, model: 'gpt-4.1-mini', fetchImpl: f });
    const [url, init] = (f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]!;
    expect(url).toBe('https://api.openai.com/v1/chat/completions');
    expect((init.headers as Record<string, string>)['Authorization']).toBe(`Bearer ${KEY}`);
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe('gpt-4.1-mini');
    expect(body.messages).toEqual([{ role: 'system', content: 'SYS' }, { role: 'user', content: 'USER' }]);
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.max_completion_tokens).toBeGreaterThan(0);
  });

  it('OpenRouter: own host, no response_format, max_tokens', () => {
    const body = buildBody(openrouter, 'a/b', 'S', 'U');
    expect(body['response_format']).toBeUndefined();
    expect(body['max_tokens']).toBeGreaterThan(0);
  });

  it('every registered provider only ever calls its own origin', async () => {
    for (const p of AI_PROVIDERS) {
      const f = fakeFetch(reply(p.style === 'gemini' ? geminiOk('t') : chatOk('t')));
      await callProvider({ ...base, provider: p, model: 'x/../y'.replace('..', '.'), fetchImpl: f });
      const url = (f as unknown as { mock: { calls: [string][] } }).mock.calls[0]![0];
      expect(new URL(url).origin).toBe(p.origin);
    }
  });

  it('rejects model names that could change the URL or header meaning', () => {
    for (const bad of ['../x', 'a b', 'a?b=1', 'a#b', 'https://evil', 'a\nb', 'x'.repeat(101), '-x']) {
      expect(() => normalizeModel(gemini, bad), bad).toThrow(AiProviderError);
    }
    expect(normalizeModel(gemini, '')).toBe(gemini.defaultModel);
    expect(normalizeModel(gemini, undefined)).toBe(gemini.defaultModel);
    expect(normalizeModel(openrouter, ' anthropic/claude-3.5-sonnet:beta ')).toBe('anthropic/claude-3.5-sonnet:beta');
  });

  it('refuses an empty key without calling the network', async () => {
    const f = fakeFetch(reply(geminiOk('x')));
    await expect(callProvider({ ...base, apiKey: '  ', provider: gemini, fetchImpl: f })).rejects.toMatchObject({ kind: 'auth' });
    expect(f).not.toHaveBeenCalled();
  });
});

describe('provider failures are reported as they are', () => {
  const failing = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    callProvider({ ...base, provider: gemini, fetchImpl: fakeFetch(reply(body, { status, headers })), retryDelaysMs: [] });

  it('429 is a rate_limit with the provider message and Retry-After, not hidden', async () => {
    const err = await failing(429, { error: { message: 'Quota exceeded for metric generate_content_free_tier_requests' } }, { 'Retry-After': '17' }).catch((e) => e);
    expect(err).toBeInstanceOf(AiProviderError);
    expect(err).toMatchObject({ kind: 'rate_limit', status: 429, retryAfterS: 17 });
    expect(err.message).toContain('Quota exceeded');
  });

  it('429 without a readable Retry-After still works', async () => {
    const err = await failing(429, 'slow down').catch((e) => e);
    expect(err).toMatchObject({ kind: 'rate_limit', retryAfterS: undefined });
    expect(err.message).toBe('slow down');
  });

  it.each([400, 401, 403])('%i is an auth problem', async (status) => {
    await expect(failing(status, { error: { message: 'API key not valid' } })).rejects.toMatchObject({ kind: 'auth', status });
  });

  it('5xx is a server problem', async () => {
    await expect(failing(503, { error: { message: 'overloaded' } })).rejects.toMatchObject({ kind: 'server', status: 503 });
  });

  it('a provider that echoes the key in its error never shows it', async () => {
    const err = await failing(401, { error: { message: `Incorrect API key provided: ${KEY}. Authorization: Bearer ${KEY}` } }).catch((e) => e);
    expect(err.message).not.toContain(KEY);
    expect(err.message).toContain('[key]');
    expect(JSON.stringify(err)).not.toContain(KEY);
  });

  it('long error text is clipped', async () => {
    const err = await failing(500, { error: { message: 'x'.repeat(5000) } }).catch((e) => e);
    expect(err.message.length).toBeLessThan(400);
  });

  it('a network failure is "network", with no detail that could carry the key', async () => {
    const f = fakeFetch(() => {
      throw new TypeError(`Failed to fetch https://x/?key=${KEY}`);
    });
    const err = await callProvider({ ...base, provider: gemini, fetchImpl: f }).catch((e) => e);
    expect(err).toMatchObject({ kind: 'network' });
    expect(err.message).not.toContain(KEY);
  });

  it('non-JSON success body and unexpected shapes are bad_response', async () => {
    await expect(callProvider({ ...base, provider: gemini, fetchImpl: fakeFetch(reply('<html>')) })).rejects.toMatchObject({ kind: 'bad_response' });
    await expect(callProvider({ ...base, provider: gemini, fetchImpl: fakeFetch(reply({ hello: 1 })) })).rejects.toMatchObject({ kind: 'bad_response' });
    await expect(callProvider({ ...base, provider: openai, fetchImpl: fakeFetch(reply({ choices: [] })) })).rejects.toMatchObject({ kind: 'bad_response' });
  });
});

describe('answers that are not a usable text', () => {
  it('Gemini safety block, prompt block and truncation', () => {
    expect(() => extractText(gemini, { promptFeedback: { blockReason: 'SAFETY' } })).toThrow(/declined/);
    expect(() => extractText(gemini, { candidates: [{ finishReason: 'SAFETY', content: { parts: [] } }] })).toThrow(AiProviderError);
    expect(() => extractText(gemini, { candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"a":' }] } }] })).toThrow(/cut off/);
  });
  it('OpenAI refusal, filter and truncation', () => {
    expect(() => extractText(openai, { choices: [{ message: { refusal: 'No.' }, finish_reason: 'stop' }] })).toThrow(/refused/);
    expect(() => extractText(openai, chatOk('x', 'content_filter'))).toThrow(/filtered/);
    expect(() => extractText(openai, chatOk('{"a":', 'length'))).toThrow(/cut off/);
    expect(extractText(openai, chatOk('ok'))).toBe('ok');
  });
  it('joins several Gemini parts', () => {
    expect(extractText(gemini, { candidates: [{ content: { parts: [{ text: '{"a"' }, { text: ':1}' }] } }] })).toBe('{"a":1}');
  });
});

describe('size, time and cancellation', () => {
  it('rejects an answer over the character cap, even without Content-Length', async () => {
    const huge = 'x'.repeat(MAX_RESPONSE_CHARS + 10);
    await expect(callProvider({ ...base, provider: openai, fetchImpl: fakeFetch(() => reply(huge)) })).rejects.toMatchObject({ kind: 'too_large' });
  });

  it('rejects a declared size far over the cap before reading', async () => {
    const res = reply('{}', { headers: { 'content-length': String(MAX_RESPONSE_CHARS * 10) } });
    await expect(callProvider({ ...base, provider: openai, fetchImpl: fakeFetch(res) })).rejects.toMatchObject({ kind: 'too_large' });
  });

  it('times out', async () => {
    vi.useFakeTimers();
    const f = fakeFetch((_u, init) => new Promise<Response>((_res, rej) => init.signal!.addEventListener('abort', () => rej(new DOMException('x', 'AbortError')))));
    const p = callProvider({ ...base, provider: gemini, fetchImpl: f, firstByteTimeoutMs: 1000 });
    const caught = p.catch((e) => e);
    await vi.advanceTimersByTimeAsync(1001);
    expect(await caught).toMatchObject({ kind: 'timeout' });
  });

  it('cancel by the person is "aborted", not an error to report', async () => {
    const ctl = new AbortController();
    const f = fakeFetch((_u, init) => new Promise<Response>((_res, rej) => init.signal!.addEventListener('abort', () => rej(new DOMException('x', 'AbortError')))));
    const p = callProvider({ ...base, provider: gemini, fetchImpl: f, signal: ctl.signal }).catch((e) => e);
    ctl.abort();
    expect(await p).toMatchObject({ kind: 'aborted' });
  });
});

describe('scrubSecrets', () => {
  it('removes the key, bearer tokens and key-looking strings', () => {
    const s = scrubSecrets(`bad ${KEY} and Bearer abcdefghijkl and sk-abcdefghijklmnopqrstu`, KEY);
    expect(s).not.toContain(KEY);
    expect(s).not.toContain('abcdefghijkl');
    expect(s).not.toMatch(/sk-abc/);
  });
});
