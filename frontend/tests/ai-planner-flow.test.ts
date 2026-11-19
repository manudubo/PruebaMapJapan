// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Mock } from 'vitest';
import { __setPlannerDeps, openAiPlanner, resetAiPlanner } from '../src/pages/aiPlanner';
import { withStageTransition } from '../src/modules/motion';
import type { TripDraft } from '../src/modules/ai/draft';
import { errorOf, flush, outlineOf, pieceFor, router, stop, stopCityOf, streamOf, untilPane, visiblePane } from './helpers/aiStaged';

// The redesigned dialog: start screen, cards, per-city mini questions with background drafting, express mode.

const KEY = 'YOUR_KEY_HERE_for_tests';
const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const q = <T extends HTMLElement>(sel: string): T => document.querySelector<T>(sel)!;
const qa = <T extends HTMLElement>(sel: string): T[] => [...document.querySelectorAll<T>(sel)];
const ROUTE = outlineOf([stop('Tokyo', '2026-04-01', '2026-04-04'), stop('Kyoto', '2026-04-04', '2026-04-08')], 'Japan');
const HOTELS = { options: [{ name: 'Hotel Alpha', why: 'By the station', area: 'Shinjuku' }, { name: 'Hotel Beta', why: 'Quiet street', area: 'Asakusa' }, { name: 'Hotel Gamma', why: 'Good value', area: 'Ueno' }] };

let importTrip: Mock<(draft: TripDraft) => Promise<{ id: number }>>;
const click = async (id: string): Promise<void> => {
  byId(id).click();
  await flush();
};
function fill(prompt = 'Food and temples'): void {
  byId<HTMLInputElement>('ai-key').value = KEY;
  byId<HTMLTextAreaElement>('ai-prompt').value = prompt;
  byId<HTMLInputElement>('ai-days').value = '8';
  byId<HTMLInputElement>('ai-start').value = '2026-04-01';
}
async function start(r: ReturnType<typeof router>, fillPrompt = true): Promise<void> {
  __setPlannerDeps({ fetchImpl: r.fetch, importTrip, navigate: vi.fn(), retryDelaysMs: [] });
  openAiPlanner();
  fill(fillPrompt ? undefined : '');
  byId<HTMLFormElement>('ai-setup-form').requestSubmit();
  await flush();
}
function gates() {
  const open: Array<{ call: ReturnType<typeof router>['calls'][number]; release: () => void }> = [];
  const handler = (call: (typeof open)[number]['call']): Promise<Response> =>
    new Promise<Response>((resolve) => open.push({ call, release: () => resolve(streamOf(pieceFor(call))) }));
  return { open, handler };
}

beforeEach(() => {
  document.body.innerHTML = '<div class="container"></div>';
  localStorage.clear();
  sessionStorage.clear();
  importTrip = vi.fn(async (_d: TripDraft) => ({ id: 9 }));
});
afterEach(() => {
  resetAiPlanner();
  __setPlannerDeps({});
});

describe('start screen', () => {
  it('has one prompt, compact day and pace chips synced to the real values, a primary button and Surprise me', () => {
    openAiPlanner();
    expect(byId('ai-generate').textContent).toBe('Plan my trip');
    expect(byId('ai-express').textContent).toBe('Surprise me');
    const days = qa<HTMLInputElement>('input[name="ai-days-chip"]');
    expect(days.map((i) => i.value)).toEqual(['3 days', '5 days', '7 days', '10 days', '14 days']);
    expect(days.find((i) => i.checked)?.value).toBe('5 days');
    q<HTMLInputElement>('input[name="ai-days-chip"][value="10 days"]').click();
    expect(byId<HTMLInputElement>('ai-days').value).toBe('10');
    byId<HTMLInputElement>('ai-days').value = '3';
    byId('ai-days').dispatchEvent(new Event('input'));
    expect(q<HTMLInputElement>('input[name="ai-days-chip"][value="3 days"]').checked).toBe(true);
    // Chips are radios in a labelled group: arrows and Tab work natively.
    expect(q('[role="radiogroup"]').getAttribute('aria-labelledby')).toBeTruthy();
    expect(qa('input[name="ai-pace"]').map((i) => (i as HTMLInputElement).value)).toEqual(['Relaxed', 'Balanced', 'Packed']);
  });

  it('the key is on the first screen (More options stays closed) and the pace reaches the request', async () => {
    openAiPlanner();
    // WP-17: the short form keeps the key out of the fold; with the switch off it is inside and open (ai-remember.test.ts).
    expect(byId('ai-more').hasAttribute('open')).toBe(false);
    expect(byId('ai-more').contains(byId('ai-key'))).toBe(false);
    const r = router({ route: () => streamOf(ROUTE) });
    __setPlannerDeps({ fetchImpl: r.fetch, importTrip, retryDelaysMs: [] });
    fill();
    q<HTMLInputElement>('input[name="ai-pace"][value="Packed"]').click();
    byId<HTMLButtonElement>('ai-express').click();
    await flush();
    expect(r.of('route')[0]!.user).toContain('Food and temples');
    expect(r.of('route')[0]!.system).toContain('5 to 8 activities');
  });
});

describe('express mode (Surprise me)', () => {
  it('Surprise me: no questions request, no city cards, both stops start together', async () => {
    const g = gates();
    const r = router({ route: () => streamOf(ROUTE), 'stop details': g.handler });
    __setPlannerDeps({ fetchImpl: r.fetch, importTrip, retryDelaysMs: [] });
    openAiPlanner();
    fill('');
    byId<HTMLInputElement>('ai-key').value = KEY;
    byId<HTMLButtonElement>('ai-express').click();
    await flush();
    await untilPane('route');
    await click('ai-route-go');
    expect(visiblePane()).toBe('building');
    expect(r.of('questions')).toHaveLength(0);
    expect(g.open.map((o) => stopCityOf(o.call)).sort()).toEqual(['Kyoto', 'Tokyo']);
    for (const o of g.open) o.release();
    await untilPane('preview');
    expect(visiblePane()).toBe('preview');
  });
});

describe('per-city mini questions with background drafting', () => {
  async function toCities(r: ReturnType<typeof router>): Promise<void> {
    await start(r);
    await untilPane('questions');
    await click('ai-q-skip-all');
    await untilPane('route');
    await click('ai-route-go');
    expect(visiblePane()).toBe('cities');
  }

  it('tastes first (7 chips plus No preference); answering them starts that stop only, then the hotel card; hotel never holds a draft', async () => {
    const g = gates();
    const r = router({ questions: () => streamOf({ questions: [{ id: 'who', text: 'Who?', type: 'single', options: ['Solo', 'Family'] }] }), route: () => streamOf(ROUTE), 'stop details': g.handler });
    await toCities(r);
    expect(document.activeElement).toBe(byId('ai-cities-title'));
    expect(byId('ai-cities-title').textContent).toBe('What do you want more of in Tokyo?');
    expect(byId('ai-cities-step').textContent).toBe('Stop 1 of 2: Tokyo');
    expect(qa('#ai-cities-card input[type="checkbox"]')).toHaveLength(8);
    expect(byId('ai-cities-status').getAttribute('aria-live')).toBe('polite');
    expect(g.open).toHaveLength(0);

    q<HTMLInputElement>('#ai-cities-card input[value="Nightlife"]').click();
    await click('ai-cities-next');
    expect(g.open.map((o) => stopCityOf(o.call))).toEqual(['Tokyo']);
    expect(g.open[0]!.call.user).toContain('<stop_tastes>\nNightlife\n</stop_tastes>');
    expect(byId('ai-cities-title').textContent).toBe('Do you have a hotel in mind for Tokyo?');
    expect(qa('#ai-cities-card input[name="ai-hotel-mode"]').map((i) => (i as HTMLInputElement).value)).toEqual(['I have one', 'Suggest 3', 'Later']);
    expect(document.activeElement).toBe(byId('ai-cities-title'));

    // "I have one": the name field appears, a name is required, and it lands on the stop's draft.
    q<HTMLInputElement>('#ai-cities-card input[value="I have one"]').click();
    expect(byId('ai-hotel-name-box').hasAttribute('hidden')).toBe(false);
    await click('ai-cities-next');
    expect(byId('ai-cities-error').hasAttribute('hidden')).toBe(false);
    expect(byId('ai-cities-error').textContent).toBe('Type the hotel name, or choose Later.');
    byId<HTMLInputElement>('ai-hotel-name').value = 'Park Hyatt <b>x</b>';
    byId('ai-hotel-name').dispatchEvent(new Event('input'));
    await click('ai-cities-next');
    expect(byId('ai-cities-title').textContent).toBe('What do you want more of in Kyoto?');
    // Kyoto has not started: its tastes are still to be answered.
    expect(g.open).toHaveLength(1);

    await click('ai-cities-skip'); // skip Kyoto tastes -> Kyoto starts
    expect(g.open.map((o) => stopCityOf(o.call))).toEqual(['Tokyo', 'Kyoto']);
    expect(g.open[1]!.call.user).not.toContain('stop_tastes');
    q<HTMLInputElement>('#ai-cities-card input[value="Later"]').click();
    expect(byId('ai-cities-next').textContent).toBe('Finish');
    await click('ai-cities-next');
    expect(visiblePane()).toBe('building'); // the last step waits for the drafts, in words
    expect(byId('ai-build-status').textContent).toContain('Drafting');
    for (const o of g.open) o.release();
    await untilPane('preview');
    const dests = importTripDraft();
    expect(dests).toEqual(['Park Hyatt <b>x</b>', null]);
    expect(document.querySelector('.ai-summary b')).toBeNull(); // shown as text, never as markup
    // No stop request asked for a hotel.
    expect(r.of('stop details').every((c) => !c.system.includes('"hotel"'))).toBe(true);
  });

  function importTripDraft(): Array<string | null> {
    const names = qa('.ai-summary-stops li').map((li) => li.querySelector('.ai-hotel-line')?.textContent?.replace('Hotel: ', '') ?? null);
    return names;
  }

  it('Suggest 3: a mini request, three selectable cards labelled as AI suggestions with a Google Maps search link; choosing one attaches it', async () => {
    const r = router({ route: () => streamOf(ROUTE), 'stop details': (c) => streamOf(pieceFor(c)), 'hotel suggestions': () => streamOf(HOTELS) });
    await toCities(r);
    await click('ai-cities-skip');
    q<HTMLInputElement>('#ai-cities-card input[value="Suggest 3"]').click();
    await click('ai-cities-next');
    await flush();
    const opts = qa('.ai-option');
    expect(opts).toHaveLength(3);
    for (const o of opts) {
      expect(o.textContent).toContain('AI suggestion - please verify');
      expect(o.querySelector('a')!.getAttribute('href')).toMatch(/^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=Hotel%20/);
      expect(o.querySelector('a')!.getAttribute('rel')).toContain('noopener');
    }
    expect(r.of('hotel suggestions')).toHaveLength(1); // one mini request, not one per card
    expect(byId<HTMLButtonElement>('ai-cities-next').disabled).toBe(true);
    q<HTMLInputElement>('#ai-hotel-opt-1').click();
    expect(byId<HTMLButtonElement>('ai-cities-next').disabled).toBe(false);
    await click('ai-cities-next');
    await click('ai-cities-skip-all');
    await untilPane('preview');
    expect(importTripDraft()).toEqual(['Hotel Beta', null]);
    expect(JSON.stringify(r.calls.map((c) => c.url + c.body))).not.toContain(KEY);
  });

  it('Suggest 3 failing says so in words and offers Try again and Back to choices; Later then leaves no hotel', async () => {
    let n = 0;
    const r = router({ route: () => streamOf(ROUTE), 'stop details': (c) => streamOf(pieceFor(c)), 'hotel suggestions': () => (++n === 1 ? errorOf(500, 'down') : streamOf(HOTELS)) });
    await toCities(r);
    await click('ai-cities-skip');
    q<HTMLInputElement>('#ai-cities-card input[value="Suggest 3"]').click();
    await click('ai-cities-next');
    await flush();
    expect(q('#ai-cities-card [role="alert"]').textContent).toBe('Could not get suggestions: the provider could not answer.');
    await click('ai-hotel-retry');
    await flush();
    expect(qa('.ai-option')).toHaveLength(3);
    await click('ai-hotel-back');
    expect(qa('#ai-cities-card input[name="ai-hotel-mode"]')).toHaveLength(3);
    q<HTMLInputElement>('#ai-cities-card input[value="Later"]').click();
    await click('ai-cities-next');
    await click('ai-cities-skip-all');
    await untilPane('preview');
    expect(importTripDraft()).toEqual([null, null]);
  });

  it('Skip all questions starts every stop at once', async () => {
    const g = gates();
    const r = router({ route: () => streamOf(ROUTE), 'stop details': g.handler });
    await toCities(r);
    await click('ai-cities-skip-all');
    expect(visiblePane()).toBe('building');
    expect(g.open).toHaveLength(2);
  });

  it('Cancel on a city card stops the drafts in flight and returns to the request', async () => {
    const g = gates();
    const r = router({ route: () => streamOf(ROUTE), 'stop details': g.handler });
    await toCities(r);
    await click('ai-cities-next');
    expect(g.open).toHaveLength(1);
    await click('ai-cities-cancel');
    expect(visiblePane()).toBe('setup');
  });
});

describe('drafting view', () => {
  it('shows a summary per finished stop, rows behind a disclosure, no elapsed seconds and Technical details only after a failure', async () => {
    let kyoto = 0;
    const r = router({
      route: () => streamOf(ROUTE),
      'stop details': (c) => (stopCityOf(c) === 'Kyoto' && ++kyoto === 1 ? errorOf(500, 'server fell over') : streamOf(pieceFor(c))),
    });
    await start(r);
    await untilPane('questions');
    await click('ai-q-skip-all');
    await untilPane('route');
    await click('ai-route-go');
    await click('ai-cities-skip-all');
    await flush();
    await flush();
    expect(visiblePane()).toBe('building');
    const tokyo = q('#ai-build-list li[data-stop="0"]');
    expect(tokyo.querySelector('.ai-stop-summary')!.textContent).toBe('4 days, 8 places');
    expect(tokyo.querySelector('details.ai-expand')!.hasAttribute('open')).toBe(false);
    expect(tokyo.querySelector('.ai-row .ai-time')!.textContent).toBe('09:00');
    expect(document.body.textContent).not.toMatch(/Elapsed/);
    expect(byId('ai-build-tech').hasAttribute('hidden')).toBe(false); // a stop failed
    await click('ai-build-use');
    expect(visiblePane()).toBe('preview');
  });

  it('no Technical details while nothing failed', async () => {
    const g = gates();
    const r = router({ route: () => streamOf(ROUTE), 'stop details': g.handler });
    await start(r);
    await untilPane('questions');
    await click('ai-q-skip-all');
    await untilPane('route');
    await click('ai-route-go');
    await click('ai-cities-skip-all');
    expect(byId('ai-build-tech').hasAttribute('hidden')).toBe(true);
  });
});

describe('route timeline and the review', () => {
  it('keeps the adjust note behind a collapsed "Adjust" and shows nights; the review has one primary button', async () => {
    const r = router({ route: () => streamOf(ROUTE), 'stop details': (c) => streamOf(pieceFor(c)) });
    await start(r);
    await untilPane('questions');
    await click('ai-q-skip-all');
    await untilPane('route');
    expect(byId('ai-route-adjust-box').hasAttribute('open')).toBe(false);
    expect(q('#ai-route-adjust-box summary').textContent).toBe('Adjust');
    expect(qa('#ai-route-list .ai-stop-dates').map((p) => p.textContent)).toEqual(['2026-04-01 to 2026-04-04 - 3 nights', '2026-04-04 to 2026-04-08 - 4 nights']);
    expect(byId('ai-route-go').textContent).toBe('Looks good');
    await click('ai-route-go');
    await click('ai-cities-skip-all');
    await untilPane('preview');
    expect(byId('ai-save').textContent).toBe('Save and open editor');
    expect(byId<HTMLInputElement>('ai-trip-name').value).toBe('Japan');
    byId<HTMLInputElement>('ai-trip-name').value = 'My trip';
    byId('ai-trip-name').dispatchEvent(new Event('input', { bubbles: true }));
    await click('ai-save');
    expect(importTrip.mock.calls[0]![0].name).toBe('My trip');
  });
});

describe('questions keyboard and focus', () => {
  it('Enter submits the card (Next), Back restores the answer and focus lands on the new heading', async () => {
    const r = router({ questions: () => streamOf({ questions: [{ id: 'who', text: 'Who is travelling?', type: 'single', options: ['Solo', 'Family'] }] }), route: () => streamOf(ROUTE) });
    await start(r);
    await untilPane('questions');
    byId<HTMLFormElement>('ai-questions-form').requestSubmit();
    await flush();
    expect(byId('ai-questions-title').textContent).toBe('Who is travelling?');
    expect(document.activeElement).toBe(byId('ai-questions-title'));
    q<HTMLInputElement>('#ai-questions-fields input[value="Family"]').click();
    byId<HTMLFormElement>('ai-questions-form').requestSubmit();
    await untilPane('route');
    expect(r.of('route')[0]!.user).toContain('Who is travelling?: Family');
  });
});

describe('motion is progressive enhancement', () => {
  it('withStageTransition runs the update at once when the browser has no View Transitions', () => {
    const fn = vi.fn();
    withStageTransition(fn);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('uses document.startViewTransition when present and not reduced, and skips it under reduced motion', () => {
    const doc = document as unknown as { startViewTransition?: unknown };
    const update = vi.fn();
    const start = vi.fn((cb: () => void) => {
      cb();
      return { finished: Promise.resolve(), ready: Promise.resolve(), updateCallbackDone: Promise.resolve() };
    });
    doc.startViewTransition = start;
    const mm = vi.fn((query: string) => ({ matches: query.includes('reduce') && reduced }) as MediaQueryList);
    let reduced = false;
    vi.stubGlobal('matchMedia', mm);
    window.matchMedia = mm as unknown as typeof window.matchMedia;
    withStageTransition(update);
    expect(start).toHaveBeenCalledTimes(1);
    reduced = true;
    withStageTransition(update);
    expect(start).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(2);
    delete doc.startViewTransition;
    vi.unstubAllGlobals();
  });
});
