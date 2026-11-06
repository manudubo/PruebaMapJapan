import { describe, it, expect, vi, afterEach } from 'vitest';
import { providerById } from '../src/data/aiProviders';
import { MAX_RESPONSE_CHARS, THINKING_TOKEN_HEADROOM, callProvider, type RetryInfo } from '../src/modules/ai/providers';
import { parseModelJson, validateDraft } from '../src/modules/ai/draft';

// Streaming, idle timeout, retry and cancel against fake fetch. Nothing here talks to a real provider.

const KEY = 'AIzaSyFAKEKEYFORTESTS_1234567890abcdef';
const gemini = providerById('gemini')!;
const openai = providerById('openai')!;
const openrouter = providerById('openrouter')!;
const base = { apiKey: KEY, system: 'SYS', user: 'USER' };
const enc = new TextEncoder();

afterEach(() => vi.useRealTimers());

const gem = (text: string, finish?: string): string =>
  `data: ${JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text }] }, ...(finish ? { finishReason: finish } : {}) }] })}\r\n\r\n`;
const chat = (content: string, finish: string | null = null): string =>
  `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content }, finish_reason: finish }] })}\n\n`;

function sseResponse(chunks: Array<string | Uint8Array>, init: ResponseInit = {}): Response {
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const ch of chunks) c.enqueue(typeof ch === 'string' ? enc.encode(ch) : ch);
      c.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' }, ...init });
}

/** A stream the test feeds by hand. */
function live(): { res: Response; push: (s: string) => void; close: () => void; cancelled: () => boolean } {
  let ctl!: ReadableStreamDefaultController<Uint8Array>;
  let wasCancelled = false;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      ctl = c;
    },
    cancel() {
      wasCancelled = true;
    },
  });
  return {
    res: new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } }),
    push: (s) => {
      if (!wasCancelled) ctl.enqueue(enc.encode(s));
    },
    close: () => ctl.close(),
    cancelled: () => wasCancelled,
  };
}

const errorResponse = (status: number, message: string, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify({ error: { message } }), { status, headers });

function sequence(...items: Array<Response | (() => Response)>) {
  let i = 0;
  const f = vi.fn(async () => {
    const it = items[Math.min(i++, items.length - 1)]!;
    return typeof it === 'function' ? it() : it;
  });
  return f as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}

/** Cut a string into pieces of `n` bytes, which splits multi-byte characters too. */
function bytesIn(text: string, n: number): Uint8Array[] {
  const all = enc.encode(text);
  const out: Uint8Array[] = [];
  for (let i = 0; i < all.length; i += n) out.push(all.slice(i, i + n));
  return out;
}

describe('streamed answers are assembled across awkward chunk boundaries', () => {
  const text = '{"name":"Kyoto 京都 é","n":[1,2,3]}';

  it.each([1, 2, 3, 7, 13])('Gemini, cut every %i bytes', async (n) => {
    const stream = gem(text.slice(0, 10)) + gem(text.slice(10, 25)) + gem(text.slice(25), 'STOP');
    const out = await callProvider({ ...base, provider: gemini, fetchImpl: sequence(sseResponse(bytesIn(stream, n))) });
    expect(out).toBe(text);
  });

  it('OpenAI: comments, a role-only delta, the usage chunk and [DONE]', async () => {
    const stream =
      ': ping\n\n' +
      `data: ${JSON.stringify({ choices: [{ delta: { role: 'assistant', content: '' } }] })}\n\n` +
      chat(text.slice(0, 5)) +
      chat(text.slice(5)) +
      chat('', 'stop') +
      `data: ${JSON.stringify({ choices: [], usage: { total_tokens: 9 } })}\n\n` +
      'data: [DONE]\n\n';
    expect(await callProvider({ ...base, provider: openai, fetchImpl: sequence(sseResponse(bytesIn(stream, 5))) })).toBe(text);
  });

  it('OpenRouter: processing keep-alives before and between chunks', async () => {
    const stream = ': OPENROUTER PROCESSING\n\n: OPENROUTER PROCESSING\n\n' + chat(text) + ': OPENROUTER PROCESSING\n\n' + chat('', 'stop') + 'data: [DONE]\n\n';
    expect(await callProvider({ ...base, provider: openrouter, fetchImpl: sequence(sseResponse(bytesIn(stream, 4))) })).toBe(text);
  });

  it('the request asks for a stream, key only in the header', async () => {
    const f = sequence(sseResponse([chat('{}', 'stop') + 'data: [DONE]\n\n']));
    await callProvider({ ...base, provider: openai, fetchImpl: f });
    const [url, init] = (f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]!;
    expect(JSON.parse(String(init.body)).stream).toBe(true);
    expect(url).not.toContain(KEY);
  });

  it('reports progress as characters arrive', async () => {
    const seen: number[] = [];
    await callProvider({ ...base, provider: gemini, fetchImpl: sequence(sseResponse([gem('abc'), gem('defgh', 'STOP')])), onProgress: (n) => seen.push(n) });
    expect(seen).toEqual([3, 8]);
  });

  it('thought summaries are not part of the answer', async () => {
    const thought = `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'thinking...', thought: true }, { text: '{"a":1}' }] }, finishReason: 'STOP' }] })}\n\n`;
    expect(await callProvider({ ...base, provider: gemini, fetchImpl: sequence(sseResponse([thought])) })).toBe('{"a":1}');
  });

  it('the final text goes through the same strict validation as before', async () => {
    const trip = {
      name: 'Kyoto',
      destinations: [{ city_name: 'Kyoto', country: 'Japan', lat: 35.0116, lng: 135.7681, days: [{ date: '2026-04-01', activities: [{ name: 'Fushimi Inari' }] }] }],
    };
    const raw = await callProvider({ ...base, provider: gemini, fetchImpl: sequence(sseResponse(bytesIn(gem(JSON.stringify(trip), 'STOP'), 9))) });
    const parsed = parseModelJson(raw);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(validateDraft(parsed.value, { start: '2026-04-01', end: '2026-04-01' }).ok).toBe(true);
  });
});

describe('streams that end badly', () => {
  it('Gemini MAX_TOKENS and OpenAI length are "truncated"', async () => {
    await expect(callProvider({ ...base, provider: gemini, fetchImpl: sequence(sseResponse([gem('{"a":', 'MAX_TOKENS')])) })).rejects.toMatchObject({ kind: 'truncated' });
    await expect(callProvider({ ...base, provider: openai, fetchImpl: sequence(sseResponse([chat('{"a":'), chat('', 'length'), 'data: [DONE]\n\n'])) })).rejects.toMatchObject({ kind: 'truncated' });
  });

  it('a safety stop, a prompt block, a refusal and a content filter are "blocked"', async () => {
    await expect(callProvider({ ...base, provider: gemini, fetchImpl: sequence(sseResponse([gem('x', 'SAFETY')])) })).rejects.toMatchObject({ kind: 'blocked' });
    const block = `data: ${JSON.stringify({ promptFeedback: { blockReason: 'OTHER' } })}\n\n`;
    await expect(callProvider({ ...base, provider: gemini, fetchImpl: sequence(sseResponse([block])) })).rejects.toMatchObject({ kind: 'blocked' });
    const refusal = `data: ${JSON.stringify({ choices: [{ delta: { refusal: 'No.' } }] })}\n\n`;
    await expect(callProvider({ ...base, provider: openai, fetchImpl: sequence(sseResponse([refusal])) })).rejects.toMatchObject({ kind: 'blocked' });
    await expect(callProvider({ ...base, provider: openai, fetchImpl: sequence(sseResponse([chat('x', 'content_filter')])) })).rejects.toMatchObject({ kind: 'blocked' });
  });

  it('a provider error object in the middle of the stream is typed, scrubbed, and not retried once text arrived', async () => {
    const err = `data: ${JSON.stringify({ error: { code: 500, message: `boom for ${KEY}` }, choices: [{ finish_reason: 'error', delta: { content: '' } }] })}\n\n`;
    const f = sequence(sseResponse([chat('{"a'), err]));
    const caught = await callProvider({ ...base, provider: openrouter, fetchImpl: f }).catch((e) => e);
    expect(caught).toMatchObject({ kind: 'server', status: 500 });
    expect(caught.message).not.toContain(KEY);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('a 503 error object after text is not retried either', async () => {
    const err = `data: ${JSON.stringify({ error: { code: 503, status: 'UNAVAILABLE', message: 'overloaded' } })}\n\n`;
    const f = sequence(sseResponse([gem('{"a'), err]));
    await expect(callProvider({ ...base, provider: gemini, fetchImpl: f })).rejects.toMatchObject({ kind: 'server', status: 503 });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('a stream that stops without a finish signal is a dropped connection', async () => {
    await expect(callProvider({ ...base, provider: gemini, fetchImpl: sequence(sseResponse([gem('{"a":')])) })).rejects.toMatchObject({ kind: 'network' });
  });

  it('an empty stream is not an answer', async () => {
    await expect(callProvider({ ...base, provider: gemini, fetchImpl: sequence(sseResponse([': hi\n\n'])) })).rejects.toMatchObject({ kind: 'bad_response' });
  });

  it('data that is not JSON is a bad response', async () => {
    await expect(callProvider({ ...base, provider: openai, fetchImpl: sequence(sseResponse(['data: <html>\n\n'])) })).rejects.toMatchObject({ kind: 'bad_response' });
  });

  it('caps the accumulated text and stops reading', async () => {
    const l = live();
    const p = callProvider({ ...base, provider: openai, fetchImpl: sequence(l.res) }).catch((e) => e);
    l.push(chat('x'.repeat(MAX_RESPONSE_CHARS + 5)));
    expect(await p).toMatchObject({ kind: 'too_large' });
    expect(l.cancelled()).toBe(true);
  });

  it('caps a line that never ends', async () => {
    const l = live();
    const p = callProvider({ ...base, provider: openai, fetchImpl: sequence(l.res) }).catch((e) => e);
    l.push('data: ' + 'x'.repeat(MAX_RESPONSE_CHARS + 5));
    expect(await p).toMatchObject({ kind: 'too_large' });
  });
});

describe('idle and total timeouts', () => {
  it('fires when the stream stalls, with the silence in the message', async () => {
    vi.useFakeTimers();
    const l = live();
    const p = callProvider({ ...base, provider: gemini, fetchImpl: sequence(l.res) }).catch((e) => e);
    l.push(gem('{"a"'));
    await vi.advanceTimersByTimeAsync(44_000);
    await vi.advanceTimersByTimeAsync(2_000);
    const err = await p;
    expect(err).toMatchObject({ kind: 'timeout' });
    expect(err.message).toContain('stopped answering for 45 seconds');
    expect(l.cancelled()).toBe(true);
  });

  it('waits up to 120 s for the FIRST byte (the model is thinking), even with the headers already there', async () => {
    vi.useFakeTimers();
    const l = live();
    const p = callProvider({ ...base, provider: gemini, fetchImpl: sequence(l.res) });
    await vi.advanceTimersByTimeAsync(100_000); // far past the 45 s silence limit, still before the first byte
    l.push(gem('{"ok":true}', 'STOP'));
    l.close();
    expect(await p).toBe('{"ok":true}');
  });

  it('gives up at 120 s without a first byte, and says the model may have been thinking', async () => {
    vi.useFakeTimers();
    const l = live();
    const p = callProvider({ ...base, provider: gemini, fetchImpl: sequence(l.res) }).catch((e) => e);
    await vi.advanceTimersByTimeAsync(119_000);
    await vi.advanceTimersByTimeAsync(2_000);
    const err = await p;
    expect(err).toMatchObject({ kind: 'timeout' });
    expect(err.message).toContain('sent nothing for 120 seconds');
  });

  it('after the first byte the 45 s silence limit applies again', async () => {
    vi.useFakeTimers();
    const l = live();
    const p = callProvider({ ...base, provider: gemini, fetchImpl: sequence(l.res) }).catch((e) => e);
    await vi.advanceTimersByTimeAsync(110_000);
    l.push(gem('{"a"'));
    await vi.advanceTimersByTimeAsync(40_000); // no timeout yet
    l.push(gem(':1'));
    await vi.advanceTimersByTimeAsync(46_000);
    expect(await p).toMatchObject({ kind: 'timeout', message: expect.stringContaining('45 seconds') });
  });

  it('sends the output cap it was given', async () => {
    const f = sequence(sseResponse([gem('{}', 'STOP')]));
    await callProvider({ ...base, provider: gemini, fetchImpl: f, maxOutputTokens: 1234 });
    const body = JSON.parse(String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body)) as { generationConfig: { maxOutputTokens: number } };
    // gemini-3.x also gets room for hidden thinking tokens on top of the cap asked for.
    expect(body.generationConfig.maxOutputTokens).toBe(1234 + THINKING_TOKEN_HEADROOM);
  });

  it('fires when the headers never come', async () => {
    vi.useFakeTimers();
    const f = vi.fn((_u: unknown, init: RequestInit) => new Promise<Response>((_r, rej) => init.signal!.addEventListener('abort', () => rej(new DOMException('x', 'AbortError'))))) as unknown as typeof fetch;
    const p = callProvider({ ...base, provider: gemini, fetchImpl: f, firstByteTimeoutMs: 1000 }).catch((e) => e);
    await vi.advanceTimersByTimeAsync(1001);
    const err = await p;
    expect(err).toMatchObject({ kind: 'timeout' });
    expect(err.message).toContain('sent nothing for 1 second ');
  });

  it('does not fire while data (or keep-alive comments) keep flowing, even past the idle time', async () => {
    vi.useFakeTimers();
    const l = live();
    const p = callProvider({ ...base, provider: openrouter, fetchImpl: sequence(l.res), idleTimeoutMs: 60_000, totalTimeoutMs: 600_000 });
    for (let i = 0; i < 6; i++) {
      await vi.advanceTimersByTimeAsync(40_000); // 240 s in all: four idle periods
      l.push(i % 2 ? ': OPENROUTER PROCESSING\n\n' : chat('x'));
    }
    l.push(chat('', 'stop') + 'data: [DONE]\n\n');
    l.close();
    expect(await p).toBe('xxx');
  });

  it('the overall cap still ends a stream that never finishes', async () => {
    vi.useFakeTimers();
    const l = live();
    const p = callProvider({ ...base, provider: openai, fetchImpl: sequence(l.res), idleTimeoutMs: 60_000, totalTimeoutMs: 120_000 }).catch((e) => e);
    for (let i = 0; i < 14; i++) {
      await vi.advanceTimersByTimeAsync(10_000);
      l.push(chat('x'));
    }
    const err = await p;
    expect(err).toMatchObject({ kind: 'timeout' });
    expect(err.message).toContain('still working after 2 minutes');
  });
});

describe('cancel', () => {
  it('cancel in the middle of the stream is "aborted" and stops reading', async () => {
    const l = live();
    const ctl = new AbortController();
    const p = callProvider({ ...base, provider: gemini, fetchImpl: sequence(l.res), signal: ctl.signal }).catch((e) => e);
    l.push(gem('{"a"'));
    await Promise.resolve();
    ctl.abort();
    expect(await p).toMatchObject({ kind: 'aborted' });
    expect(l.cancelled()).toBe(true);
  });
});

describe('thinking config', () => {
  it('a 400 that names the thinking config is retried once without it', async () => {
    const f = sequence(errorResponse(400, 'Invalid JSON payload received. Unknown name "thinkingConfig" at generation_config'), sseResponse([gem('{"a":1}', 'STOP')]));
    expect(await callProvider({ ...base, provider: gemini, fetchImpl: f })).toBe('{"a":1}');
    const calls = (f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls;
    expect(calls).toHaveLength(2);
    expect(JSON.parse(String(calls[0]![1].body)).generationConfig.thinkingConfig).toBeDefined();
    expect(JSON.parse(String(calls[1]![1].body)).generationConfig.thinkingConfig).toBeUndefined();
  });

  it('only once, and not for an unrelated 400', async () => {
    const f1 = sequence(() => errorResponse(400, 'thinking level is not supported'));
    await expect(callProvider({ ...base, provider: gemini, fetchImpl: f1 })).rejects.toMatchObject({ status: 400 });
    expect(f1).toHaveBeenCalledTimes(2);
    const f2 = sequence(errorResponse(400, 'API key not valid'));
    await expect(callProvider({ ...base, provider: gemini, fetchImpl: f2 })).rejects.toMatchObject({ kind: 'auth' });
    expect(f2).toHaveBeenCalledTimes(1);
  });

  it('is not sent to older Gemini ids or to the other providers', async () => {
    const f = sequence(sseResponse([gem('{}', 'STOP')]));
    await callProvider({ ...base, provider: gemini, model: 'gemini-2.0-flash', fetchImpl: f });
    expect(JSON.parse(String((f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]![1].body)).generationConfig.thinkingConfig).toBeUndefined();
    const g = sequence(sseResponse([chat('{}', 'stop'), 'data: [DONE]\n\n']));
    await callProvider({ ...base, provider: openai, fetchImpl: g });
    expect(String((g as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]![1].body)).not.toContain('thinking');
  });
});

describe('retry of an overloaded provider', () => {
  const ok = (): Response => sseResponse([gem('{"a":1}', 'STOP')]);
  const busy = (): Response =>
    errorResponse(503, 'This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.');

  it('503 then 200 retries and succeeds, telling the caller about the wait', async () => {
    vi.useFakeTimers();
    const f = sequence(busy, ok);
    const infos: RetryInfo[] = [];
    const p = callProvider({ ...base, provider: gemini, fetchImpl: f, random: () => 0.5, onRetry: (i) => infos.push(i) });
    await vi.advanceTimersByTimeAsync(1999);
    expect(f).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2);
    expect(await p).toBe('{"a":1}');
    expect(f).toHaveBeenCalledTimes(2);
    expect(infos).toHaveLength(1);
    expect(infos[0]).toMatchObject({ retry: 1, of: 3, delayMs: 2000 });
  });

  it('503 four times: waits about 2, 5 and 12 seconds, then shows the provider error', async () => {
    vi.useFakeTimers();
    const f = sequence(busy);
    const infos: number[] = [];
    const p = callProvider({ ...base, provider: gemini, fetchImpl: f, random: () => 0.5, onRetry: (i) => infos.push(i.delayMs) }).catch((e) => e);
    await vi.advanceTimersByTimeAsync(2000);
    expect(f).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(5000);
    expect(f).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(12_000);
    expect(f).toHaveBeenCalledTimes(4);
    const err = await p;
    expect(err).toMatchObject({ kind: 'server', status: 503 });
    expect(err.message).toContain('high demand');
    expect(infos).toEqual([2000, 5000, 12_000]);
  });

  it('jitter keeps the pause within 25 percent', async () => {
    for (const [r, want] of [[0, 1500], [0.999, 2500]] as const) {
      vi.useFakeTimers();
      const got: number[] = [];
      const p = callProvider({ ...base, provider: gemini, fetchImpl: sequence(busy, ok), random: () => r, onRetry: (i) => got.push(i.delayMs) });
      await vi.advanceTimersByTimeAsync(3000);
      await p;
      expect(Math.abs(got[0]! - want)).toBeLessThanOrEqual(1);
      vi.useRealTimers();
    }
  });

  it('a 503 delivered as a stream error before any text is retried too', async () => {
    vi.useFakeTimers();
    const err = `data: ${JSON.stringify({ error: { code: 503, status: 'UNAVAILABLE', message: 'overloaded' } })}\n\n`;
    const f = sequence(() => sseResponse([err]), ok);
    const p = callProvider({ ...base, provider: gemini, fetchImpl: f, random: () => 0.5 });
    await vi.advanceTimersByTimeAsync(2001);
    expect(await p).toBe('{"a":1}');
  });

  it('429 with a short Retry-After waits that long; a used-up quota or a long wait is not retried', async () => {
    vi.useFakeTimers();
    const f = sequence(() => errorResponse(429, 'slow down', { 'Retry-After': '4' }), ok);
    const p = callProvider({ ...base, provider: gemini, fetchImpl: f });
    await vi.advanceTimersByTimeAsync(3999);
    expect(f).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2);
    expect(await p).toBe('{"a":1}');

    const quota = sequence(() => errorResponse(429, 'You exceeded your current quota, please check your plan and billing details.'));
    await expect(callProvider({ ...base, provider: gemini, fetchImpl: quota })).rejects.toMatchObject({ kind: 'rate_limit' });
    expect(quota).toHaveBeenCalledTimes(1);

    const long = sequence(() => errorResponse(429, 'wait', { 'Retry-After': '120' }));
    await expect(callProvider({ ...base, provider: gemini, fetchImpl: long })).rejects.toMatchObject({ retryAfterS: 120 });
    expect(long).toHaveBeenCalledTimes(1);
  });

  it.each([[400, 'auth'], [401, 'auth'], [403, 'auth'], [404, 'model_unavailable'], [500, 'server']] as const)('%i is not retried', async (status, kind) => {
    const f = sequence(() => errorResponse(status, 'nope'));
    await expect(callProvider({ ...base, provider: gemini, model: 'gemini-2.0-flash', fetchImpl: f })).rejects.toMatchObject({ kind });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('cancel while waiting to retry aborts without another request', async () => {
    vi.useFakeTimers();
    const f = sequence(busy, ok);
    const ctl = new AbortController();
    const p = callProvider({ ...base, provider: gemini, fetchImpl: f, signal: ctl.signal, random: () => 0.5 }).catch((e) => e);
    await vi.advanceTimersByTimeAsync(500); // inside the first pause
    expect(f).toHaveBeenCalledTimes(1);
    ctl.abort();
    expect(await p).toMatchObject({ kind: 'aborted' });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('retryDelaysMs: [] turns retrying off', async () => {
    const f = sequence(busy, ok);
    await expect(callProvider({ ...base, provider: gemini, fetchImpl: f, retryDelaysMs: [] })).rejects.toMatchObject({ status: 503 });
    expect(f).toHaveBeenCalledTimes(1);
  });
});
