import { accessOf } from '@/modules/collaboration';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EditorStore, type EditorApi } from '@/pages/trip-edit/store';
import { SaveQueue } from '@/pages/trip-edit/saveQueue';
import { PlaceSearch } from '@/pages/trip-edit/placeSearch';
import { mountRouteView } from '@/pages/trip-edit/views/routeView';
import { isTempId, normalizeTrip } from '@/pages/trip-edit/model';
import type { ViewCtx } from '@/pages/trip-edit/views/types';
import { arrivalBeforeDeparture } from '@/modules/transits';
import type { ApiTransit, ApiTrip } from '@/types';
import { takeBudgetPrefill } from '@/modules/budgetPrefill';

const REF = 'PNR-PRIVATE-42';

const dest = (id: string, name: string, start: string, end: string, order: number) => ({
  id, trip_id: '1', city_name: name, country: 'Japan', start_date: start, end_date: end,
  lat: 35, lng: 135, zoom_level: 12, order_index: order, days: [],
});

const apiLeg = (over: Partial<ApiTransit> = {}): ApiTransit => ({
  id: '70', trip_id: '1', from_destination_id: '5', to_destination_id: '6', mode: 'train',
  carrier: 'JR Central', number: 'Hikari 503', from_place: 'Tokyo Station', to_place: 'Kyoto Station',
  depart_at: '2026-02-24 09:30:00', arrive_at: '2026-02-24 11:45:00', reference_code: REF, notes: null, order_index: 0,
  ...over,
});

const trip = (over: Partial<ApiTrip> = {}): ApiTrip => ({
  id: '1', user_id: '1', name: 'T', description: null, start_date: '2026-02-22', end_date: '2026-03-01',
  cover_image_url: null, is_public: false, public_slug: null,
  destinations: [dest('5', 'Tokyo', '2026-02-22', '2026-02-24', 0), dest('6', 'Kyoto', '2026-02-24', '2026-02-27', 1), dest('7', 'Osaka', '2026-02-27', '2026-03-01', 2)],
  transits: [apiLeg()],
  ...over,
});

let nextId = 200;
function setup(t: ApiTrip = trip()) {
  const calls: Array<{ fn: string; args: unknown[] }> = [];
  const rec = <T>(fn: string, result: (args: unknown[]) => T) => vi.fn(async (...args: unknown[]) => { calls.push({ fn, args }); return result(args); });
  const api = {
    updateTrip: rec('updateTrip', () => ({})),
    createDestination: rec('createDestination', () => ({ id: nextId++ })),
    updateDestination: rec('updateDestination', () => ({})),
    deleteDestination: rec('deleteDestination', () => undefined),
    createDay: rec('createDay', () => ({ id: nextId++ })),
    updateDay: rec('updateDay', () => ({})),
    deleteDay: rec('deleteDay', () => undefined),
    upsertHotel: rec('upsertHotel', () => ({ id: nextId++ })),
    deleteHotel: rec('deleteHotel', () => undefined),
    createActivity: rec('createActivity', () => ({ id: nextId++ })),
    updateActivity: rec('updateActivity', () => ({})),
    deleteActivity: rec('deleteActivity', () => undefined),
    reorderActivities: rec('reorderActivities', () => []),
    createTransit: rec('createTransit', () => ({ id: nextId++ })),
    updateTransit: rec('updateTransit', () => ({})),
    deleteTransit: rec('deleteTransit', () => undefined),
  };
  const queue = new SaveQueue({ retryDelaysMs: [] });
  const store = new EditorStore(t, api as unknown as EditorApi, queue, { debounceMs: 100, undoMs: 1000 });
  return { store, api, calls, queue, editor: store.transitEditor };
}

beforeEach(() => { vi.useFakeTimers(); nextId = 200; document.body.innerHTML = ''; });
afterEach(() => { vi.useRealTimers(); });

describe('normalizeTrip with transits', () => {
  it('holds the stops by key, times to the minute and empty text as empty strings', () => {
    const t = normalizeTrip(trip({ transits: [apiLeg({ carrier: null, notes: null, from_place: null })] }));
    const [leg] = t.transits;
    expect(leg).toMatchObject({
      id: '70', from_key: t.destinations[0]!._key, to_key: t.destinations[1]!._key, mode: 'train',
      carrier: '', from_place: '', depart_at: '2026-02-24T09:30', arrive_at: '2026-02-24T11:45', reference_code: REF,
    });
    expect(leg!._key).toBeTruthy();
  });

  it('drops a leg whose stop is not in the trip, tolerates an older backend and a public payload', () => {
    expect(normalizeTrip(trip({ transits: [apiLeg({ to_destination_id: '99' })] })).transits).toEqual([]);
    expect(normalizeTrip(trip({ transits: undefined })).transits).toEqual([]);
    const { reference_code: _omit, ...pub } = apiLeg();
    expect(normalizeTrip(trip({ transits: [pub as ApiTransit] })).transits[0]!.reference_code).toBe('');
  });

  it('an unknown mode reads as other and a bad time as empty', () => {
    const [leg] = normalizeTrip(trip({ transits: [apiLeg({ mode: 'teleport' as ApiTransit['mode'], depart_at: 'soon' })] })).transits;
    expect(leg).toMatchObject({ mode: 'other', depart_at: '' });
  });
});

describe('TransitEditor.add', () => {
  it('shows the leg at once with a temp id, then creates it with the stops server ids', async () => {
    const { store, editor, calls, queue } = setup(trip({ transits: [] }));
    const [tokyo, kyoto] = store.trip.destinations;
    const leg = editor.add(tokyo!._key, kyoto!._key)!;
    expect(isTempId(leg.id)).toBe(true);
    expect(editor.from(tokyo!._key)).toEqual([leg]);
    expect(editor.isDraft(leg._key)).toBe(true);
    expect(editor.finish(leg._key)).toBe('discarded'); // empty: nothing is sent
    const real = editor.add(tokyo!._key, kyoto!._key)!;
    editor.patch(real._key, { number: 'IC 540' });
    expect(editor.finish(real._key)).toBe('saved');
    await queue.idle();
    const leg2 = real;
    expect(leg2.id).toBe('200');
    expect(calls).toEqual([{ fn: 'createTransit', args: ['1', expect.objectContaining({ from_destination_id: 5, to_destination_id: 6, mode: 'train', number: 'IC 540', depart_at: null, reference_code: null })] }]);
  });

  it('is queued after the creation of a stop it joins, with that stop\'s real id', async () => {
    const { store, editor, calls, queue } = setup(trip({ transits: [] }));
    const tokyo = store.trip.destinations[0]!;
    const nara = store.addDestination({ name: 'Nara', country: 'Japan', lat: 34.7, lng: 135.8 }, { start_date: '2026-03-01', end_date: '2026-03-02' });
    const leg = editor.add(tokyo._key, nara._key)!;
    editor.patch(leg._key, { number: 'IC 540' });
    editor.flush();
    await queue.idle();
    expect(calls.map((c) => c.fn)).toEqual(['createDestination', 'createTransit']);
    expect(calls[1]!.args[1]).toMatchObject({ from_destination_id: 5, to_destination_id: Number(nara.id) });
  });

  it('refuses a leg from a stop to itself or to an unknown stop', () => {
    const { store, editor } = setup(trip({ transits: [] }));
    const k = store.trip.destinations[0]!._key;
    expect(editor.add(k, k)).toBeNull();
    expect(editor.add(k, 'nope')).toBeNull();
  });

  it('rolls the row back when the server refuses the create for good', async () => {
    const { store, editor, api, queue } = setup(trip({ transits: [] }));
    api.createTransit.mockRejectedValueOnce(Object.assign(new Error('x'), { status: 422 }));
    const [a, b] = store.trip.destinations;
    const leg = editor.add(a!._key, b!._key)!;
    editor.patch(leg._key, { number: 'IC 540' });
    editor.flush();
    await queue.idle();
    expect(editor.from(a!._key)).toEqual([]);
  });
});

describe('TransitEditor drafts (V4-04)', () => {
  it('adding sends nothing; an empty draft left behind is dropped without a request', async () => {
    const { store, editor, calls, queue } = setup(trip({ transits: [] }));
    const [a, b] = store.trip.destinations;
    editor.add(a!._key, b!._key);
    vi.advanceTimersByTime(5000);
    editor.flush(); // step change or page hide
    await queue.idle();
    expect(calls).toEqual([]);
    expect(editor.from(a!._key)).toEqual([]);
    expect(editor.hasPending()).toBe(false);
  });

  it('cancel removes the draft with no request and no undo toast', async () => {
    const { store, editor, calls, queue } = setup(trip({ transits: [] }));
    const undo = vi.fn();
    store.onUndo(undo);
    const [a, b] = store.trip.destinations;
    const leg = editor.add(a!._key, b!._key)!;
    editor.cancel(leg._key);
    await queue.idle();
    expect(editor.from(a!._key)).toEqual([]);
    expect(undo).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it('the first typed content creates it once the typing pauses, never before', async () => {
    const { store, editor, calls, queue } = setup(trip({ transits: [] }));
    const [a, b] = store.trip.destinations;
    const leg = editor.add(a!._key, b!._key)!;
    editor.patch(leg._key, { carrier: 'CP' });
    expect(calls).toEqual([]);
    vi.advanceTimersByTime(700);
    await queue.idle();
    expect(calls.map((c) => c.fn)).toEqual(['createTransit']);
    expect(editor.isDraft(leg._key)).toBe(false);
  });

  it('a mode change alone is not content, but Done on it keeps the leg', async () => {
    const { store, editor, calls, queue } = setup(trip({ transits: [] }));
    const [a, b] = store.trip.destinations;
    const leg = editor.add(a!._key, b!._key)!;
    editor.patch(leg._key, { mode: 'flight' });
    vi.advanceTimersByTime(700);
    await queue.idle();
    expect(calls).toEqual([]);
    expect(editor.finish(leg._key)).toBe('saved');
    await queue.idle();
    expect(calls[0]).toMatchObject({ fn: 'createTransit' });
    expect(calls[0]!.args[1]).toMatchObject({ mode: 'flight' });
  });

  it('removing a draft with the trash path sends nothing and offers no undo', async () => {
    const { store, editor, calls, queue } = setup(trip({ transits: [] }));
    const undo = vi.fn();
    store.onUndo(undo);
    const [a, b] = store.trip.destinations;
    const leg = editor.add(a!._key, b!._key)!;
    editor.remove(leg._key);
    vi.advanceTimersByTime(2000);
    await queue.idle();
    expect(calls).toEqual([]);
    expect(undo).not.toHaveBeenCalled();
  });
});

describe('TransitEditor.patch', () => {
  it('coalesces quick edits into one PATCH with only the changed fields, empty meaning null', async () => {
    const { store, editor, calls, queue } = setup();
    const leg = editor.from(store.trip.destinations[0]!._key)[0]!;
    editor.patch(leg._key, { number: 'Nozomi 1' });
    editor.patch(leg._key, { reference_code: '' });
    editor.patch(leg._key, { number: 'Nozomi 9' });
    expect(editor.hasPending()).toBe(true);
    expect(store.hasUnsynced()).toBe(true);
    vi.advanceTimersByTime(700);
    await queue.idle();
    expect(calls).toEqual([{ fn: 'updateTransit', args: ['1', '70', { number: 'Nozomi 9', reference_code: null }] }]);
    expect(editor.hasPending()).toBe(false);
  });

  it('flush sends buffered edits at once (step change, page hide)', async () => {
    const { store, editor, calls, queue } = setup();
    const leg = editor.from(store.trip.destinations[0]!._key)[0]!;
    editor.patch(leg._key, { mode: 'flight' });
    store.flush();
    await queue.idle();
    expect(calls).toEqual([{ fn: 'updateTransit', args: ['1', '70', { mode: 'flight' }] }]);
  });

  it('reports a blocking problem and does not send it; fixing it sends', async () => {
    const { store, editor, calls, queue } = setup();
    const leg = editor.from(store.trip.destinations[0]!._key)[0]!;
    const bad = editor.patch(leg._key, { arrive_at: '2026-02-24T08:00' })!;
    expect(bad.errors.arrive_at).toBe(arrivalBeforeDeparture());
    vi.advanceTimersByTime(700);
    await queue.idle();
    expect(calls).toEqual([]);
    expect(editor.patch(leg._key, { arrive_at: '2026-02-24T12:00' })!.errors).toEqual({});
    vi.advanceTimersByTime(700);
    await queue.idle();
    expect(calls).toEqual([{ fn: 'updateTransit', args: ['1', '70', { arrive_at: '2026-02-24T12:00' }] }]);
  });

  it('never warns about the trip dates: the days come from the stops', async () => {
    const { store, editor } = setup();
    const leg = editor.from(store.trip.destinations[0]!._key)[0]!;
    const r = editor.patch(leg._key, { depart_at: '2026-02-20T09:00', arrive_at: '2026-02-20T10:00' })!;
    expect(r).toEqual({ errors: {} });
  });
});

describe('TransitEditor times derived from the stops', () => {
  const first = (store: EditorStore, editor: ReturnType<typeof setup>['editor']) => editor.from(store.trip.destinations[0]!._key)[0]!;

  it('a typed time keeps the day of the stop: depart on its last day, arrive on the next stop\'s first day', async () => {
    const { store, editor, calls, queue } = setup();
    const leg = first(store, editor);
    editor.setTimes(leg._key, { depart: '10:30', arrive: '12:00' });
    expect(leg).toMatchObject({ depart_at: '2026-02-24T10:30', arrive_at: '2026-02-24T12:00' });
    vi.advanceTimersByTime(700);
    await queue.idle();
    expect(calls).toEqual([{ fn: 'updateTransit', args: ['1', '70', { depart_at: '2026-02-24T10:30', arrive_at: '2026-02-24T12:00' }] }]);
  });

  it('clearing a time keeps the day, stored at 00:00 (no time)', () => {
    const { store, editor } = setup();
    const leg = first(store, editor);
    editor.setTimes(leg._key, { depart: '' });
    expect(leg.depart_at).toBe('2026-02-24T00:00');
  });

  it('blocks an arrival before the departure and the overnight flag fixes it', async () => {
    const { store, editor, calls, queue } = setup();
    const leg = first(store, editor);
    expect(editor.setTimes(leg._key, { depart: '22:00', arrive: '06:10' })!.errors.arrive_at).toBe(arrivalBeforeDeparture());
    vi.advanceTimersByTime(700);
    await queue.idle();
    expect(calls).toEqual([]);
    expect(editor.setTimes(leg._key, { nextDay: true })!.errors).toEqual({});
    expect(leg).toMatchObject({ depart_at: '2026-02-24T22:00', arrive_at: '2026-02-25T06:10' });
    vi.advanceTimersByTime(700);
    await queue.idle();
    expect(calls).toHaveLength(1);
    expect((calls[0]!.args[2] as Record<string, string>).arrive_at).toBe('2026-02-25T06:10');
  });

  it('follows a stop whose dates moved, keeping time and overnight flag, and saves only what changed', async () => {
    const { store, editor, calls, queue } = setup();
    const leg = first(store, editor);
    editor.setTimes(leg._key, { depart: '22:00', arrive: '06:10', nextDay: true });
    vi.advanceTimersByTime(700);
    await queue.idle();
    calls.length = 0;

    const [tokyo, kyoto] = store.trip.destinations;
    store.patchDestination(tokyo!._key, { end_date: '2026-02-25' });
    store.patchDestination(kyoto!._key, { start_date: '2026-02-25' });
    editor.syncDates();
    expect(leg).toMatchObject({ depart_at: '2026-02-25T22:00', arrive_at: '2026-02-26T06:10' });
    expect(editor.isOvernight(leg)).toBe(true);
    vi.advanceTimersByTime(700);
    await queue.idle();
    const patches = calls.filter((c) => c.fn === 'updateTransit');
    expect(patches).toEqual([{ fn: 'updateTransit', args: ['1', '70', { depart_at: '2026-02-25T22:00', arrive_at: '2026-02-26T06:10' }] }]);

    // nothing moved: nothing is sent
    calls.length = 0;
    editor.syncDates();
    vi.advanceTimersByTime(700);
    await queue.idle();
    expect(calls.filter((c) => c.fn === 'updateTransit')).toEqual([]);
  });

  it('leaves a leg alone while its stop has no date, and a leg with no day stays without one', () => {
    const { store, editor } = setup(trip({ transits: [apiLeg({ depart_at: null, arrive_at: null })] }));
    const leg = first(store, editor);
    editor.syncDates();
    expect(leg).toMatchObject({ depart_at: '', arrive_at: '' });
    store.patchDestination(store.trip.destinations[0]!._key, { start_date: null, end_date: null });
    expect(editor.setTimes(leg._key, { depart: '10:00' })!.errors).toEqual({});
    expect(leg.depart_at).toBe('');
  });
});

describe('TransitEditor.patch (late edits)', () => {
  it('edits typed before the create answered are sent right after it', async () => {
    const { store, editor, calls, queue, api } = setup(trip({ transits: [] }));
    const [a, b] = store.trip.destinations;
    let release!: () => void;
    api.createTransit.mockImplementationOnce(() => new Promise((res) => { release = () => res({ id: 200 }); }));
    const leg = editor.add(a!._key, b!._key)!;
    editor.patch(leg._key, { number: 'First' });
    vi.advanceTimersByTime(700); // the draft has content: its create is queued (and held open)
    editor.patch(leg._key, { number: 'Late edit' }); // typed while the create is in flight
    vi.advanceTimersByTime(700);
    release();
    await queue.idle();
    expect(api.createTransit).toHaveBeenCalledTimes(1);
    expect(calls.map((c) => c.fn)).toEqual(['updateTransit']);
    expect(calls[0]!.args).toEqual(['1', '200', { number: 'Late edit' }]);
  });
});

describe('TransitEditor.remove', () => {
  it('hides the leg, offers undo and only deletes when the window closes', async () => {
    const { store, editor, calls, queue } = setup();
    const a = store.trip.destinations[0]!;
    const undo = vi.fn();
    store.onUndo(undo);
    editor.remove(editor.from(a._key)[0]!._key);
    expect(editor.from(a._key)).toEqual([]);
    expect(undo).toHaveBeenCalledWith({ label: 'Train JR Central Hikari 503: Tokyo to Kyoto' });
    vi.advanceTimersByTime(1100);
    await queue.idle();
    expect(calls).toEqual([{ fn: 'deleteTransit', args: ['1', '70'] }]);
  });

  it('undo brings it back in place and sends nothing', async () => {
    const { store, editor, calls, queue } = setup();
    const a = store.trip.destinations[0]!;
    editor.remove(editor.from(a._key)[0]!._key);
    expect(store.undoDelete()).toBe(true);
    vi.advanceTimersByTime(2000);
    await queue.idle();
    expect(editor.from(a._key)).toHaveLength(1);
    expect(calls).toEqual([]);
  });

  it('a leg removed while its create is in flight is deleted once the server has made it (no orphan)', async () => {
    const { store, editor, api, queue } = setup(trip({ transits: [] }));
    const [a, b] = store.trip.destinations;
    let release!: () => void;
    api.createTransit.mockImplementationOnce(() => new Promise((res) => { release = () => res({ id: 300 }); }));
    const leg = editor.add(a!._key, b!._key)!;
    editor.patch(leg._key, { number: 'IC 540' });
    editor.flush();
    editor.remove(leg._key);
    vi.advanceTimersByTime(1100);
    release();
    await queue.idle();
    expect(api.deleteTransit).toHaveBeenCalledWith('1', '300');
  });

  it('a leg whose create was refused is gone locally and nothing is deleted', async () => {
    const { store, editor, api, queue } = setup(trip({ transits: [] }));
    const [a, b] = store.trip.destinations;
    api.createTransit.mockRejectedValueOnce(Object.assign(new Error('x'), { status: 422 }));
    const leg = editor.add(a!._key, b!._key)!;
    editor.patch(leg._key, { number: 'IC 540' });
    editor.flush();
    editor.remove(leg._key);
    vi.advanceTimersByTime(1100);
    await queue.idle();
    expect(api.deleteTransit).not.toHaveBeenCalled();
  });

  it('legs of a removed stop disappear from the view and nothing is sent for them', async () => {
    const { store, editor, calls, queue } = setup();
    const [tokyo, kyoto] = store.trip.destinations;
    editor.patch(editor.from(tokyo!._key)[0]!._key, { number: 'X' });
    store.removeDestination(kyoto!._key);
    expect(editor.from(tokyo!._key)).toEqual([]);
    vi.advanceTimersByTime(2000);
    await queue.idle();
    expect(calls.map((c) => c.fn)).toEqual(['deleteDestination']);
  });
});

describe('PII', () => {
  it('never puts the booking reference into a queue label or an announcement', async () => {
    const { store, editor, queue } = setup(trip({ transits: [] }));
    const [a, b] = store.trip.destinations;
    const labels: string[] = [];
    const enqueue = queue.enqueue.bind(queue);
    queue.enqueue = (op) => { labels.push(op.label); enqueue(op); };
    const leg = editor.add(a!._key, b!._key)!;
    editor.patch(leg._key, { reference_code: REF });
    vi.advanceTimersByTime(700);
    editor.remove(leg._key);
    vi.advanceTimersByTime(2000);
    await queue.idle();
    expect(labels.length).toBeGreaterThan(0);
    expect(labels.join(' ')).not.toContain(REF);
  });
});

describe('route view', () => {
  function mount(t: ApiTrip = trip(), access = accessOf(null)) {
    const env = setup(t);
    const ctx: ViewCtx = {
      store: env.store, go: vi.fn(), access,
      createSearch: () => new PlaceSearch({ search: async () => [], mode: 'direct' }),
      pickOnMap: vi.fn(), isPicking: () => false, focusOnMap: vi.fn(), isNew: false,
      createTrip: vi.fn(async () => {}),
      tripPageUrl: (id) => `https://x/trip.html?tripId=${id}`,
      publicPageUrl: (s) => `https://x/trip.html?slug=${s}`,
      copyText: vi.fn(async () => true),
      confirmDeleteTrip: vi.fn(), highlight: vi.fn(),
    };
    const view = mountRouteView(ctx);
    document.body.append(view.el);
    return { ...env, view, ctx };
  }
  const rows = () => [...document.querySelectorAll<HTMLElement>('#destinations-list > li')];

  it('puts the legs under the stop they leave and an add button towards the next stop', () => {
    const { view } = mount();
    const [tokyo, kyoto, osaka] = rows();
    expect(tokyo!.querySelectorAll('.te-transit')).toHaveLength(1);
    expect(tokyo!.querySelector('.te-transit-title')!.textContent).toBe('Train JR Central Hikari 503: Tokyo to Kyoto');
    expect(tokyo!.querySelector('.te-transit-add-text')!.textContent).toBe('Add transport to Kyoto');
    expect(kyoto!.querySelectorAll('.te-transit')).toHaveLength(0);
    expect(kyoto!.querySelector('.te-transit-add-text')!.textContent).toBe('Add transport to Osaka');
    // the last stop has nothing to travel to
    expect(osaka!.querySelector('.te-transit-zone')!.hasAttribute('hidden')).toBe(true);
    expect((tokyo!.querySelector('input[name="transit-number"]') as HTMLInputElement).value).toBe('Hikari 503');
    expect((tokyo!.querySelector('input[name="transit-depart"]') as HTMLInputElement).value).toBe('09:30');
    expect(tokyo!.querySelector('.te-transit-date')!.textContent).toBe('Tue 24 Feb, 09:30');
    view.destroy();
  });

  it('adds a leg from the button and focuses its first field', () => {
    const { view, store } = mount(trip({ transits: [] }));
    document.querySelectorAll<HTMLButtonElement>('.te-transit-add')[1]!.click();
    expect(rows()[1]!.querySelectorAll('.te-transit')).toHaveLength(1);
    expect(store.trip.transits).toHaveLength(1);
    view.destroy();
  });

  it('a new leg is a draft: Cancel and Done show, nothing is sent, Done on an empty one removes it', async () => {
    const { view, store, calls, queue } = mount(trip({ transits: [] }));
    document.querySelectorAll<HTMLButtonElement>('.te-transit-add')[1]!.click();
    const li = rows()[1]!.querySelector<HTMLElement>('.te-transit')!;
    expect(li.querySelector<HTMLElement>('.te-transit-cancel')!.hidden).toBe(false);
    expect(li.querySelector<HTMLElement>('.te-icon-btn')!.hidden).toBe(true);
    expect(li.querySelector('input[name="transit-number"]')!.getAttribute('placeholder')).toBe('e.g. TP1950 or IC 540');
    expect(li.querySelector('.te-transit-summary')!.textContent).toMatch(/Not saved yet/);
    li.querySelector<HTMLButtonElement>('.te-transit-edit')!.click(); // Done (the form is open)
    expect(store.trip.transits).toHaveLength(0);
    await queue.idle();
    expect(calls).toEqual([]);
    view.destroy();
  });

  it('Cancel removes the draft; typing then Done saves it as a normal leg', async () => {
    const { view, store, calls, queue } = mount(trip({ transits: [] }));
    const add = document.querySelectorAll<HTMLButtonElement>('.te-transit-add')[1]!;
    add.click();
    rows()[1]!.querySelector<HTMLButtonElement>('.te-transit-cancel')!.click();
    expect(store.trip.transits).toHaveLength(0);
    add.click();
    const input = rows()[1]!.querySelector<HTMLInputElement>('input[name="transit-number"]')!;
    input.value = 'IC 540';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    rows()[1]!.querySelector<HTMLButtonElement>('.te-transit-edit')!.click();
    await queue.idle();
    expect(calls.map((c) => c.fn)).toEqual(['createTransit']);
    const li = rows()[1]!.querySelector<HTMLElement>('.te-transit')!;
    expect(li.querySelector<HTMLElement>('.te-transit-cancel')!.hidden).toBe(true);
    expect(li.querySelector<HTMLElement>('.te-icon-btn')!.hidden).toBe(false);
    view.destroy();
  });

  it('a leg with a day and no times reads "time not set" once, never "no time to no time"', () => {
    const { view } = mount(trip({ transits: [apiLeg({ depart_at: '2026-02-24 00:00:00', arrive_at: null, to_destination_id: '5' })] }));
    expect(document.body.textContent).not.toMatch(/no time to no time/);
    view.destroy();
  });

  it('typing validates inline and saves; a bad arrival shows the message and is not sent', async () => {
    const { view, calls, queue } = mount();
    const tokyo = rows()[0]!;
    const arrive = tokyo.querySelector('input[name="transit-arrive"]') as HTMLInputElement;
    arrive.value = '08:00';
    arrive.dispatchEvent(new Event('input', { bubbles: true }));
    const err = arrive.closest('.te-field')!.querySelector('.field-error') as HTMLElement;
    expect(err.hidden).toBe(false);
    expect(err.textContent).toBe(arrivalBeforeDeparture());
    expect(arrive.getAttribute('aria-invalid')).toBe('true');
    vi.advanceTimersByTime(700);
    await queue.idle();
    expect(calls).toEqual([]);

    arrive.value = '12:10';
    arrive.dispatchEvent(new Event('input', { bubbles: true }));
    expect(err.hidden).toBe(true);
    expect(arrive.hasAttribute('aria-invalid')).toBe(false);
    vi.advanceTimersByTime(700);
    await queue.idle();
    expect(calls).toEqual([{ fn: 'updateTransit', args: ['1', '70', { arrive_at: '2026-02-24T12:10' }] }]);
    view.destroy();
  });

  it('asks for a time only: read-only days, an overnight box, no trip-dates warning', () => {
    const { view } = mount();
    const tokyo = rows()[0]!;
    expect((tokyo.querySelector('input[name="transit-depart"]') as HTMLInputElement).type).toBe('time');
    expect((tokyo.querySelector('input[name="transit-arrive"]') as HTMLInputElement).type).toBe('time');
    expect(tokyo.querySelector('input[type="datetime-local"]')).toBeNull();
    const dates = [...tokyo.querySelectorAll('.te-transit-date')].map((e) => e.textContent);
    expect(dates).toEqual(['Tue 24 Feb, 09:30', 'Tue 24 Feb, 11:45']);
    expect(tokyo.querySelector('label.checkbox-label')!.textContent).toBe('Arrives the next day');
    expect(tokyo.textContent).not.toContain('outside the trip dates');
    view.destroy();
  });

  it('ticking "Arrives the next day" moves the arrival day and the read-only text', async () => {
    const { view, calls, queue } = mount();
    const tokyo = rows()[0]!;
    const box = tokyo.querySelector('input[name="transit-next-day"]') as HTMLInputElement;
    expect(box.checked).toBe(false);
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    expect(tokyo.querySelectorAll('.te-transit-date')[1]!.textContent).toBe('Wed 25 Feb, 11:45');
    vi.advanceTimersByTime(700);
    await queue.idle();
    expect(calls).toEqual([{ fn: 'updateTransit', args: ['1', '70', { arrive_at: '2026-02-25T11:45' }] }]);
    view.destroy();
  });

  it('shows "time not set" for a leg that only has its day', () => {
    const { view } = mount(trip({ transits: [apiLeg({ depart_at: '2026-02-24 00:00:00', arrive_at: null })] }));
    const tokyo = rows()[0]!;
    expect((tokyo.querySelector('input[name="transit-depart"]') as HTMLInputElement).value).toBe('');
    expect(tokyo.querySelectorAll('.te-transit-date')[0]!.textContent).toBe('Tue 24 Feb, time not set');
    view.destroy();
  });

  it('re-derives a leg when its stop moves, on the next render', async () => {
    const { view, store, calls, queue } = mount();
    store.patchDestination(store.trip.destinations[0]!._key, { end_date: '2026-02-25' });
    store.patchDestination(store.trip.destinations[1]!._key, { start_date: '2026-02-25' });
    view.update({ kind: 'structure' });
    await vi.advanceTimersByTimeAsync(1000);
    await queue.idle();
    const patch = calls.filter((c) => c.fn === 'updateTransit');
    expect(patch).toEqual([{ fn: 'updateTransit', args: ['1', '70', { depart_at: '2026-02-25T09:30', arrive_at: '2026-02-25T11:45' }] }]);
    expect(rows()[0]!.querySelectorAll('.te-transit-date')[0]!.textContent).toBe('Wed 25 Feb, 09:30');
    view.destroy();
  });

  it('changing the mode updates the row title', () => {
    const { view } = mount();
    const select = document.querySelector('select[name="transit-mode"]') as HTMLSelectElement;
    select.value = 'flight';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(document.querySelector('.te-transit-title')!.textContent).toBe('Flight JR Central Hikari 503: Tokyo to Kyoto');
    view.destroy();
  });

  it('removing a leg takes the row away and keeps the stop rows', () => {
    const { view } = mount();
    (document.querySelector('.te-transit .btn-danger') as HTMLButtonElement).click();
    expect(document.querySelectorAll('.te-transit')).toHaveLength(0);
    expect(rows()).toHaveLength(3);
    view.destroy();
  });

  it('the reference field is not autofilled and the aria-label never contains it', () => {
    const { view } = mount();
    const ref = document.querySelector('input[name="transit-reference_code"]') as HTMLInputElement;
    expect(ref.value).toBe(REF);
    expect(ref.getAttribute('autocomplete')).toBe('off');
    const labels = [...document.querySelectorAll('.te-transit [aria-label], .te-transit [title]')]
      .map((e) => `${e.getAttribute('aria-label') ?? ''} ${e.getAttribute('title') ?? ''}`).join(' ');
    expect(labels).not.toContain(REF);
    expect(document.querySelector('.te-transit-title')!.textContent).not.toContain(REF);
    view.destroy();
  });

  it('Add to budget stages a planned transport expense from the leg and opens the budget step (no booking reference)', () => {
    takeBudgetPrefill();
    const { view, ctx } = mount();
    const btn = document.querySelector<HTMLButtonElement>('.te-transit-budget')!;
    expect(btn.textContent).toBe('Add to budget');
    btn.click();
    expect(ctx.go).toHaveBeenCalledWith({ step: 'budget' });
    const draft = takeBudgetPrefill();
    expect(draft).toEqual({
      kind: 'planned', category: 'transport', description: 'Train JR Central Hikari 503: Tokyo to Kyoto', paid_on: '2026-02-24',
      transit_id: 70, price: null,
    });
    expect(JSON.stringify(draft)).not.toContain(REF);
    expect(takeBudgetPrefill()).toBeNull();
    view.destroy();
  });

  it('a priced leg stages its price and its id with the expense', () => {
    takeBudgetPrefill();
    const { view } = mount(trip({ transits: [apiLeg({ price_minor: 1450000, price_currency: 'JPY' })] }));
    document.querySelector<HTMLButtonElement>('.te-transit-budget')!.click();
    expect(takeBudgetPrefill()).toMatchObject({ transit_id: 70, price: { minor: 1450000, currency: 'JPY' } });
    view.destroy();
  });

  it('a collaborator never sees Add to budget (the budget is the owner\'s data)', () => {
    const { view } = mount(trip(), accessOf({ role: 'editor' }));
    expect(document.querySelectorAll('.te-transit-budget')).toHaveLength(0);
    view.destroy();
  });
});

describe('leg price (the owner\'s private budget data)', () => {
  it('normalizeTrip holds the stored price, and the editor writes it the way the person types it', () => {
    const { store, editor } = setup(trip({ transits: [apiLeg({ price_minor: 1450000, price_currency: 'JPY' }), apiLeg({ id: '71', price_minor: 1250, price_currency: 'USD' }), apiLeg({ id: '72' })] }));
    const [jpy, usd, none] = store.trip.transits;
    expect(jpy).toMatchObject({ price_minor: 1450000, price_currency: 'JPY', price_amount: null });
    expect([jpy, usd, none].map((l) => editor.amountOf(l!))).toEqual(['1450000', '12.50', '']);
    expect(none).toMatchObject({ price_minor: null, price_currency: '' });
    // A collaborator's payload has no price keys at all.
    const { reference_code: _r, ...bare } = apiLeg();
    expect(normalizeTrip(trip({ transits: [bare as ApiTransit] })).transits[0]).toMatchObject({ price_minor: null, price_currency: '' });
  });

  it('saves the amount in minor units with the currency, in one PATCH', async () => {
    const { store, editor, calls, queue } = setup();
    const leg = editor.from(store.trip.destinations[0]!._key)[0]!;
    expect(editor.patch(leg._key, { price_amount: '12.50', price_currency: 'USD' })!.errors).toEqual({});
    vi.advanceTimersByTime(700);
    await queue.idle();
    expect(calls).toEqual([{ fn: 'updateTransit', args: ['1', '70', { price_minor: 1250, price_currency: 'USD' }] }]);
  });

  it('clearing both clears the price (both null)', async () => {
    const { store, editor, calls, queue } = setup(trip({ transits: [apiLeg({ price_minor: 900, price_currency: 'JPY' })] }));
    const leg = editor.from(store.trip.destinations[0]!._key)[0]!;
    editor.patch(leg._key, { price_amount: '', price_currency: '' });
    vi.advanceTimersByTime(700);
    await queue.idle();
    expect(calls).toEqual([{ fn: 'updateTransit', args: ['1', '70', { price_minor: null, price_currency: null }] }]);
  });

  it('an amount without a currency, a currency without an amount and a bad amount are blocking and not sent', async () => {
    const { store, editor, calls, queue } = setup();
    const leg = editor.from(store.trip.destinations[0]!._key)[0]!;
    expect(editor.patch(leg._key, { price_amount: '900' })!.errors.price_currency).toBeTruthy();
    expect(editor.patch(leg._key, { price_amount: '', price_currency: 'JPY' })!.errors.price_amount).toBeTruthy();
    expect(editor.patch(leg._key, { price_amount: '1.5', price_currency: 'JPY' })!.errors.price_amount).toBe('Too many decimal places for this currency.');
    expect(editor.patch(leg._key, { price_amount: 'abc', price_currency: 'JPY' })!.errors.price_amount).toBeTruthy();
    vi.advanceTimersByTime(700);
    await queue.idle();
    expect(calls).toEqual([]);
  });

  it('a new leg is created without price keys until a price is chosen', async () => {
    const { store, editor, calls, queue } = setup(trip({ transits: [] }));
    const [tokyo, kyoto] = store.trip.destinations;
    const leg = editor.add(tokyo!._key, kyoto!._key)!;
    editor.patch(leg._key, { number: 'IC 540' });
    editor.flush();
    await queue.idle();
    expect(calls[0]!.args[1]).not.toHaveProperty('price_minor');
  });

  describe('in the route view', () => {
    function mount(access = accessOf(null), t: ApiTrip = trip({ transits: [apiLeg({ price_minor: 1450000, price_currency: 'JPY' })] })) {
      const env = setup(t);
      const ctx: ViewCtx = {
        store: env.store, go: vi.fn(), access,
        createSearch: () => new PlaceSearch({ search: async () => [], mode: 'direct' }),
        pickOnMap: vi.fn(), isPicking: () => false, focusOnMap: vi.fn(), isNew: false,
        createTrip: vi.fn(async () => {}),
        tripPageUrl: (id) => `https://x/trip.html?tripId=${id}`,
        publicPageUrl: (s) => `https://x/trip.html?slug=${s}`,
        copyText: vi.fn(async () => true),
        confirmDeleteTrip: vi.fn(), highlight: vi.fn(),
      };
      const view = mountRouteView(ctx);
      document.body.append(view.el);
      return { ...env, view };
    }

    it('the owner sees the price field filled and the price on the leg line', () => {
      const { view } = mount();
      expect(document.querySelector<HTMLInputElement>('[name="transit-price"]')!.value).toBe('1450000');
      expect(document.querySelector<HTMLSelectElement>('[name="transit-price-currency"]')!.value).toBe('JPY');
      expect(document.querySelector('.te-transit-price')!.textContent).toContain('1,450,000');
      view.destroy();
    });

    it('typing a price saves it, and a missing currency is said in words next to the field', async () => {
      const { view, calls, queue } = mount(accessOf(null), trip());
      const amount = document.querySelector<HTMLInputElement>('[name="transit-price"]')!;
      amount.value = '900';
      amount.dispatchEvent(new Event('input', { bubbles: true }));
      expect(document.querySelector('.te-transit-price-row .field-error:not([hidden])')!.textContent).toBe('Choose the currency of the price.');
      const currency = document.querySelector<HTMLSelectElement>('[name="transit-price-currency"]')!;
      currency.value = 'JPY';
      currency.dispatchEvent(new Event('change', { bubbles: true }));
      expect(document.querySelector('.te-transit-price-row .field-error:not([hidden])')).toBeNull();
      vi.advanceTimersByTime(700);
      await queue.idle();
      expect(calls).toEqual([{ fn: 'updateTransit', args: ['1', '70', { price_minor: 900, price_currency: 'JPY' }] }]);
      view.destroy();
    });

    it('a collaborator gets no price field (the budget is the owner\'s data)', () => {
      const { view } = mount(accessOf({ role: 'editor' }));
      expect(document.querySelectorAll('[name="transit-price"], [name="transit-price-currency"], .te-transit-price')).toHaveLength(0);
      view.destroy();
    });
  });
});
