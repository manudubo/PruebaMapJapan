// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { __setPlannerDeps, closeAiPlanner, openAiPlanner, resetAiPlanner } from '../src/pages/aiPlanner';
import { errorOf, flush, outlineOf, pieceFor, router, stop, streamOf, untilPane, visiblePane } from './helpers/aiStaged';

// The dialog's diagnostics: model per stage, technical details, copy button, test the connection, fallback words.

const KEY = 'AIzaFAKE-planner-key-1234567890';
const PROMPT = 'My secret trip wish about hidden onsen';
const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const ROUTE = outlineOf([stop('Kyoto', '2026-04-01', '2026-04-01')], 'Kyoto');
const busy = (): Response => errorOf(503, 'This model is currently experiencing high demand.');

function fill(): void {
  byId<HTMLInputElement>('ai-key').value = KEY;
  byId<HTMLTextAreaElement>('ai-prompt').value = PROMPT;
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
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('the form says which model each stage uses', () => {
  it('shows a text line, defaults to the fast model, and follows the "Model for details" field', () => {
    openAiPlanner();
    expect(document.querySelector('label[for="ai-model"]')!.textContent).toBe('Model for details (optional)');
    expect(byId('ai-model-plan').textContent).toBe('Questions, route and details all use gemini-3.6-flash.');
    const model = byId<HTMLInputElement>('ai-model');
    model.value = 'gemini-3.8-flash';
    model.dispatchEvent(new Event('input'));
    expect(byId('ai-model-plan').textContent).toBe('Questions and route use gemini-3.6-flash. Details use gemini-3.8-flash.');
    expect(model.getAttribute('placeholder')).toBe('gemini-3.6-flash (fast, default)');
  });

  it('questions and route go to the fast model even when a heavy one is chosen for the details', async () => {
    const r = router({ questions: () => streamOf({ questions: [] }), route: () => streamOf(ROUTE), 'stop details': (c) => streamOf(pieceFor(c)) });
    __setPlannerDeps({ fetchImpl: r.fetch, importTrip: vi.fn(), navigate: vi.fn(), retryDelaysMs: [] });
    openAiPlanner();
    fill();
    byId<HTMLInputElement>('ai-model').value = 'gemini-3.8-flash';
    await submit();
    await untilPane('route');
    byId('ai-route-go').click();
    await flush();
    byId('ai-cities-skip-all').click();
    await untilPane('preview');
    expect(r.of('questions')[0]!.url).toContain('gemini-3.6-flash:');
    expect(r.of('route')[0]!.url).toContain('gemini-3.6-flash:');
    expect(r.of('stop details')[0]!.url).toContain('gemini-3.8-flash:');
  });
});

describe('technical details in the error pane', () => {
  async function failRoute(): Promise<void> {
    const r = router({ route: () => busy() });
    __setPlannerDeps({ fetchImpl: r.fetch, importTrip: vi.fn(), navigate: vi.fn(), retryDelaysMs: [] });
    openAiPlanner();
    fill();
    await submit();
    await untilPane('error');
  }

  it('is a collapsed disclosure with plain selectable text: stage, model, endpoint, status, no key, no prompt', async () => {
    await failRoute();
    expect(visiblePane()).toBe('error');
    const box = byId<HTMLDetailsElement>('ai-error-tech');
    expect(box.hasAttribute('hidden')).toBe(false);
    expect(box.open).toBe(false);
    expect(box.querySelector('summary')!.textContent).toBe('Technical details');
    const text = byId('ai-error-tech-text').textContent!;
    expect(text).toContain('Stage: route');
    expect(text).toContain('Model: gemini-3.6-flash');
    expect(text).toContain('streaming (SSE)');
    expect(text).toContain('HTTP status: 503');
    expect(text).toMatch(/Request size: \d+ characters/);
    expect(text).not.toContain(KEY);
    expect(text).not.toContain(PROMPT);
    expect(byId('ai-error-tech-text').getAttribute('tabindex')).toBe('0');
    expect(byId('ai-error-tech-text').getAttribute('aria-label')).toBe('Technical details text');
  });

  it('also console.debugs the same object', async () => {
    const dbg = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    await failRoute();
    expect(dbg).toHaveBeenCalledWith('[plan-with-ai] provider call', expect.objectContaining({ stage: 'route' }));
    expect(JSON.stringify(dbg.mock.calls)).not.toContain(KEY);
  });

  it('Copy details copies exactly the text and says so in a polite status', async () => {
    await failRoute();
    const write = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true });
    const btn = byId('ai-error-copy');
    expect(btn.textContent).toBe('Copy details');
    btn.click();
    await flush();
    expect(write).toHaveBeenCalledWith(byId('ai-error-tech-text').textContent);
    expect(byId('ai-error-copy-status').textContent).toBe('Details copied.');
    expect(byId('ai-error-copy-status').getAttribute('role')).toBe('status');
  });

  it('when the clipboard is not available the text is selected and the status says what to do', async () => {
    await failRoute();
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    byId('ai-error-copy').click();
    await flush();
    expect(byId('ai-error-copy-status').textContent).toContain('The text is selected');
    const sel = document.getSelection()!;
    expect(sel.rangeCount).toBe(1);
    expect(byId('ai-error-tech-text').contains(sel.anchorNode)).toBe(true);
  });

  it('is hidden when the failure was not a provider call (nothing recorded)', async () => {
    const r = router({ questions: () => streamOf({ questions: [] }), route: () => streamOf({ name: 'x', stops: [] }) });
    __setPlannerDeps({ fetchImpl: r.fetch, importTrip: vi.fn(), navigate: vi.fn(), retryDelaysMs: [] });
    openAiPlanner();
    fill();
    await submit();
    await untilPane('error');
    expect(byId('ai-error-tech').hasAttribute('hidden')).toBe(true);
  });
});

describe('automatic fallback in the dialog', () => {
  it('a heavy details model that stays overloaded: the live region says so in words, once, and the fast model finishes', async () => {
    const r = router({
      questions: () => streamOf({ questions: [] }),
      route: () => streamOf(ROUTE),
      'stop details': (c) => (c.url.includes('3.8-flash:') ? busy() : streamOf(pieceFor(c))),
    });
    __setPlannerDeps({ fetchImpl: r.fetch, importTrip: vi.fn(), navigate: vi.fn(), retryDelaysMs: [] });
    openAiPlanner();
    fill();
    byId<HTMLInputElement>('ai-model').value = 'gemini-3.8-flash';
    await submit();
    await untilPane('route');
    const seen: string[] = [];
    const detail = byId('ai-build-detail');
    new MutationObserver(() => seen.push(detail.textContent ?? '')).observe(detail, { childList: true, characterData: true, subtree: true });
    byId('ai-route-go').click();
    await flush();
    byId('ai-cities-skip-all').click();
    await untilPane('preview');
    const stops = r.of('stop details');
    expect(stops).toHaveLength(2); // the first backup answers: no further hop
    expect(stops[0]!.url).toContain('gemini-3.8-flash:');
    expect(stops[1]!.url).toContain('gemini-3.6-flash:');
    expect(seen.some((t) => t.includes('The model is overloaded. Trying gemini-3.6-flash.'))).toBe(true);
    expect(byId('ai-build-detail').getAttribute('class')).toBe('ai-hint');
  });

  it('a stop that fails after the fallback shows both attempts in the drafting pane details', async () => {
    const r = router({
      questions: () => streamOf({ questions: [] }),
      route: () => streamOf(ROUTE),
      'stop details': () => busy(),
    });
    __setPlannerDeps({ fetchImpl: r.fetch, importTrip: vi.fn(), navigate: vi.fn(), retryDelaysMs: [] });
    openAiPlanner();
    fill();
    byId<HTMLInputElement>('ai-model').value = 'gemini-3.8-flash';
    await submit();
    await untilPane('route');
    byId('ai-route-go').click();
    await flush();
    byId('ai-cities-skip-all').click();
    for (let i = 0; i < 20 && byId('ai-build-tech').hasAttribute('hidden'); i++) await flush();
    const text = byId('ai-build-tech-text').textContent!;
    expect(text).toContain('Stage: stop 1 chunk 1 of 1 (attempt 1 of 3)');
    expect(text).toContain('Model: gemini-3.8-flash');
    expect(text).toContain('Model: gemini-3.6-flash');
    expect(text).toContain('Model: gemini-3.5-flash-lite');
    expect(byId('ai-build-copy').textContent).toBe('Copy details');
    expect(r.of('stop details')).toHaveLength(3); // the chosen model and two backups, no more
  });
});

describe('test the connection', () => {
  const okJson = (): Response => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK' }] }, finishReason: 'STOP' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  const okFetch = vi.fn(async (url: string) => (String(url).includes('streamGenerateContent') ? streamOf('OK') : okJson()));

  it('is a button next to "Load available models" inside the form actions', () => {
    openAiPlanner();
    const test = byId('ai-test-connection');
    expect(test.textContent).toBe('Test the connection');
    expect(test.getAttribute('type')).toBe('button');
    expect(test.parentElement).toBe(byId('ai-load-models').parentElement);
    expect(byId('ai-test-result').getAttribute('role')).toBe('status');
    expect(byId('ai-test-result').getAttribute('aria-live')).toBe('polite');
  });

  it('without a key it shows the field error and moves focus to the key field', () => {
    openAiPlanner();
    byId('ai-test-connection').click();
    expect(byId('ai-key-error').textContent).toContain('Paste your API key first');
    expect(document.activeElement).toBe(byId('ai-key'));
  });

  it('runs streaming then non-streaming, is busy meanwhile, then reports each and a verdict without the key', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const f = vi.fn(async (url: string) => {
      await gate;
      return okFetch(url);
    });
    __setPlannerDeps({ fetchImpl: f as unknown as typeof fetch });
    openAiPlanner();
    byId<HTMLInputElement>('ai-key').value = KEY;
    const btn = byId<HTMLButtonElement>('ai-test-connection');
    btn.click();
    await flush();
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute('aria-busy')).toBe('true');
    expect(byId('ai-test-result').textContent).toBe('Testing gemini-3.6-flash: streaming request...');
    release();
    await flush();
    await flush();
    expect(btn.disabled).toBe(false);
    expect(btn.hasAttribute('aria-busy')).toBe(false);
    const out = byId('ai-test-result').textContent!;
    expect(out).toContain('Tested model: gemini-3.6-flash');
    expect(out).toMatch(/Streaming: works\. Time to first byte: [\d.]+ s \(response headers [\d.]+ s, total [\d.]+ s\)\./);
    expect(out).toMatch(/Non-streaming: works/);
    expect(out).toContain('Result: Everything works.');
    expect(out).not.toContain(KEY);
    const calls = f.mock.calls.map((c) => String(c[0]));
    expect(calls[0]).toContain('streamGenerateContent');
    expect(calls[1]).not.toContain('streamGenerateContent');
  });

  it('uses the model chosen for the details', async () => {
    const f = vi.fn(async (url: string) => okFetch(url));
    __setPlannerDeps({ fetchImpl: f as unknown as typeof fetch });
    openAiPlanner();
    byId<HTMLInputElement>('ai-key').value = KEY;
    byId<HTMLInputElement>('ai-model').value = 'gemini-3.8-flash';
    byId('ai-test-connection').click();
    await flush();
    await flush();
    expect(String(f.mock.calls[0]![0])).toContain('gemini-3.8-flash:');
    expect(byId('ai-test-result').textContent).toContain('Tested model: gemini-3.8-flash');
  });

  it('a refused key is explained in words and the key is not echoed', async () => {
    const f = vi.fn(async () => new Response(`{"error":{"message":"API key not valid. ${KEY}"}}`, { status: 400 }));
    __setPlannerDeps({ fetchImpl: f as unknown as typeof fetch });
    openAiPlanner();
    byId<HTMLInputElement>('ai-key').value = KEY;
    byId('ai-test-connection').click();
    await flush();
    await flush();
    const out = byId('ai-test-result').textContent!;
    expect(out).toContain('Result: The provider did not accept the request');
    expect(out).not.toContain(KEY);
  });

  it('closing the dialog while the test runs aborts it', async () => {
    let aborted = false;
    const f = vi.fn((_u: string, init?: RequestInit) => new Promise<Response>((_r, rej) => init!.signal!.addEventListener('abort', () => { aborted = true; rej(new DOMException('x', 'AbortError')); })));
    __setPlannerDeps({ fetchImpl: f as unknown as typeof fetch });
    openAiPlanner();
    byId<HTMLInputElement>('ai-key').value = KEY;
    byId('ai-test-connection').click();
    await flush();
    closeAiPlanner();
    await flush();
    expect(aborted).toBe(true);
    expect(f).toHaveBeenCalledTimes(1);
  });
});
