// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { __setPlannerDeps, describeError, openAiPlanner, resetAiPlanner } from '../src/pages/aiPlanner';
import { AiProviderError } from '../src/modules/ai/providers';
import { providerById } from '../src/data/aiProviders';
import { pickAlternativeModel } from '../src/modules/ai/models';
import { errorOf, flush, outlineOf, router, stop, streamOf, untilPane, visiblePane } from './helpers/aiStaged';

// The dialog while the provider is slow or overloaded, and "Try another model".

const KEY = 'AIzaFAKE-planner-key-1234567890';
const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const ROUTE = outlineOf([stop('Kyoto', '2026-04-01', '2026-04-01')], 'Kyoto');
const busy = (): Response => errorOf(503, 'This model is currently experiencing high demand. Spikes in demand are usually temporary.');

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

describe('while the provider is thinking', () => {
  it('says what is happening in words, keeps Cancel, and shows elapsed time only as a secondary line', async () => {
    const never = vi.fn((_u: unknown, init?: RequestInit) => new Promise<Response>((_r, rej) => init!.signal!.addEventListener('abort', () => rej(new DOMException('x', 'AbortError')))));
    __setPlannerDeps({ fetchImpl: never as unknown as typeof fetch, importTrip: vi.fn(), navigate: vi.fn() });
    openAiPlanner();
    fill();
    await submit();
    expect(visiblePane()).toBe('working');
    const live = byId('ai-working-text');
    expect(live.getAttribute('role')).toBe('status');
    expect(live.getAttribute('aria-live')).toBe('polite');
    expect(live.textContent).toBe('Preparing a few questions about your trip...');
    expect(byId('ai-elapsed').classList.contains('ai-hint')).toBe(true);
    expect(byId('ai-elapsed').textContent).toMatch(/^Elapsed: \d+ seconds?$/);
    expect(byId('ai-stop').textContent).toBe('Cancel');
    expect(byId('ai-working-skip').hasAttribute('hidden')).toBe(false);

    byId('ai-stop').click();
    await flush();
    expect(visiblePane()).toBe('setup');
  });

  it('"Skip questions" while waiting goes straight to the route', async () => {
    const r = router({
      questions: (_c, _n) => new Promise<Response>(() => undefined), // never answers
      route: () => streamOf(ROUTE),
    });
    __setPlannerDeps({ fetchImpl: r.fetch, importTrip: vi.fn(), navigate: vi.fn() });
    openAiPlanner();
    fill();
    await submit();
    byId('ai-working-skip').click();
    await untilPane('route');
    expect(visiblePane()).toBe('route');
    expect(r.of('route')).toHaveLength(1);
  });

  it('a stalled provider is reported with the silence, not "took too long"', () => {
    const t = describeError(new AiProviderError('timeout', 'The provider stopped answering for 45 seconds.'), providerById('gemini')!);
    expect(t.title).toBe('The provider stopped answering');
    expect(t.detail).toContain('45 seconds');
    expect(t.hint).not.toMatch(/took too long/);
  });
});

describe('overloaded provider', () => {
  it('says it is retrying the route, in words, with the wait and the retry number', async () => {
    const r = router({ route: (_c, n) => (n === 1 ? busy() : new Promise<Response>(() => undefined)) });
    __setPlannerDeps({ fetchImpl: r.fetch, importTrip: vi.fn(), navigate: vi.fn(), retryDelaysMs: [3000, 5000] });
    openAiPlanner();
    fill();
    await submit();
    await flush();
    expect(byId('ai-working-text').textContent).toMatch(/^The provider is busy\. Retrying in [2-4] seconds \(retry 1 of 2\)\.\.\.$/);
    byId('ai-stop').click(); // cancel during the wait: no further request
    await flush();
    expect(r.of('route')).toHaveLength(1);
    expect(visiblePane()).toBe('setup');
  });

  it('after the retries it keeps the provider message and offers "Try another model", which runs the lighter one', async () => {
    const r = router({ route: (_c, n) => (n === 1 ? busy() : streamOf(ROUTE)) });
    const base = r.fetch;
    const f = vi.fn(async (url: string, init?: RequestInit) => (init?.method === 'GET' ? new Response(JSON.stringify(LIST), { status: 200 }) : base(url, init)));
    __setPlannerDeps({ fetchImpl: f as unknown as typeof fetch, importTrip: vi.fn(), navigate: vi.fn(), retryDelaysMs: [] });
    openAiPlanner();
    fill();
    await submit();
    await untilPane('error');
    expect(visiblePane()).toBe('error');
    expect(byId('ai-error-detail').textContent).toContain('high demand');
    const alt = byId('ai-error-alt');
    expect(alt.hasAttribute('hidden')).toBe(false);
    expect(alt.textContent).toBe('Try another model');

    alt.click();
    await untilPane('route');
    const routes = r.of('route');
    expect(routes).toHaveLength(2);
    expect(routes[0]!.url).toContain('gemini-3.8-flash:');
    expect(routes[1]!.url).toContain('gemini-3.5-flash-lite:');
    expect(r.of('questions')).toHaveLength(1); // not asked again
    expect(byId<HTMLInputElement>('ai-model').value).toBe('gemini-3.5-flash-lite');
    expect(visiblePane()).toBe('route');
  });

  it('a 400 is shown at once and offers no alternative model', async () => {
    const f = vi.fn(async () => errorOf(400, 'API key not valid'));
    __setPlannerDeps({ fetchImpl: f as unknown as typeof fetch, importTrip: vi.fn(), navigate: vi.fn() });
    openAiPlanner();
    fill();
    await submit();
    await untilPane('error');
    expect(visiblePane()).toBe('error');
    expect(byId('ai-error-alt').hasAttribute('hidden')).toBe(true);
    expect(f).toHaveBeenCalledTimes(2); // the questions (skipped by themselves), then the route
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
  it('say in text above 10 days that the trip is drafted stop by stop, without blocking', () => {
    openAiPlanner();
    const days = byId<HTMLInputElement>('ai-days');
    const hint = byId('ai-days-hint');
    expect(hint.hasAttribute('hidden')).toBe(true);
    days.value = '14';
    days.dispatchEvent(new Event('input'));
    expect(hint.hasAttribute('hidden')).toBe(false);
    expect(hint.textContent).toMatch(/more than 10 days are drafted stop by stop/);
    days.value = '10';
    days.dispatchEvent(new Event('input'));
    expect(hint.hasAttribute('hidden')).toBe(true);
  });
});

