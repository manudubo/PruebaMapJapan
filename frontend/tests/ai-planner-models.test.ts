// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { __setPlannerDeps, describeError, openAiPlanner, resetAiPlanner } from '../src/pages/aiPlanner';
import { providerById } from '../src/data/aiProviders';
import { AiProviderError } from '../src/modules/ai/providers';

// "Load available models" in the dialog and the retired-model message, with a fake provider.

const KEY = 'AIzaFAKE-planner-key-1234567890';
const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const visiblePane = (): string => document.querySelector('[data-pane]:not([hidden])')!.getAttribute('data-pane')!;
const flush = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
};

const LIST = {
  models: [
    { name: 'models/gemini-3.6-flash', displayName: 'Gemini 3.6 Flash', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent'] },
  ],
};
const retired = 'This model models/gemini-2.0-flash is no longer available. Please update your code to use models/gemini-3.8-flash.';

function route(handlers: { list?: () => Response; generate?: () => Response }): ReturnType<typeof vi.fn> {
  return vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'GET') return handlers.list!();
    return handlers.generate!();
  });
}

beforeEach(() => {
  document.body.innerHTML = '<div class="container"></div>';
  localStorage.clear();
});
afterEach(() => {
  resetAiPlanner();
  __setPlannerDeps({});
});

describe('Load available models', () => {
  it('needs the key first and says so', async () => {
    __setPlannerDeps({ fetchImpl: route({}) as unknown as typeof fetch });
    openAiPlanner();
    byId('ai-load-models').click();
    await flush();
    expect(byId('ai-key-error').hasAttribute('hidden')).toBe(false);
  });

  it('fills a labelled select with text models only and preselects the default', async () => {
    const f = route({ list: () => new Response(JSON.stringify(LIST), { status: 200 }) });
    __setPlannerDeps({ fetchImpl: f as unknown as typeof fetch });
    openAiPlanner();
    expect(byId('ai-model-list-error').closest('.form-group')!.hasAttribute('hidden')).toBe(true);
    byId<HTMLInputElement>('ai-key').value = KEY;
    byId('ai-load-models').click();
    await flush();

    const select = byId<HTMLSelectElement>('ai-model-list');
    expect([...select.options].map((o) => o.value)).toEqual(['gemini-3.6-flash', 'gemini-3.5-flash-lite']);
    expect(document.querySelector('label[for="ai-model-list"]')!.textContent).toBe('Available models');
    expect(select.closest('.form-group')!.hasAttribute('hidden')).toBe(false);
    // The fast model is listed, so it is preselected (questions, route and details use it).
    expect(select.value).toBe('gemini-3.5-flash-lite');
    expect(byId<HTMLInputElement>('ai-model').value).toBe('gemini-3.5-flash-lite');
    expect(byId('ai-model-status').textContent).toContain('2 models available');
  });

  it('picking from the select fills the text field, typing a listed id selects it', async () => {
    __setPlannerDeps({ fetchImpl: route({ list: () => new Response(JSON.stringify(LIST)) }) as unknown as typeof fetch });
    openAiPlanner();
    byId<HTMLInputElement>('ai-key').value = KEY;
    byId('ai-load-models').click();
    await flush();
    const select = byId<HTMLSelectElement>('ai-model-list');
    select.value = 'gemini-3.5-flash-lite';
    select.dispatchEvent(new Event('change'));
    expect(byId<HTMLInputElement>('ai-model').value).toBe('gemini-3.5-flash-lite');
    byId<HTMLInputElement>('ai-model').value = 'gemini-3.6-flash';
    byId('ai-model').dispatchEvent(new Event('input'));
    expect(select.value).toBe('gemini-3.6-flash');
  });

  it('shows the provider message when the list fails, and keeps the text field usable', async () => {
    const f = route({ list: () => new Response(JSON.stringify({ error: { message: 'API key not valid.' } }), { status: 400 }) });
    __setPlannerDeps({ fetchImpl: f as unknown as typeof fetch });
    openAiPlanner();
    byId<HTMLInputElement>('ai-key').value = KEY;
    byId('ai-load-models').click();
    await flush();
    expect(byId('ai-model-status').textContent).toContain('API key not valid.');
    expect((byId('ai-load-models') as HTMLButtonElement).disabled).toBe(false);
    expect(byId<HTMLInputElement>('ai-model').disabled).toBe(false);
  });

  it('changing the provider hides a list that belonged to the other one', async () => {
    __setPlannerDeps({ fetchImpl: route({ list: () => new Response(JSON.stringify(LIST)) }) as unknown as typeof fetch });
    openAiPlanner();
    byId<HTMLInputElement>('ai-key').value = KEY;
    byId('ai-load-models').click();
    await flush();
    const p = byId<HTMLSelectElement>('ai-provider');
    p.value = 'openai';
    p.dispatchEvent(new Event('change'));
    expect(byId<HTMLSelectElement>('ai-model-list').options.length).toBe(0);
    expect(byId('ai-model-list').closest('.form-group')!.hasAttribute('hidden')).toBe(true);
  });
});

describe('a retired model', () => {
  async function fail(): Promise<void> {
    const f = route({ generate: () => new Response(JSON.stringify({ error: { message: retired } }), { status: 404 }), list: () => new Response(JSON.stringify(LIST)) });
    __setPlannerDeps({ fetchImpl: f as unknown as typeof fetch });
    openAiPlanner();
    byId<HTMLInputElement>('ai-key').value = KEY;
    byId<HTMLInputElement>('ai-prompt').value = 'Temples';
    byId<HTMLInputElement>('ai-days').value = '2';
    byId<HTMLInputElement>('ai-start').value = '2099-04-01';
    byId<HTMLFormElement>('ai-setup-form').requestSubmit();
    await flush();
  }

  it('shows a specific title, the provider own message and a button to load models', async () => {
    await fail();
    expect(visiblePane()).toBe('error');
    expect(byId('ai-error-title').textContent).toBe('That model is not available');
    expect(byId('ai-error-detail').textContent).toContain('no longer available');
    expect(byId('ai-error-detail').textContent).toContain('gemini-3.8-flash');
    expect(byId('ai-error-load').hasAttribute('hidden')).toBe(false);
  });

  it('the button returns to the form and loads the list', async () => {
    await fail();
    byId('ai-error-load').click();
    await flush();
    expect(visiblePane()).toBe('setup');
    expect(byId<HTMLSelectElement>('ai-model-list').options.length).toBe(2);
    expect(byId<HTMLInputElement>('ai-model').value).toBe('gemini-3.5-flash-lite');
  });

  it('other failures do not offer the button', async () => {
    const f = route({ generate: () => new Response(JSON.stringify({ error: { message: 'busy' } }), { status: 503 }) });
    __setPlannerDeps({ fetchImpl: f as unknown as typeof fetch, retryDelaysMs: [] });
    openAiPlanner();
    byId<HTMLInputElement>('ai-key').value = KEY;
    byId<HTMLInputElement>('ai-prompt').value = 'Temples';
    byId<HTMLInputElement>('ai-days').value = '2';
    byId<HTMLInputElement>('ai-start').value = '2099-04-01';
    byId<HTMLFormElement>('ai-setup-form').requestSubmit();
    await flush();
    expect(byId('ai-error-load').hasAttribute('hidden')).toBe(true);
  });

  it('describeError names the provider and keeps its text', () => {
    const t = describeError(new AiProviderError('model_unavailable', retired, 404), providerById('gemini')!);
    expect(t.detail).toBe(retired);
    expect(t.hint).toContain('Load the models');
  });
});
