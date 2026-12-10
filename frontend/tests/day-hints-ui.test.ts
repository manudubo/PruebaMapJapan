// V4-07: the day hints, "Sort by proximity" (preview, Apply, one-step Undo) and the why line of the suggestion cards,
// mounted in the real city view of the editor.
import { accessOf } from '@/modules/collaboration';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EditorStore, type EditorApi } from '@/pages/trip-edit/store';
import { SaveQueue } from '@/pages/trip-edit/saveQueue';
import { PlaceSearch } from '@/pages/trip-edit/placeSearch';
import { mountCityView } from '@/pages/trip-edit/views/cityView';
import { slideRows } from '@/pages/trip-edit/ui/slideRows';
import type { ViewCtx } from '@/pages/trip-edit/views/types';
import type { ApiTrip } from '@/types';

vi.mock('@/modules/suggestions', async (orig) => {
  const real = await orig<typeof import('@/modules/suggestions')>();
  return {
    ...real,
    fetchSuggestionCandidates: vi.fn(async () => [
      { name: 'Near Place', description: 'd', lat: 35, lng: 135 + 0.3 / 91.1, imageUrl: null },
      { name: 'Other Place', description: 'd', lat: 35.2, lng: 135.4, imageUrl: null },
    ]),
  };
});

const trip = (): ApiTrip => ({
  id: '1', user_id: '1', name: 'T', description: null, start_date: '2026-02-22', end_date: '2026-02-24',
  cover_image_url: null, is_public: false, public_slug: null,
  destinations: [{ id: '5', trip_id: '1', city_name: 'Kyoto', country: 'Japan', start_date: '2026-02-22', end_date: '2026-02-24', lat: 35, lng: 135, zoom_level: 12, order_index: 0, days: [] }],
});

// Along a line east, km from the start at 35 N (one degree of longitude is about 91 km).
const km = (n: number): number => 135 + n / 91.1;
const SCATTERED: Array<[string, number, string?]> = [['A', 0], ['B', 2.5], ['C', 0.25], ['D', 2.75], ['E', 0.5]];

const views: Array<{ destroy(): void }> = [];

async function setup(places: Array<[string, number, string?]> = SCATTERED) {
  let n = 100;
  const api = new Proxy({}, { get: () => vi.fn(async () => ({ id: n++ })) }) as unknown as EditorApi;
  const store = new EditorStore(trip(), api, new SaveQueue({ retryDelaysMs: [] }), { debounceMs: 10 });
  const ctx: ViewCtx = {
    store, go: vi.fn(),
    createSearch: () => new PlaceSearch({ search: async () => [], mode: 'direct' }),
    pickOnMap: vi.fn(), isPicking: () => false, focusOnMap: vi.fn(), isNew: false,
    createTrip: vi.fn(async () => {}),
    tripPageUrl: (id) => `https://x/trip.html?tripId=${id}`,
    publicPageUrl: (s) => `https://x/trip.html?slug=${s}`,
    copyText: vi.fn(async () => true),
    highlight: vi.fn(),
    access: accessOf(null),
    confirmDeleteTrip: vi.fn(),
  };
  const dest = store.trip.destinations[0]!;
  const view = mountCityView(ctx, dest._key, null);
  views.push(view);
  document.body.append(view.el);
  for (const [name, east, time] of places) {
    const act = store.addActivity(dest._key, '2026-02-22', { name, lat: 35, lng: km(east) });
    if (act && time) store.patchActivity(act._key, { time });
  }
  view.update({ kind: 'structure' });
  store.subscribe((e) => slideRows(() => rows(), () => view.update(e)));
  await vi.waitFor(() => expect(document.querySelector('#day-hints')).not.toBeNull());
  return { store, view };
}

const rows = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('#activity-list > li')];
const names = (): string[] => rows().map((r) => (r.querySelector('[data-role="name"]') as HTMLInputElement).value);
const $ = <T extends HTMLElement>(sel: string): T | null => document.querySelector<T>(sel);
const summary = (): string => $('#day-hints-summary')?.textContent ?? '';

beforeEach(() => { document.body.innerHTML = ''; });
afterEach(() => {
  for (const v of views.splice(0)) v.destroy();
  vi.restoreAllMocks();
});

describe('day hints in the day options', () => {
  it('count themselves on the options toggle and offer Sort by proximity for a scattered day', async () => {
    await setup();
    expect(summary()).toBe('1 hint');
    expect($('#hint-sort')?.textContent).toBe('Sort by proximity');
    expect($('#hint-sort')?.closest('#day-options')).not.toBeNull();
  });
  it('is quiet for a tidy day (no hint, no sort, empty summary)', async () => {
    await setup([['A', 0], ['B', 1], ['C', 2]]);
    expect(summary()).toBe('');
    expect($('#hint-sort')).toBeNull();
    expect($('#day-hints')?.childElementCount).toBe(0);
  });
  it('flags a transfer over 45 minutes with its reason, and Dismiss removes it and keeps the focus in the region', async () => {
    await setup([['A', 0], ['B', 0.5], ['C', 120]]);
    const hint = $('.te-hint')!;
    expect(hint.querySelector('.te-hint-text')?.textContent).toMatch(/^About \d+ min between B and C\.$/);
    expect(hint.querySelector('.te-hint-why')?.textContent).toMatch(/^Why: .* by transit, more than 45 min\. An estimate, not live times/);
    const dismiss = hint.querySelector<HTMLButtonElement>('.te-hint-dismiss')!;
    expect(dismiss.getAttribute('aria-label')).toContain('Dismiss hint: About');
    dismiss.click();
    expect($('.te-hint')).toBeNull();
    expect(summary()).toBe('');
    expect(document.activeElement).toBe($('#day-hints'));
  });
  it('flags more than 7 places and says the limit', async () => {
    await setup(Array.from({ length: 8 }, (_, i) => [`P${i}`, i * 0.1] as [string, number]));
    expect($('.te-hint-text')?.textContent).toBe('This day has 8 places, more than the 7 that usually fit.');
  });
  it('is a polite live region with a name', async () => {
    await setup();
    const region = $('#day-hints')!;
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.getAttribute('aria-label')).toBe('Hints for this day');
  });
  it('never blocks: the places stay editable with a hint on screen', async () => {
    await setup([['A', 0], ['B', 0.5], ['C', 120]]);
    expect(rows().every((r) => !(r.querySelector('[data-role="name"]') as HTMLInputElement).disabled)).toBe(true);
  });
});

describe('Sort by proximity: preview, apply, undo', () => {
  it('shows the before and after lists with the distances, and changes nothing until Apply', async () => {
    await setup();
    $('#hint-sort')!.click();
    const lists = [...document.querySelectorAll('#hint-preview .te-hint-list')].map((ol) => [...ol.children].map((li) => li.textContent));
    expect(lists[0]).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(lists[1]).toEqual(['A', 'C', 'E', 'B', 'D']);
    expect($('#hint-preview .te-hint-why')?.textContent).toMatch(/^About 9\.\d km now, 2\.\d km after: 6\.\d km less/);
    expect(names()).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect($('#hint-sort')?.getAttribute('aria-expanded')).toBe('true');
  });
  it('Cancel closes the preview and returns the focus to the button', async () => {
    await setup();
    $('#hint-sort')!.click();
    $<HTMLButtonElement>('.te-hint-cancel')!.click();
    expect($('#hint-preview')).toBeNull();
    expect(names()).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(document.activeElement?.id).toBe('hint-sort');
  });
  it('Apply reorders with the store, announces it and offers Undo; Undo puts the day back in one step', async () => {
    const { store } = await setup();
    const undoInfo: Array<{ label: string; verb?: string } | null> = [];
    store.onUndo((u) => undoInfo.push(u));
    $('#hint-sort')!.click();
    $<HTMLButtonElement>('.te-hint-apply')!.click();
    expect(names()).toEqual(['A', 'C', 'E', 'B', 'D']);
    expect(undoInfo.at(-1)).toEqual({ label: 'Sort by proximity', verb: 'sorted' });
    await vi.waitFor(() => expect(document.getElementById('te-announcer')?.textContent).toBe('Sorted 5 places by proximity. Undo is available.'));
    expect($('#hint-sort')).toBeNull(); // the day is sorted: nothing left to propose
    expect(store.undoDelete()).toBe(true);
    expect(names()).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect($('#hint-sort')).not.toBeNull();
  });
  it('keeps a place with a time where it is', async () => {
    await setup([['A', 0], ['B', 2.5], ['C', 0.25], ['T', 1.5, '12:00'], ['D', 2.75], ['E', 0.5]]);
    $('#hint-sort')!.click();
    $<HTMLButtonElement>('.te-hint-apply')!.click();
    expect(names()[3]).toBe('T');
    expect([...document.querySelectorAll('#hint-preview li')].length).toBe(0); // preview closed after apply
  });
});

describe('suggestion cards say why', () => {
  it('names the nearby planned place, or the free slot', async () => {
    await setup([['A', 0], ['B', 10]]);
    await vi.waitFor(() => expect(document.querySelectorAll('.te-suggestion-card').length).toBe(2));
    const why = [...document.querySelectorAll('.te-suggestion-why')].map((p) => p.textContent);
    expect(why[0]).toMatch(/^Near A, about \d+ m away$/);
    expect(why[1]).toBe('Fits a free slot: this day has only 2 places');
  });
});
