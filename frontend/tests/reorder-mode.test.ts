import { accessOf } from '@/modules/collaboration';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EditorStore, type EditorApi } from '@/pages/trip-edit/store';
import { SaveQueue } from '@/pages/trip-edit/saveQueue';
import { PlaceSearch } from '@/pages/trip-edit/placeSearch';
import { mountCityView } from '@/pages/trip-edit/views/cityView';
import { plan } from '@/pages/trip-edit/views/reorderMode';
import { slideRows, dropMove } from '@/pages/trip-edit/ui/slideRows';
import type { ViewCtx } from '@/pages/trip-edit/views/types';
import type { ApiTrip } from '@/types';

/**
 * WP-14: the labelled handle, the Reorder mode (toggle, one-line rows, Undo move, Done), the keyboard pick-up with its spoken
 * positions, the View Transition runner, and that the switch off leaves the row and the panel as they were.
 * The drag itself (pointer events, edge scrolling) is in sortable-enhance.test.ts and tests/e2e/mobile-reorder.spec.ts.
 */

const trip = (): ApiTrip => ({
  id: '1', user_id: '1', name: 'T', description: null, start_date: '2026-02-22', end_date: '2026-02-24',
  cover_image_url: null, is_public: false, public_slug: null,
  destinations: [{ id: '5', trip_id: '1', city_name: 'Kyoto', country: 'Japan', start_date: '2026-02-22', end_date: '2026-02-24', lat: 35, lng: 135, zoom_level: 12, order_index: 0, days: [] }],
});

const views: Array<{ destroy(): void }> = [];

function setup(places = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon']) {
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
  for (const name of places) store.addActivity(dest._key, '2026-02-22', { name, lat: 35, lng: 135 });
  view.update({ kind: 'structure' });
  store.subscribe((e) => slideRows(() => rows(), () => view.update(e))); // what app.ts does for a change the person made
  return { store, view };
}

const rows = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('#activity-list > li')];
const names = (): string[] => rows().map((r) => (r.querySelector('[data-role="name"]') as HTMLInputElement).value);
const role = (row: HTMLElement, r: string): HTMLElement => row.querySelector<HTMLElement>(`[data-role="${r}"]`)!;
const toggle = (): HTMLButtonElement | null => document.querySelector<HTMLButtonElement>('#reorder-toggle');
const announced = (): string => document.getElementById('te-announcer')?.textContent ?? '';

async function enter(): Promise<void> {
  toggle()!.click();
  await vi.waitFor(() => expect(document.querySelector('#reorder-bar')).not.toBeNull());
}
const done = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>('#reorder-done')!;
const undo = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>('#reorder-undo')!;

beforeEach(() => { document.body.innerHTML = ''; vi.useRealTimers(); });
afterEach(() => {
  for (const v of views.splice(0)) v.destroy(); // a mode that is on lets go of the page-wide transition hook
  vi.restoreAllMocks(); vi.unstubAllEnvs(); document.documentElement.classList.remove('te-vt');
});

describe('the labelled handle', () => {
  it('is a bordered bar with the word Reorder, and its name says how to use it', () => {
    setup();
    const grip = role(rows()[1]!, 'grip');
    expect(grip.classList.contains('te-grip--bar')).toBe(true);
    expect(grip.querySelector('.te-grip-text')?.textContent).toBe('Reorder');
    const label = grip.getAttribute('aria-label')!;
    expect(label).toContain('Beta');
    expect(label).toContain('Space'); // WCAG 2.5.3: the name starts with the visible word
    expect(label.startsWith('Reorder')).toBe(true);
  });
});

describe('the toggle', () => {
  it('is on the day title line, and shows only when there is something to reorder', () => {
    setup(['Solo']);
    expect(toggle()!.hidden).toBe(true);
    document.body.innerHTML = '';
    setup();
    expect(toggle()!.hidden).toBe(false);
    expect(toggle()!.closest('.te-day-head')?.querySelector('#day-title')).not.toBeNull();
    expect(toggle()!.getAttribute('aria-pressed')).toBe('false');
    expect(toggle()!.textContent).toContain('Reorder mode');
  });
});

describe('the mode', () => {
  it('turns on: one-line rows, read-only names, the bar with Done and a disabled Undo, spoken', async () => {
    setup();
    await enter();
    const list = document.getElementById('activity-list')!;
    expect(list.classList.contains('is-reordering')).toBe(true);
    for (const r of rows()) {
      const name = role(r, 'name') as HTMLInputElement;
      expect(name.readOnly).toBe(true);
      expect(name.tabIndex).toBe(-1);
    }
    expect(toggle()!.hidden).toBe(true);
    const bar = document.getElementById('reorder-bar')!;
    expect(bar.getAttribute('role')).toBe('group');
    expect(bar.getAttribute('aria-label')).toBe('Reorder mode');
    expect(bar.previousElementSibling).toBe(list); // right under the list, where the pinned bar sits
    expect(done().textContent).toBe('Done');
    expect(undo().disabled).toBe(true);
    await vi.waitFor(() => expect(announced()).toContain('Reorder mode is on'));
    expect(document.activeElement).toBe(role(rows()[0]!, 'grip')); // arrows and Space work at once
  });

  it('keeps moving places with the same up and down buttons (WCAG 2.5.7), now one tap each', async () => {
    const { store } = setup();
    await enter();
    // five positions with five taps: the first place goes to the end
    for (let i = 0; i < 4; i++) role(rows()[i]!, 'down').click();
    expect(names()).toEqual(['Beta', 'Gamma', 'Delta', 'Epsilon', 'Alpha']);
    expect(store.trip.destinations[0]!.days[0]!.activities.map((a) => a.name)).toEqual(names());
  });

  it('Undo move takes the last move back, one at a time, and hands the focus to Done when it runs out', async () => {
    setup();
    await enter();
    role(rows()[0]!, 'down').click(); // Beta Alpha Gamma ...
    role(rows()[2]!, 'up').click(); // Beta Gamma Alpha ...
    expect(names()).toEqual(['Beta', 'Gamma', 'Alpha', 'Delta', 'Epsilon']);
    expect(undo().disabled).toBe(false);
    undo().click();
    expect(names()).toEqual(['Beta', 'Alpha', 'Gamma', 'Delta', 'Epsilon']);
    await vi.waitFor(() => expect(announced()).toBe('Move undone. Gamma is at position 3 of 5.'));
    undo().focus();
    undo().click();
    expect(names()).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon']);
    expect(undo().disabled).toBe(true);
    expect(document.activeElement).toBe(done());
  });

  it('Undo is not fooled by its own moves: undoing does not put the undo on the stack again', async () => {
    setup();
    await enter();
    role(rows()[0]!, 'down').click();
    undo().click();
    expect(undo().disabled).toBe(true);
  });

  it('Done gives the rows back: names editable, toggle back and focused, bar gone, spoken', async () => {
    setup();
    await enter();
    done().click();
    const list = document.getElementById('activity-list')!;
    expect(list.classList.contains('is-reordering')).toBe(false);
    expect(document.getElementById('reorder-bar')).toBeNull();
    for (const r of rows()) {
      const name = role(r, 'name') as HTMLInputElement;
      expect(name.readOnly).toBe(false);
      expect(name.hasAttribute('tabindex')).toBe(false);
      expect(r.style.getPropertyValue('view-transition-name')).toBe('');
    }
    expect(toggle()!.hidden).toBe(false);
    expect(document.activeElement).toBe(toggle());
    await vi.waitFor(() => expect(announced()).toContain('Reorder mode is off'));
  });

  it('a second tap on the toggle while the mode is loading or on does not open it twice', async () => {
    setup();
    toggle()!.click();
    toggle()!.click();
    await vi.waitFor(() => expect(document.querySelector('#reorder-bar')).not.toBeNull());
    expect(document.querySelectorAll('#reorder-bar')).toHaveLength(1);
  });

  it('leaving the city view while the mode is on cleans up after it', async () => {
    const { view } = setup();
    await enter();
    view.destroy();
    expect(document.getElementById('reorder-bar')).toBeNull();
  });

  it('Undo is cleared when another day is shown: what it recorded described a different list', async () => {
    const { store, view } = setup();
    await enter();
    role(rows()[0]!, 'down').click();
    expect(undo().disabled).toBe(false);
    const dest = store.trip.destinations[0]!;
    store.addActivity(dest._key, '2026-02-22', { name: 'Zeta', lat: 35, lng: 135 }); // the list gained a place
    view.update({ kind: 'structure' });
    expect(undo().disabled).toBe(true);
  });
});

describe('plan (how Undo gets back)', () => {
  it('is one move when one place moved, in either direction', () => {
    expect(plan(['b', 'c', 'd', 'e', 'a'], ['a', 'b', 'c', 'd', 'e'])).toEqual([{ key: 'a', to: 0 }]);
    expect(plan(['a', 'b', 'c', 'd', 'e'], ['b', 'c', 'd', 'e', 'a'])).toEqual([{ key: 'b', to: 0 }].slice(0, 0).concat([{ key: 'a', to: 4 }]));
  });
  it('reaches the order with several moves when several places moved, and never loops', () => {
    const cur = ['c', 'd', 'a', 'b'];
    const target = ['a', 'b', 'c', 'd'];
    const work = [...cur];
    for (const s of plan(cur, target)) { work.splice(work.indexOf(s.key), 1); work.splice(s.to, 0, s.key); }
    expect(work).toEqual(target);
  });
  it('does nothing when the lists are the same or are not the same places', () => {
    expect(plan(['a', 'b'], ['a', 'b'])).toEqual([]);
    expect(plan(['a', 'b'], ['a', 'c'])).toEqual([]);
  });
});

describe('the keyboard pick-up through the city view', () => {
  const key = (el: Element, k: string): void => { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); };

  it('Space picks up, an arrow moves, Space drops, each said with its position', async () => {
    setup();
    const grip = role(rows()[1]!, 'grip');
    key(grip, ' ');
    await vi.waitFor(() => expect(announced()).toBe('Picked up Beta, position 2 of 5. Arrow keys move it, Space drops it, Escape cancels.'));
    key(grip, 'ArrowDown');
    expect(names()).toEqual(['Alpha', 'Gamma', 'Beta', 'Delta', 'Epsilon']);
    await vi.waitFor(() => expect(announced()).toBe('Beta moved to position 3 of 5'));
    key(role(rows()[2]!, 'grip'), ' ');
    await vi.waitFor(() => expect(announced()).toBe('Dropped Beta at position 3 of 5.'));
  });

  it('Escape puts the place back where it was picked up', async () => {
    setup();
    key(role(rows()[1]!, 'grip'), ' ');
    key(role(rows()[1]!, 'grip'), 'ArrowDown');
    key(role(rows()[2]!, 'grip'), 'ArrowDown');
    expect(names()).toEqual(['Alpha', 'Gamma', 'Delta', 'Beta', 'Epsilon']);
    key(role(rows()[3]!, 'grip'), 'Escape');
    expect(names()).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon']);
    await vi.waitFor(() => expect(announced()).toBe('Beta is back at position 2 of 5.'));
  });

  it('the Spanish words are in the same register as the rest of the editor', () => {
    const es = readFileSync(resolve(__dirname, '../src/i18n/catalog/es/editor.ts'), 'utf8');
    expect(es).toContain("'editor.reorder.picked': 'Levantaste {name}");
    expect(es).toContain('apretá la barra espaciadora');
  });
});

describe('the View Transition runner', () => {
  function stubVt() {
    const calls: Array<() => void> = [];
    const finish: Array<() => void> = [];
    (document as unknown as { startViewTransition: unknown }).startViewTransition = vi.fn((cb: () => void) => {
      calls.push(cb);
      queueMicrotask(cb); // the browser runs it a frame later; a microtask is later than the click
      return {
        finished: new Promise<void>((res) => { finish.push(res); }),
        ready: Promise.resolve(), updateCallbackDone: Promise.resolve(),
      };
    });
    return { calls, finish };
  }
  afterEach(() => { delete (document as unknown as { startViewTransition?: unknown }).startViewTransition; });

  it('animates a dropped drag through startViewTransition while the mode is on, names every row, and keeps the focus', async () => {
    const vt = stubVt();
    setup();
    await enter();
    for (const r of rows()) expect(r.style.getPropertyValue('view-transition-name')).toMatch(/^te-r-/);
    const down = role(rows()[0]!, 'down');
    down.focus();
    dropMove(() => down.click()); // what the sortable does when a drag is released
    expect(vt.calls).toHaveLength(1);
    expect(document.documentElement.classList.contains('te-vt')).toBe(true);
    await vi.waitFor(() => expect(names()).toEqual(['Beta', 'Alpha', 'Gamma', 'Delta', 'Epsilon']));
    expect(document.activeElement).toBe(down);
    vt.finish.forEach((f) => f());
    await vi.waitFor(() => expect(document.documentElement.classList.contains('te-vt')).toBe(false));
  });

  it('a tap on Move down never starts one: a transition would swallow the next tap', async () => {
    const vt = stubVt();
    setup();
    await enter();
    role(rows()[0]!, 'down').click();
    role(rows()[1]!, 'down').click();
    expect(vt.calls).toHaveLength(0);
    expect(names()).toEqual(['Beta', 'Gamma', 'Alpha', 'Delta', 'Epsilon']); // both landed, at once
  });

  it('never starts one with reduced motion, and never outside the mode', async () => {
    const vt = stubVt();
    setup();
    dropMove(() => role(rows()[0]!, 'down').click()); // outside the mode: the slide, no transition
    expect(vt.calls).toHaveLength(0);
    await enter();
    vi.spyOn(window, 'matchMedia').mockImplementation(((q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia);
    dropMove(() => role(rows()[0]!, 'down').click());
    expect(vt.calls).toHaveLength(0);
    expect(names()).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon']); // Alpha went down outside the mode, Beta (now first) went down in it
  });

  it('a browser without the API moves the rows at once', async () => {
    setup();
    await enter();
    role(rows()[0]!, 'down').click();
    expect(names()).toEqual(['Beta', 'Alpha', 'Gamma', 'Delta', 'Epsilon']);
  });
});

describe('with the switch off (VITE_FEATURE_REORDER_MODE=false)', () => {
  it('the panel, the handle and the keys are as they were before the package', () => {
    vi.stubEnv('VITE_FEATURE_REORDER_MODE', 'false');
    setup();
    expect(toggle()).toBeNull();
    expect(document.querySelector('.te-day-head #reorder-toggle')).toBeNull();
    const grip = role(rows()[1]!, 'grip');
    expect(grip.className).toBe('te-grip');
    expect(grip.querySelector('.te-grip-text')).toBeNull();
    expect(grip.getAttribute('aria-label')).toBe('Reorder Beta. Use the arrow keys, or drag.');
    grip.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    expect(announced()).not.toContain('Picked up');
    grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    expect(names()).toEqual(['Alpha', 'Gamma', 'Beta', 'Delta', 'Epsilon']); // the arrows still move it
  });
});
