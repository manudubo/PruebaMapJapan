// WP-13: Undo of an added place (EditorStore.undoAdd) and SaveQueue.cancel. The promise: after Undo the place is gone and, when its
// create call had not gone out (offline, or queued), nothing about it is left waiting in the save queue.
import { describe, it, expect, vi } from 'vitest';
import { EditorStore, type EditorApi } from '@/pages/trip-edit/store';
import { SaveQueue, type QueueOp } from '@/pages/trip-edit/saveQueue';
import type { ApiTrip } from '@/types';

const trip = (withDay: boolean): ApiTrip => ({
  id: '1', user_id: '1', name: 'T', description: null, start_date: '2026-02-22', end_date: '2026-02-24',
  cover_image_url: null, is_public: false, public_slug: null,
  destinations: [{
    id: '5', trip_id: '1', city_name: 'Kyoto', country: 'Japan', start_date: '2026-02-22', end_date: '2026-02-24', lat: 35, lng: 135, zoom_level: 12, order_index: 0,
    days: withDay ? [{ id: '7', destination_id: '5', date: '2026-02-22', label: null, color_hex: '#ff3b30', order_index: 0, activities: [] }] : [],
  }],
} as unknown as ApiTrip);

function setup(opts: { online?: boolean; withDay?: boolean } = {}) {
  let n = 100;
  const calls: string[] = [];
  const gate: { createActivity: Promise<void> | null } = { createActivity: null };
  const api = {
    createDay: vi.fn(async () => { calls.push('createDay'); return { id: n++ }; }),
    createActivity: vi.fn(async () => { calls.push('createActivity'); if (gate.createActivity) await gate.createActivity; return { id: n++ }; }),
    updateActivity: vi.fn(async () => { calls.push('updateActivity'); return { id: 1 }; }),
    moveActivityToDay: vi.fn(async () => { calls.push('moveActivityToDay'); }),
    deleteActivity: vi.fn(async () => { calls.push('deleteActivity'); }),
    reorderActivities: vi.fn(async () => { calls.push('reorderActivities'); }),
  };
  const queue = new SaveQueue({ retryDelaysMs: [], isOnline: () => opts.online !== false });
  const store = new EditorStore(trip(opts.withDay !== false), api as unknown as EditorApi, queue, { debounceMs: 10 });
  const destKey = store.trip.destinations[0]!._key;
  return { store, queue, api, calls, gate, destKey };
}

describe('undoAdd: the add never left the phone', () => {
  it('offline: the place goes, no call is ever sent, nothing is left queued', async () => {
    const { store, queue, api, calls, destKey } = setup({ online: false });
    const act = store.addActivity(destKey, '2026-02-22', { name: 'Kinkaku-ji' })!;
    expect(queue.snapshot()).toMatchObject({ status: 'offline', pending: 1 });
    expect(store.undoAdd(act._key)).toBe(true);
    expect(store.dest(destKey)!.days[0]!.activities).toEqual([]);
    expect(queue.snapshot()).toMatchObject({ status: 'idle', pending: 0 });
    queue.setOnline(true);
    await queue.idle();
    expect(calls).toEqual([]);
    expect(api.createActivity).not.toHaveBeenCalled();
    expect(store.hasUnsynced()).toBe(false);
  });

  it('offline on a day that exists only as a chip: the day it would have created is not left queued either', async () => {
    const { store, queue, calls, destKey } = setup({ online: false, withDay: false });
    const act = store.addActivity(destKey, '2026-02-23', { name: 'Gion' })!;
    expect(queue.snapshot().pending).toBe(2); // the day, then the place
    store.undoAdd(act._key);
    expect(queue.snapshot()).toMatchObject({ status: 'idle', pending: 0 });
    expect(store.dest(destKey)!.days).toEqual([]);
    queue.setOnline(true);
    await queue.idle();
    expect(calls).toEqual([]);
  });

  it('offline, edited and moved before the undo: the typed name and the move are taken back too', async () => {
    const { store, queue, calls, destKey } = setup({ online: false });
    const act = store.addActivity(destKey, '2026-02-22', { name: 'Kinkaku-ji' })!;
    store.patchActivity(act._key, { name: 'Golden Pavilion' }, true);
    expect(store.moveActivityToDate(act._key, '2026-02-24', undefined, { silent: true })).toBe(true);
    expect(queue.snapshot().pending).toBeGreaterThan(1);
    store.undoAdd(act._key);
    expect(queue.snapshot()).toMatchObject({ status: 'idle', pending: 0 });
    queue.setOnline(true);
    await queue.idle();
    expect(calls).toEqual([]);
    expect(store.dest(destKey)!.days.every((d) => d.activities.length === 0)).toBe(true);
  });

  it('a name typed a moment ago (debounced, not queued yet) is dropped as well', async () => {
    const { store, queue, calls, destKey } = setup({ online: false });
    const act = store.addActivity(destKey, '2026-02-22', { name: 'A' })!;
    store.patchActivity(act._key, { name: 'AB' }); // debounced
    store.undoAdd(act._key);
    await new Promise((r) => setTimeout(r, 40));
    expect(queue.snapshot().pending).toBe(0);
    queue.setOnline(true);
    await queue.idle();
    expect(calls).toEqual([]);
  });

  it('queued behind another call: still taken out, the other call is untouched', async () => {
    const { store, queue, calls, api, destKey } = setup({ online: false });
    store.addActivity(destKey, '2026-02-22', { name: 'First' });
    const second = store.addActivity(destKey, '2026-02-22', { name: 'Second' })!;
    store.undoAdd(second._key);
    queue.setOnline(true);
    await queue.idle();
    expect(calls).toEqual(['createActivity']);
    expect(api.createActivity).toHaveBeenCalledTimes(1);
  });

  it('a queue that was paused on the failing add carries on without it', async () => {
    const { store, queue, api, calls, destKey } = setup();
    api.createActivity.mockRejectedValueOnce(Object.assign(new Error('boom'), { status: 503 }));
    const act = store.addActivity(destKey, '2026-02-22', { name: 'X' })!;
    await vi.waitFor(() => expect(queue.snapshot().status).toBe('error'));
    store.undoAdd(act._key);
    expect(queue.snapshot()).toMatchObject({ status: 'idle', pending: 0, error: null });
    store.addActivity(destKey, '2026-02-22', { name: 'Y' });
    await queue.idle();
    expect(api.createActivity).toHaveBeenCalledTimes(2); // the refused one, then Y
    expect(calls).toEqual(['createActivity']); // only Y got through
  });
});

describe('undoAdd: the add already left', () => {
  it('landed: a delete is sent for the created place', async () => {
    const { store, queue, api, calls, destKey } = setup();
    const act = store.addActivity(destKey, '2026-02-22', { name: 'Kinkaku-ji' })!;
    await queue.idle();
    const createdId = act.id;
    expect(store.undoAdd(act._key)).toBe(true);
    await queue.idle();
    expect(calls).toEqual(['createActivity', 'deleteActivity']);
    expect(api.deleteActivity).toHaveBeenCalledWith('1', '5', '7', createdId);
    expect(store.dest(destKey)!.days[0]!.activities).toEqual([]);
  });

  it('in flight: the delete waits behind the create and uses the id the server gave', async () => {
    const { store, queue, api, calls, gate, destKey } = setup();
    let release!: () => void;
    gate.createActivity = new Promise<void>((r) => { release = r; });
    const act = store.addActivity(destKey, '2026-02-22', { name: 'Kinkaku-ji' })!;
    await vi.waitFor(() => expect(api.createActivity).toHaveBeenCalled());
    store.undoAdd(act._key);
    expect(api.deleteActivity).not.toHaveBeenCalled();
    release();
    await queue.idle();
    expect(calls).toEqual(['createActivity', 'deleteActivity']);
    const [, , , id] = api.deleteActivity.mock.calls[0] as unknown as string[];
    expect(Number(id)).toBeGreaterThanOrEqual(100);
  });

  it('after a silent Change day that landed: the delete addresses the day the place is on now', async () => {
    const { store, queue, api, destKey } = setup();
    const act = store.addActivity(destKey, '2026-02-22', { name: 'Kinkaku-ji' })!;
    await queue.idle();
    store.moveActivityToDate(act._key, '2026-02-23', undefined, { silent: true });
    await queue.idle();
    const target = store.dest(destKey)!.days.find((d) => d.date === '2026-02-23')!;
    store.undoAdd(act._key);
    await queue.idle();
    expect(api.moveActivityToDay).toHaveBeenCalledTimes(1);
    expect(api.deleteActivity).toHaveBeenCalledWith('1', '5', target.id, act.id);
  });

  it('a place that is not there any more cannot be undone twice', () => {
    const { store, destKey } = setup({ online: false });
    const act = store.addActivity(destKey, '2026-02-22', { name: 'A' })!;
    expect(store.undoAdd(act._key)).toBe(true);
    expect(store.undoAdd(act._key)).toBe(false);
  });
});

describe('moveActivityToDate with silent: true', () => {
  it('moves at once, opens no Undo window and sends the move without waiting', async () => {
    const { store, queue, api, destKey } = setup();
    const act = store.addActivity(destKey, '2026-02-22', { name: 'Kinkaku-ji' })!;
    await queue.idle();
    const undo = vi.fn();
    store.onUndo(undo);
    expect(store.moveActivityToDate(act._key, '2026-02-23', undefined, { silent: true })).toBe(true);
    expect(undo).not.toHaveBeenCalled();
    await queue.idle();
    expect(api.moveActivityToDay).toHaveBeenCalledTimes(1);
    expect(store.dest(destKey)!.days.find((d) => d.date === '2026-02-23')!.activities).toEqual([act]);
  });

  it('without the option it still opens the Undo window (the existing behaviour)', () => {
    const { store, destKey } = setup({ online: false });
    const act = store.addActivity(destKey, '2026-02-22', { name: 'Kinkaku-ji' })!;
    const undo = vi.fn();
    store.onUndo(undo);
    store.moveActivityToDate(act._key, '2026-02-23');
    expect(undo).toHaveBeenCalledWith({ label: 'Kinkaku-ji', verb: 'moved' });
  });
});

describe('SaveQueue.cancel', () => {
  const op = (run: () => Promise<void>): QueueOp => ({ label: 'x', run });

  it('refuses the call in flight and an unknown call, takes a waiting one out', async () => {
    const q = new SaveQueue({ retryDelaysMs: [] });
    let release!: () => void;
    const head = op(() => new Promise<void>((r) => { release = r; }));
    const tail = op(async () => {});
    q.enqueue(head);
    q.enqueue(tail);
    expect(q.cancel(head)).toBe(false);
    expect(q.cancel(op(async () => {}))).toBe(false);
    expect(q.cancel(tail)).toBe(true);
    release();
    await q.idle();
    expect(q.snapshot().pending).toBe(0);
  });
});
