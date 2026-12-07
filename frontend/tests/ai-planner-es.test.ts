// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { __setPlannerDeps, describeError, describeSaveError, openAiPlanner, resetAiPlanner } from '../src/pages/aiPlanner';
import { AI_PROVIDERS } from '../src/data/aiProviders';
import { AiProviderError } from '../src/modules/ai/providers';
import { validateDraft } from '../src/modules/ai/draft';
import { verdictFor, type ProbeResult } from '../src/modules/ai/connectionTest';
import { setLocale } from '../src/i18n/locale';
import { flush, router, streamOf, visiblePane } from './helpers/aiStaged';

// The "Plan with AI" dialog in Spanish: every screen of the flow speaks voseo, none shows a catalog key or an English
// leftover (tests/i18n-voseo.test.ts and the catalog tests cover the catalogs; this one covers the wiring).

const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const dialog = (): string => document.querySelector('[role="dialog"]')!.textContent ?? '';

/** Text a person would see must never be a catalog key (a missing translation shows the key). */
const KEY_LIKE = /\bai\.[a-z]+\.[A-Za-z.]+|\b(common|sharedWithMe)\.[A-Za-z.]+/;

const trip = {
  name: 'Kansai',
  description: 'Templos',
  countries: ['JP'],
  stops: [{ city_name: 'Kyoto', country: 'Japan', start_date: '2026-04-01', end_date: '2026-04-02', lat: 35.0116, lng: 135.7681 }],
};
const stop = {
  hotel: null,
  days: [{ date: '2026-04-01', label: 'Templos', activities: [{ name: 'Fushimi Inari', time: '08:00', lat: 34.9671, lng: 135.7727, notes: 'Ir temprano' }] }, { date: '2026-04-02', activities: [] }],
};

beforeEach(() => {
  document.body.innerHTML = '<div class="container"><button id="opener">Nuevo</button></div>';
  localStorage.clear();
  sessionStorage.clear();
  setLocale('es');
  __setPlannerDeps({ fetchImpl: router({ route: () => streamOf(trip), 'stop details': () => streamOf(stop) }).fetch, importTrip: vi.fn(async () => ({ id: 1 })), navigate: vi.fn() });
});

afterEach(() => {
  resetAiPlanner();
  __setPlannerDeps({});
});

describe('Plan with AI in Spanish', () => {
  it('the request form is Spanish', () => {
    openAiPlanner();
    expect(byId('ai-title').textContent).toBe('Planear con IA');
    const text = dialog();
    expect(text).toContain('Describí el viaje en una frase');
    expect(text).toContain('Sorprendeme');
    expect(text).toContain('5 días');
    expect(text).toContain('Equilibrado');
    expect(text).not.toMatch(KEY_LIKE);
    expect(text).not.toContain('Plan my trip');
    expect(byId<HTMLInputElement>('ai-model').placeholder).toBe(`${AI_PROVIDERS[0]!.fastModel} (rápido, por defecto)`);
    expect(byId('ai-key-note').textContent).toContain('Conseguí una clave en');
    expect(byId('ai-key-note').textContent).toContain('Google define los límites');
  });

  it('walks route, per-city cards, drafting and review without an English word or a key', async () => {
    openAiPlanner();
    byId<HTMLInputElement>('ai-key').value = 'AIzaFAKE-planner-key-1234567890';
    byId<HTMLTextAreaElement>('ai-prompt').value = 'Templos y comida';
    byId<HTMLInputElement>('ai-days').value = '2';
    byId<HTMLInputElement>('ai-start').value = '2026-04-01';
    byId<HTMLFormElement>('ai-setup-form').requestSubmit();

    const seen: Record<string, string> = {};
    for (let i = 0; i < 80; i++) {
      await flush();
      const pane = visiblePane();
      if (pane && !seen[pane]) seen[pane] = document.querySelector(`[data-pane="${pane}"]`)!.textContent ?? '';
      if (pane === 'questions') byId('ai-q-skip-all').click();
      else if (pane === 'route') byId('ai-route-go').click();
      else if (pane === 'cities') {
        if (!seen['cities-hotel'] && byId('ai-cities-title').textContent?.includes('hotel')) seen['cities-hotel'] = document.querySelector('[data-pane="cities"]')!.textContent ?? '';
        if (seen['cities-hotel']) byId('ai-cities-skip-all').click();
        else byId('ai-cities-skip').click();
      } else if (pane === 'preview' || pane === 'error') break;
    }
    expect(Object.keys(seen)).toEqual(expect.arrayContaining(['route', 'cities', 'preview']));
    expect(seen['route']).toContain('Revisá la ruta');
    expect(seen['route']).toContain('del 2026-04-01 al 2026-04-02');
    expect(seen['cities']).toContain('Parada 1 de 1: Kyoto');
    expect(seen['cities']).toContain('Cultura e historia');
    expect(seen['cities']).toContain('Sin preferencia');
    expect(seen['cities-hotel']).toContain('¿Tenés pensado un hotel en Kyoto?');
    expect(seen['cities-hotel']).toContain('Ya tengo uno');
    expect(seen['preview']).toContain('Tu viaje está listo');
    expect(seen['preview']).toContain('Sin verificar');
    expect(seen['preview']).toContain('Verlo en Google Maps');
    for (const [pane, text] of Object.entries(seen)) {
      expect(text, pane).not.toMatch(KEY_LIKE);
      expect(text, pane).not.toMatch(/\b(Skip|Next|Drafting|Route|Cancel|Hotel name|Unverified)\b/);
    }
  });

  it('names the tastes in Spanish but keeps the English words as the values the prompt carries', async () => {
    openAiPlanner();
    byId<HTMLInputElement>('ai-key').value = 'AIzaFAKE-planner-key-1234567890';
    byId<HTMLTextAreaElement>('ai-prompt').value = 'Templos';
    byId<HTMLInputElement>('ai-days').value = '2';
    byId<HTMLInputElement>('ai-start').value = '2026-04-01';
    byId<HTMLFormElement>('ai-setup-form').requestSubmit();
    for (let i = 0; i < 40 && visiblePane() !== 'route'; i++) {
      await flush();
      if (visiblePane() === 'questions') byId('ai-q-skip-all').click();
    }
    byId('ai-route-go').click();
    await flush();
    const first = document.querySelector<HTMLInputElement>('#ai-cities-card input.ai-chip-input')!;
    expect(first.value).toBe('Culture and history');
    expect(first.closest('label')!.textContent).toBe('Cultura e historia');
  });

  it('failures, checks and the connection test read in Spanish', () => {
    const provider = AI_PROVIDERS[0]!;
    const rate = describeError(new AiProviderError('rate_limit', 'x', 429, 7), provider);
    expect(rate.title).toBe(`${provider.label} está limitando tus pedidos`);
    expect(rate.hint).toContain('unos 7 segundos');
    expect(describeError(new Error('boom'), provider).title).toBe('Algo salió mal');
    expect(describeSaveError({ status: 413 })).toContain('demasiado grande');
    const bad = validateDraft({ destinations: [{ city_name: 'Kyoto', country: 'Japan', days: [] }], start_date: '2026-04-05', end_date: '2026-04-01' }, { start: '2026-04-01', end: '2026-04-02' });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors).toContain('El viaje termina antes de empezar.');
    const ok: ProbeResult = { ok: true, endpoint: 'stream', headersS: 1, firstByteS: 2, totalS: 3, status: 200, bytes: 10, errorKind: null, errorMessage: null, timedOut: false };
    expect(verdictFor(ok, ok)).toContain('Todo funciona. El modelo empieza a responder después de 2 s.');
  });
});
