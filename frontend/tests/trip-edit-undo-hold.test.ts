import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EditorStore, UNDO_MS, UNDO_DESTINATION_FACTOR, type EditorApi } from '@/pages/trip-edit/store';
import { SaveQueue } from '@/pages/trip-edit/saveQueue';
import type { Place } from '@/pages/trip-edit/model';
import type { ApiTrip } from '@/types';

/** WP-04: the undo window pauses while the user is on the undo bar, and a deleted city gets a longer window (fake clock). */

const trip = (): ApiTrip => ({
  id: '1', user_id: '1', name: 'Japan', description: null, start_date: '2026-02-22', end_date: '2026-03-24',
  cover_image_url: null, is_public: false, public_slug: null, destinations: [],
});
const kyoto: Place = { name: 'Kyoto', country: 'Japan', lat: 35.01, lng: 135.76, label: 'Kyoto, Japan' };

let nextId = 100;
function setup(undoMs?: number) {
  const calls: string[] = [];
  const api = new Proxy({}, {
    get: (_t, k: string) => vi.fn(async () => { calls.push(k); return { id: nextId++, days: [], activities: [] }; }),
  }) as unknown as EditorApi;
  const opts = undoMs === undefined ? { debounceMs: 10 } : { debounceMs: 10, undoMs };
  const store = new EditorStore(trip(), api, new SaveQueue({ retryDelaysMs: [] }), opts);
  return { store, calls };
}

beforeEach(() => { vi.useFakeTimers(); nextId = 100; });
afterEach(() => { vi.useRealTimers(); });

describe('undo window', () => {
  it('lasts at least 7 s by default and 10 s for a destination', async () => {
    expect(UNDO_MS).toBeGreaterThanOrEqual(7000);
    expect(UNDO_MS * UNDO_DESTINATION_FACTOR).toBe(10000);
    const { store, calls } = setup();
    const d = store.addDestination(kyoto);
    await vi.advanceTimersByTimeAsync(0);
    calls.length = 0;
    store.removeDestination(d._key);
    await vi.advanceTimersByTimeAsync(9999);
    expect(calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(2);
    expect(calls).toEqual(['deleteDestination']);
  });

  it('a place, hotel or leg keeps the plain window', async () => {
    const { store } = setup();
    const commit = vi.fn();
    store.deferDelete('A', vi.fn(), commit);
    await vi.advanceTimersByTimeAsync(UNDO_MS - 1);
    expect(commit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);
    expect(commit).toHaveBeenCalledTimes(1);
  });
});

describe('holdUndo (focus, hover or touch on the bar)', () => {
  it('stops the clock while held', async () => {
    const { store } = setup(1000);
    const commit = vi.fn();
    store.deferDelete('A', vi.fn(), commit);
    await vi.advanceTimersByTimeAsync(900);
    store.holdUndo(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(commit).not.toHaveBeenCalled();
    expect(store.undoDelete()).toBe(true); // still undoable after a minute
  });

  it('release gives a fresh, full window (not the sliver left)', async () => {
    const { store } = setup(1000);
    const commit = vi.fn();
    store.deferDelete('A', vi.fn(), commit);
    await vi.advanceTimersByTimeAsync(900);
    store.holdUndo(true);
    await vi.advanceTimersByTimeAsync(5000);
    store.holdUndo(false);
    await vi.advanceTimersByTimeAsync(999);
    expect(commit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('a delete made while the bar is held starts paused', async () => {
    const { store } = setup(1000);
    const first = vi.fn();
    const second = vi.fn();
    store.deferDelete('A', vi.fn(), first);
    store.holdUndo(true);
    store.deferDelete('B', vi.fn(), second); // makes A final; B waits for the release
    expect(first).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(second).not.toHaveBeenCalled();
    store.holdUndo(false);
    await vi.advanceTimersByTimeAsync(1001);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('Undo clears the hold, so the next window is not born paused', async () => {
    const { store } = setup(1000);
    const commit = vi.fn();
    store.deferDelete('A', vi.fn(), commit);
    store.holdUndo(true);
    store.undoDelete();
    store.deferDelete('B', vi.fn(), commit);
    await vi.advanceTimersByTimeAsync(1001);
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('holding with nothing pending is harmless, and flush() still commits a held delete (page hide)', () => {
    const { store } = setup(1000);
    store.holdUndo(true);
    store.holdUndo(false);
    const commit = vi.fn();
    store.deferDelete('A', vi.fn(), commit);
    store.holdUndo(true);
    store.flush();
    expect(commit).toHaveBeenCalledTimes(1);
  });
});
