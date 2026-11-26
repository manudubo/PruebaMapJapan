import { describe, it, expect, vi, beforeEach } from 'vitest';
import { accessOf } from '@/modules/collaboration';
import { EditorStore, type EditorApi, type StoreEvent } from '@/pages/trip-edit/store';
import { SaveQueue } from '@/pages/trip-edit/saveQueue';
import { PlaceSearch } from '@/pages/trip-edit/placeSearch';
import { mountCityView } from '@/pages/trip-edit/views/cityView';
import type { ViewCtx } from '@/pages/trip-edit/views/types';
import { batch, computed, effect, signal } from '@/pages/trip-edit/signals';
import { byKey, reconcile } from '@/pages/trip-edit/ui/reconcile';
import { h } from '@/pages/trip-edit/ui/h';
import { slideRows } from '@/pages/trip-edit/ui/slideRows';
import type { ApiTrip } from '@/types';

/**
 * WP-08: the cost of typing in one place does not depend on how many places the day has. Counted, not timed:
 * the DOM changes one keystroke makes are the same with 5 rows and with 80 (the timed version, with 200 rows and
 * CPU throttling, is tests/e2e/perf-editor.spec.ts in the `perf` project).
 */

describe('signals', () => {
  it('runs an effect now and again when a signal it read changes, and only then', () => {
    const a = signal(1);
    const b = signal(10);
    const seen: number[] = [];
    effect(() => { seen.push(a.value); });
    b.value = 11; // never read
    a.value = 2;
    a.value = 2; // same value: no run
    expect(seen).toEqual([1, 2]);
  });

  it('stops an effect when asked, and follows the signals of its latest run', () => {
    const useA = signal(true);
    const a = signal('a');
    const b = signal('b');
    const seen: string[] = [];
    const stop = effect(() => { seen.push(useA.value ? a.value : b.value); });
    b.value = 'b2'; // not read yet
    useA.value = false;
    b.value = 'b3';
    a.value = 'a2'; // no longer read
    expect(seen).toEqual(['a', 'b2', 'b3']);
    stop();
    b.value = 'b4';
    expect(seen).toEqual(['a', 'b2', 'b3']);
  });

  it('batch runs each affected effect once, after the last write', () => {
    const a = signal(0);
    const b = signal(0);
    const seen: number[] = [];
    effect(() => { seen.push(a.value + b.value); });
    batch(() => { a.value = 1; b.value = 2; });
    expect(seen).toEqual([0, 3]);
  });

  it('computed derives a value and updates with its inputs; an effect that writes what it reads is not re-entered', () => {
    const n = signal(2);
    const double = computed(() => n.value * 2);
    expect(double.value).toBe(4);
    n.value = 5;
    expect(double.value).toBe(10);
    const loop = signal(0);
    let runs = 0;
    effect(() => { runs += 1; loop.value = loop.value + 1; });
    expect(runs).toBe(1);
    expect(loop.peek()).toBe(1);
  });
});

describe('keyed reconcile and h', () => {
  it('h({ key }) is the identity reconcile keeps', () => {
    expect(h('li', { key: 'k1' }).dataset['key']).toBe('k1');
  });

  it('keeps the node of a key, reports removed rows, and finds a row by key without walking the list', () => {
    const ul = document.createElement('ul');
    const removed: string[] = [];
    const make = (k: string) => h('li', { key: k, text: k });
    const first = reconcile(ul, ['a', 'b', 'c'], (k) => k, make);
    const b = first.get('b')!;
    const second = reconcile(ul, ['c', 'b', 'd'], (k) => k, make, undefined, false, (_el, key) => removed.push(key));
    expect([...ul.children].map((c) => (c as HTMLElement).dataset['key'])).toEqual(['c', 'b', 'd']);
    expect(second.get('b')).toBe(b);
    expect(removed).toEqual(['a']);
    expect(byKey(ul, 'd')).toBe(second.get('d'));
    expect(byKey(ul, 'a')).toBeNull();
    // A node taken out without reconcile is not served from the index.
    b.remove();
    expect(byKey(ul, 'b')).toBeNull();
  });
});

const trip = (): ApiTrip => ({
  id: '1', user_id: '1', name: 'T', description: null, start_date: '2026-02-22', end_date: '2026-02-24',
  cover_image_url: null, is_public: false, public_slug: null,
  destinations: [{ id: '5', trip_id: '1', city_name: 'Kyoto', country: 'Japan', start_date: '2026-02-22', end_date: '2026-02-24', lat: 35, lng: 135, zoom_level: 12, order_index: 0, days: [] }],
});

function setup(rows: number) {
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
  document.body.append(view.el);
  for (let i = 0; i < rows; i++) store.addActivity(dest._key, '2026-02-22', { name: `Place ${i + 1}`, lat: 35 + i / 1000, lng: 135 });
  view.update({ kind: 'structure' });
  const events: StoreEvent[] = [];
  store.subscribe((e) => { events.push(e); view.update(e); });
  return { store, view, events };
}

const rowEls = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('#activity-list > li')];
const nameInput = (i: number): HTMLInputElement => rowEls()[i]!.querySelector<HTMLInputElement>('[data-role="name"]')!;

/** DOM records made by typing `text` one character at a time in the name of row `i` (the records of all rows, in order). */
function typingMutations(i: number, text: string): number[] {
  const input = nameInput(i);
  input.focus();
  const mo = new MutationObserver(() => {});
  mo.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
  mo.takeRecords();
  const per: number[] = [];
  for (const ch of text) {
    input.value += ch;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    per.push(mo.takeRecords().length);
  }
  mo.disconnect();
  return per;
}

beforeEach(() => { document.body.innerHTML = ''; });

describe('typing in one place (WP-08 step 1)', () => {
  it('emits one keyed event, and the save indicator already sees the edit waiting', () => {
    const { store, events } = setup(3);
    const key = store.trip.destinations[0]!.days[0]!.activities[1]!._key;
    events.length = 0;
    let unsyncedAtEmit: boolean | null = null;
    store.subscribe(() => { unsyncedAtEmit ??= store.hasUnsynced(); });
    store.patchActivity(key, { name: 'Renamed' });
    expect(events).toEqual([{ kind: 'field', key, fields: ['name'] }]);
    expect(unsyncedAtEmit).toBe(true);
  });

  it('a pin or option change is still a general event (the day renumbers)', () => {
    const { store, events } = setup(3);
    const key = store.trip.destinations[0]!.days[0]!.activities[1]!._key;
    events.length = 0;
    store.patchActivity(key, { is_optional: true }, true);
    expect(events).toEqual([{ kind: 'field' }]);
  });

  it('repaints the row typed in (value, labels, tags) and leaves the other rows alone', () => {
    const { store } = setup(4);
    const acts = store.trip.destinations[0]!.days[0]!.activities;
    const others = rowEls().filter((_, i) => i !== 2);
    const before = others.map((r) => r.innerHTML);
    store.patchActivity(acts[2]!._key, { name: 'Fushimi Inari', notes: 'bring water' });
    const row = rowEls()[2]!;
    expect(row.querySelector<HTMLInputElement>('[data-role="name"]')!.title).toBe('Fushimi Inari');
    expect(row.querySelector('[data-role="delete"]')!.getAttribute('aria-label')).toContain('Fushimi Inari');
    expect(row.querySelector('[data-role="tags"]')!.textContent).toContain('Note');
    expect(others.map((r) => r.innerHTML)).toEqual(before);
  });

  it('a view that replaces another (built first, the old one destroyed after) still repaints its rows', () => {
    const { store, view } = setup(3);
    const dest = store.trip.destinations[0]!;
    const ctx = { store } as unknown as ViewCtx;
    Object.assign(ctx, { go: vi.fn(), createSearch: () => new PlaceSearch({ search: async () => [], mode: 'direct' }), pickOnMap: vi.fn(), isPicking: () => false, focusOnMap: vi.fn(), highlight: vi.fn(), access: accessOf(null) });
    const next = mountCityView(ctx, dest._key, null); // what `place()` does: the new view exists before the old one is destroyed
    view.destroy();
    document.body.replaceChildren(next.el);
    store.subscribe((e) => next.update(e));
    store.patchActivity(dest.days[0]!.activities[1]!._key, { name: 'Renamed' });
    expect(rowEls()[1]!.querySelector('[data-role="delete"]')!.getAttribute('aria-label')).toContain('Renamed');
  });

  it('keeps focus, the caret and every character while typing', () => {
    setup(6);
    const input = nameInput(3);
    input.focus();
    const typed = input.value;
    input.setSelectionRange(typed.length, typed.length);
    typingMutations(3, 'xyz');
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe(`${typed}xyz`);
    expect(input.selectionStart).toBe(input.value.length);
  });

  it('makes the same DOM changes per keystroke with 5 rows and with 80', () => {
    const small = setup(5);
    const few = typingMutations(2, 'abcd');
    document.body.innerHTML = '';
    const big = setup(80);
    const many = typingMutations(40, 'abcd');
    expect(small.store.trip.destinations[0]!.days[0]!.activities).toHaveLength(5);
    expect(big.store.trip.destinations[0]!.days[0]!.activities).toHaveLength(80);
    expect(many).toEqual(few);
    expect(Math.max(...many)).toBeLessThan(40); // a handful of records, not one per row
  });

  it('a reorder repaints the two rows that changed, not the day (a row whose text is unchanged is skipped)', () => {
    const { store } = setup(30);
    const acts = store.trip.destinations[0]!.days[0]!.activities;
    const mo = new MutationObserver(() => {});
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
    mo.takeRecords();
    store.moveActivity(acts[10]!._key, 11);
    const records = mo.takeRecords();
    mo.disconnect();
    const touched = new Set(records.map((r) => (r.target as Element).closest?.('li.te-act') ?? (r.target.parentElement?.closest('li.te-act') ?? null)).filter(Boolean));
    expect(touched.size).toBeLessThanOrEqual(3);
  });
});

describe('delete and undo repaint what changed (WP-08 follow-up)', () => {
  it('a delete repaints the rows after the deleted place, not the ones before it', () => {
    const { store } = setup(30);
    const acts = store.trip.destinations[0]!.days[0]!.activities;
    const before = rowEls();
    const mo = new MutationObserver(() => {});
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
    mo.takeRecords();
    store.removeActivity(acts[20]!._key);
    const records = mo.takeRecords();
    mo.disconnect();
    const touched = new Set(records.map((r) => (r.target instanceof Element ? r.target : r.target.parentElement)?.closest('li.te-act')).filter((el): el is Element => !!el));
    // The rows after the deleted one are renumbered (9), the new last one loses Move down; nothing else is redrawn.
    expect(touched.size).toBeLessThanOrEqual(10);
    for (const el of before.slice(0, 20)) expect(touched.has(el)).toBe(false);
    expect(rowEls()).toHaveLength(29);
    expect(rowEls()[28]!.querySelector<HTMLButtonElement>('[data-role="down"]')!.disabled).toBe(true);
    expect(rowEls()[27]!.querySelector<HTMLButtonElement>('[data-role="down"]')!.disabled).toBe(false);
  });

  it('adding a place at the end turns Move down back on for the row that was last', () => {
    const { store } = setup(5);
    const dest = store.trip.destinations[0]!;
    expect(rowEls()[4]!.querySelector<HTMLButtonElement>('[data-role="down"]')!.disabled).toBe(true);
    store.addActivity(dest._key, '2026-02-22', { name: 'Place 6', lat: 35.1, lng: 135 });
    expect(rowEls()[4]!.querySelector<HTMLButtonElement>('[data-role="down"]')!.disabled).toBe(false);
    expect(rowEls()[5]!.querySelector<HTMLButtonElement>('[data-role="down"]')!.disabled).toBe(true);
  });
});

describe('slideRows (reorder, delete and undo)', () => {

  const tops = new Map<HTMLElement, number>();
  const row = (name: string, top: number): HTMLElement => {
    const el = h('li', { text: name });
    tops.set(el, top);
    el.getBoundingClientRect = () => ({ top: tops.get(el) ?? 0 } as DOMRect);
    return el;
  };

  it('applies the change at once and slides the rows that moved, from where they were', () => {
    const a = row('a', 0), b = row('b', 50), c = row('c', 100);
    document.body.append(a, b, c);
    const slid: Array<[string, number]> = [];
    for (const el of [a, b, c]) el.animate = ((frames: Keyframe[]) => { slid.push([el.textContent!, Number(/-?\d+/.exec(String(frames[0]!['transform']))![0])]); return {} as Animation; }) as typeof el.animate;
    let applied = false;
    slideRows(() => [a, b, c], () => { applied = true; tops.set(a, 50); tops.set(b, 0); });
    expect(applied).toBe(true);
    expect(slid.sort()).toEqual([['a', -50], ['b', 50]]); // c did not move
  });

  it('reads every new place before it starts a slide (no layout between two slides)', () => {
    const a = row('a', 0), b = row('b', 50), c = row('c', 100);
    document.body.append(a, b, c);
    const log: string[] = [];
    for (const el of [a, b, c]) {
      const read = el.getBoundingClientRect;
      el.getBoundingClientRect = () => { log.push(`read ${el.textContent}`); return read.call(el); };
      el.animate = (() => { log.push(`animate ${el.textContent}`); return {} as Animation; }) as typeof el.animate;
    }
    slideRows(() => [a, b, c], () => { tops.set(a, 100); tops.set(b, 0); tops.set(c, 50); });
    const firstSlide = log.findIndex((l) => l.startsWith('animate'));
    expect(firstSlide).toBeGreaterThan(-1);
    expect(log.slice(firstSlide).every((l) => l.startsWith('animate'))).toBe(true);
    expect(log.filter((l) => l.startsWith('animate'))).toHaveLength(3);
  });

  it('only applies the change with reduced motion, without animate, or on a very long day', () => {
    const rows = Array.from({ length: 70 }, (_, i) => row(`r${i}`, i * 50));
    const animate = vi.fn();
    for (const el of rows) el.animate = animate as unknown as typeof el.animate;
    const update = vi.fn(() => { tops.set(rows[0]!, 999); });
    slideRows(() => rows, update);
    expect(update).toHaveBeenCalledTimes(1);
    const few = rows.slice(0, 3);
    const mm = vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
    slideRows(() => few, update);
    mm.mockRestore();
    expect(animate).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledTimes(2);
    const bare = [h('li')];
    slideRows(() => bare, update); // jsdom has no Element.animate
    expect(update).toHaveBeenCalledTimes(3);
  });
});

describe('what the person just did is on the event', () => {
  it('marks reorder, delete and undo, and nothing else', () => {
    const { store, events } = setup(3);
    const acts = store.trip.destinations[0]!.days[0]!.activities;
    events.length = 0;
    store.moveActivity(acts[0]!._key, 1);
    store.removeActivity(acts[2]!._key);
    store.undoDelete();
    store.addActivity(store.trip.destinations[0]!._key, '2026-02-22', { name: 'New' });
    expect(events.filter((e) => e.kind === 'structure').map((e) => (e as { cause?: string }).cause)).toEqual(['reorder', 'remove', 'restore', undefined]);
  });
});
