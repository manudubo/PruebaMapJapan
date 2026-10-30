// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { __setPlannerDeps, describeError, openAiPlanner, resetAiPlanner } from '../src/pages/aiPlanner';
import { AiProviderError } from '../src/modules/ai/providers';
import { providerById } from '../src/data/aiProviders';
import { pickAlternativeModel } from '../src/modules/ai/models';

// The dialog while the answer streams, retries an overloaded provider and offers another model.

const KEY = 'AIzaFAKE-planner-key-1234567890';
const enc = new TextEncoder();
const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const visiblePane = (): string => document.querySelector('[data-pane]:not([hidden])')!.getAttribute('data-pane')!;
const flush = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
};
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const TRIP = {
  name: 'Kyoto',
  destinations: [{ city_name: 'Kyoto', country: 'Japan', lat: 35.0116, lng: 135.7681, days: [{ date: '2026-04-01', activities: [{ name: 'Fushimi Inari' }] }] }],
};
const gem = (text: string, finish?: string): string =>
  `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, ...(finish ? { finishReason: finish } : {}) }] })}\n\n`;
const stream = (...chunks: string[]): Response =>
  new Response(new ReadableStream<Uint8Array>({ start(c) { for (const x of chunks) c.enqueue(enc.encode(x)); c.close(); } }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
const busy = (): Response => new Response(JSON.stringify({ error: { message: 'This model is currently experiencing high demand. Spikes in demand are usually temporary.' } }), { status: 503 });

const LIST = {
  models: [
    { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-3.6-flash', supportedGenerationMethods: ['generateContent'] },
  ],
};

function fill(): void {
  byId<HTMLInputElement>('ai-key').value = KEY;
  byId<HTMLTextAreaElement>('ai-prompt').value = 'Temples';
  byId<HTMLInputElement>('ai-days').value = '1';
  byId<HTMLInputElement>('ai-start').value = '2026-04-01';
}
const submit = async (): Promise<void> => {
  byId<HTMLFormElement>('ai-setup-form').requestSubmit();
  await flush();
};

beforeEach(() => {
  document.body.innerHTML = '<div class="container"></div>';
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  resetAiPlanner();
  __setPlannerDeps({});
});

describe('progress while the answer streams', () => {
  it('shows "Receiving the plan... N characters" in a polite live region, and keeps Cancel', async () => {
    let ctl!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({ start(c) { ctl = c; } });
    const res = new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    __setPlannerDeps({ fetchImpl: vi.fn(async () => res) as unknown as typeof fetch, importTrip: vi.fn(), navigate: vi.fn() });
    openAiPlanner();
    fill();
    await submit();
    expect(visiblePane()).toBe('working');
    const live = byId('ai-working-text');
    expect(live.getAttribute('role')).toBe('status');
    expect(live.getAttribute('aria-live')).toBe('polite');
    expect(live.textContent).toContain('Asking');

    ctl.enqueue(enc.encode(gem('x'.repeat(1234))));
    await wait(1150); // the region is refreshed once a second
    expect(live.textContent).toBe('Receiving the plan... 1,234 characters');
    expect(byId('ai-elapsed').textContent).toMatch(/^Elapsed: \d+ seconds?$/);
    expect(byId('ai-stop').textContent).toBe('Cancel');

    byId('ai-stop').click();
    await flush();
    expect(visiblePane()).toBe('setup');
  });

  it('a finished stream lands on the preview', async () => {
    __setPlannerDeps({ fetchImpl: vi.fn(async () => stream(gem(JSON.stringify(TRIP).slice(0, 40)), gem(JSON.stringify(TRIP).slice(40), 'STOP'))) as unknown as typeof fetch, importTrip: vi.fn(), navigate: vi.fn() });
    openAiPlanner();
    fill();
    await submit();
    expect(visiblePane()).toBe('preview');
  });

  it('a stalled provider is reported with the silence, not "took too long"', () => {
    const t = describeError(new AiProviderError('timeout', 'The provider stopped answering for 60 seconds.'), providerById('gemini')!);
    expect(t.title).toBe('The provider stopped answering');
    expect(t.detail).toContain('60 seconds');
    expect(t.hint).not.toMatch(/took too long/);
  });
});

describe('overloaded provider', () => {
  it('says it is retrying, in words, with the wait and the retry number', async () => {
    const f = vi.fn().mockImplementationOnce(async () => busy()).mockImplementation(async () => new Promise<Response>(() => undefined));
    __setPlannerDeps({ fetchImpl: f as unknown as typeof fetch, importTrip: vi.fn(), navigate: vi.fn(), retryDelaysMs: [3000, 5000] });
    openAiPlanner();
    fill();
    await submit();
    expect(byId('ai-working-text').textContent).toMatch(/^The provider is busy\. Retrying in [2-4] seconds \(retry 1 of 2\)\.\.\.$/);
    byId('ai-stop').click(); // cancel during the wait: no second request
    await flush();
    expect(f).toHaveBeenCalledTimes(1);
    expect(visiblePane()).toBe('setup');
  });

  it('after the retries it keeps the provider message and offers "Try another model", which runs the lighter one', async () => {
    const calls: Array<{ url: string; body: string }> = [];
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'GET') return new Response(JSON.stringify(LIST), { status: 200 });
      calls.push({ url, body: String(init?.body) });
      return calls.length === 1 ? busy() : stream(gem(JSON.stringify(TRIP), 'STOP'));
    });
    __setPlannerDeps({ fetchImpl: f as unknown as typeof fetch, importTrip: vi.fn(), navigate: vi.fn(), retryDelaysMs: [] });
    openAiPlanner();
    fill();
    await submit();
    expect(visiblePane()).toBe('error');
    expect(byId('ai-error-detail').textContent).toContain('high demand');
    const alt = byId('ai-error-alt');
    expect(alt.hasAttribute('hidden')).toBe(false);
    expect(alt.textContent).toBe('Try another model');

    alt.click();
    await flush();
    await flush();
    expect(calls).toHaveLength(2);
    expect(calls[0]!.url).toContain('gemini-3.8-flash:');
    expect(calls[1]!.url).toContain('gemini-3.5-flash-lite:');
    expect(byId<HTMLInputElement>('ai-model').value).toBe('gemini-3.5-flash-lite');
    expect(visiblePane()).toBe('preview');
  });

  it('a 400 is shown at once and offers no alternative model', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ error: { message: 'API key not valid' } }), { status: 400 }));
    __setPlannerDeps({ fetchImpl: f as unknown as typeof fetch, importTrip: vi.fn(), navigate: vi.fn() });
    openAiPlanner();
    fill();
    await submit();
    expect(visiblePane()).toBe('error');
    expect(byId('ai-error-alt').hasAttribute('hidden')).toBe(true);
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe('pickAlternativeModel', () => {
  const gemini = providerById('gemini')!;
  const m = (id: string) => ({ id, label: id });
  it('prefers a lite sibling and never the failed model', () => {
    expect(pickAlternativeModel(gemini, [m('gemini-3.8-flash'), m('gemini-3.5-flash-lite'), m('gemini-3.6-flash')], 'gemini-3.8-flash')).toBe('gemini-3.5-flash-lite');
    expect(pickAlternativeModel(gemini, [m('gemini-3.8-flash'), m('gemini-3.6-flash')], 'gemini-3.8-flash')).toBe('gemini-3.6-flash');
    expect(pickAlternativeModel(gemini, [m('gemini-3.8-flash')], 'gemini-3.8-flash')).toBeNull();
  });
});

describe('long trips', () => {
  it('warn in text above 10 days, without blocking', () => {
    openAiPlanner();
    const days = byId<HTMLInputElement>('ai-days');
    const hint = byId('ai-days-hint');
    expect(hint.hasAttribute('hidden')).toBe(true);
    days.value = '14';
    days.dispatchEvent(new Event('input'));
    expect(hint.hasAttribute('hidden')).toBe(false);
    expect(hint.textContent).toMatch(/more than 10 days take longer/);
    days.value = '10';
    days.dispatchEvent(new Event('input'));
    expect(hint.hasAttribute('hidden')).toBe(true);
  });
});
