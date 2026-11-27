// WP-11: the controller that wires the engine to the phone: durable storage asked only after something is queued, a database
// the browser threw away is noticed and said, the triggers, and a queue that survives the page being closed.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { createOutbox, type OutboxPort } from '@/modules/changeQueue/outbox';
import { COUNT_KEY_PREFIX, EnqueueError, createQueue, readCountMarker } from '@/modules/changeQueue/index';
import type { SendResult, SyncDeps } from '@/modules/changeQueue/sync';
import { SavedStoreError } from '@/modules/offlineTrip/store';
import { QUEUE_COUNT_KEY_PREFIX } from '@/auth/clientState';

function memoryPort(rows = new Map<string, unknown>()): OutboxPort & { rows: Map<string, unknown> } {
  return {
    rows,
    async getAll() { return [...rows.values()].map((r) => structuredClone(r)); },
    async put(entry) { rows.set(entry.id, structuredClone(entry)); },
    async remove(ids) { ids.forEach((id) => rows.delete(id)); },
  };
}

function deps(outbox: ReturnType<typeof createOutbox>, send: () => Promise<SendResult> = async () => ({ kind: 'retry', status: 0, code: 'network' })): SyncDeps {
  return {
    outbox,
    send,
    fetchRow: async () => null,
    now: () => 1_000_000,
    isOnline: () => true,
    random: () => 0.5,
    schedule: () => () => undefined,
  };
}

const idle = (q: { snapshot(): { running: boolean } }): Promise<void> => vi.waitFor(() => expect(q.snapshot().running).toBe(false));

const change = { kind: 'activity.create' as const, tripId: '7', target: { destId: '1', dayId: '2' }, payload: { name: 'Ramen' }, name: 'Ramen' };

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});
afterEach(() => vi.restoreAllMocks());

describe('the controller', () => {
  it('uses the key that sign-out clears', () => {
    expect(COUNT_KEY_PREFIX).toBe(QUEUE_COUNT_KEY_PREFIX);
    expect(COUNT_KEY_PREFIX.startsWith('travelmap.queue.')).toBe(true);
  });

  it('asks for durable storage only after something is queued, never when it starts', async () => {
    const persist = vi.fn(async () => 'granted');
    const outbox = createOutbox(memoryPort());
    const q = await createQueue({ sub: 'u1', outbox, deps: deps(outbox), persist, triggers: false, createdFresh: () => false });
    expect(persist).not.toHaveBeenCalled();
    await q.enqueue(change);
    expect(persist).toHaveBeenCalledTimes(1);
    q.dispose();
  });

  it('keeps the change on the phone, with its key, before any send, and counts it', async () => {
    const port = memoryPort();
    const outbox = createOutbox(port);
    const q = await createQueue({ sub: 'u1', outbox, deps: deps(outbox), persist: async () => null, triggers: false, createdFresh: () => false });
    const entry = await q.enqueue(change);
    expect(entry.id).toMatch(/^[A-Za-z0-9_-]{8,128}$/); // an acceptable Idempotency-Key
    expect(port.rows.size).toBe(1);
    expect(readCountMarker('u1')).toBe(1);
    q.dispose();
  });

  it('survives closing the page: a new controller on the same storage finds the change and sends it', async () => {
    const rows = new Map<string, unknown>();
    const first = createOutbox(memoryPort(rows));
    const q1 = await createQueue({ sub: 'u1', outbox: first, deps: deps(first), persist: async () => null, triggers: false, createdFresh: () => false });
    await q1.enqueue(change);
    q1.dispose(); // the tab is discarded: nothing lives in memory any more

    const sent: string[] = [];
    const second = createOutbox(memoryPort(rows));
    const q2 = await createQueue({
      sub: 'u1', outbox: second, triggers: false, createdFresh: () => false,
      deps: deps(second, async () => { sent.push('x'); return { kind: 'sent' }; }),
    });
    expect(q2.snapshot().entries).toHaveLength(1);
    await q2.engine.flush();
    expect(sent).toHaveLength(1);
    expect(q2.snapshot().entries).toHaveLength(0);
    expect(readCountMarker('u1')).toBe(0);
    q2.dispose();
  });

  it('a full storage rejects with a typed error and queues nothing', async () => {
    const port = memoryPort();
    const outbox = createOutbox(port);
    const q = await createQueue({ sub: 'u1', outbox, deps: deps(outbox), persist: async () => null, triggers: false, createdFresh: () => false });
    vi.spyOn(port, 'put').mockRejectedValueOnce(new SavedStoreError('quota', 'full'));
    await expect(q.enqueue(change)).rejects.toMatchObject({ name: 'EnqueueError', kind: 'quota' });
    vi.spyOn(port, 'put').mockRejectedValueOnce(new SavedStoreError('unavailable', 'blocked'));
    await expect(q.enqueue(change)).rejects.toBeInstanceOf(EnqueueError);
    expect(port.rows.size).toBe(0);
    q.dispose();
  });
});

describe('a database the browser threw away', () => {
  it('is noticed after a reload: the count said 3, the database is new and empty', async () => {
    localStorage.setItem(`${COUNT_KEY_PREFIX}u1`, '3');
    const outbox = createOutbox(memoryPort());
    const q = await createQueue({ sub: 'u1', outbox, deps: deps(outbox), persist: async () => null, triggers: false, createdFresh: () => true });
    expect(q.lost()).toBe(3);
    expect(readCountMarker('u1')).toBe(0);
    q.acknowledgeLost();
    expect(q.lost()).toBe(0);
    q.dispose();
  });

  it('is not claimed when the database is simply new for a person who never queued anything', async () => {
    const outbox = createOutbox(memoryPort());
    const q = await createQueue({ sub: 'u1', outbox, deps: deps(outbox), persist: async () => null, triggers: false, createdFresh: () => true });
    expect(q.lost()).toBe(0);
    q.dispose();
  });

  it('is not claimed when the database is not new (another tab sent the changes)', async () => {
    localStorage.setItem(`${COUNT_KEY_PREFIX}u1`, '2');
    const outbox = createOutbox(memoryPort());
    const q = await createQueue({ sub: 'u1', outbox, deps: deps(outbox), persist: async () => null, triggers: false, createdFresh: () => false });
    expect(q.lost()).toBe(0);
    q.dispose();
  });

  it('is not claimed when the entries are still there', async () => {
    const rows = new Map<string, unknown>();
    const first = createOutbox(memoryPort(rows));
    const q1 = await createQueue({ sub: 'u1', outbox: first, deps: deps(first), persist: async () => null, triggers: false, createdFresh: () => false });
    await q1.enqueue(change);
    q1.dispose();
    const q2 = await createQueue({ sub: 'u1', outbox: createOutbox(memoryPort(rows)), deps: deps(createOutbox(memoryPort(rows))), persist: async () => null, triggers: false, createdFresh: () => true });
    expect(q2.lost()).toBe(0);
    q2.dispose();
  });

  it('a count of another account is not this account\'s loss', async () => {
    localStorage.setItem(`${COUNT_KEY_PREFIX}u2`, '5');
    const outbox = createOutbox(memoryPort());
    const q = await createQueue({ sub: 'u1', outbox, deps: deps(outbox), persist: async () => null, triggers: false, createdFresh: () => true });
    expect(q.lost()).toBe(0);
    q.dispose();
  });

  it('a tab that has not seen another tab\'s change does not erase the count when it starts a run', async () => {
    // Two tabs of one account share the database and the marker. Tab 1 never saw the change tab 2 queued; the browser closes it
    // right after a trigger started a run, before that run read the database again. The marker must still say 1, or a database the
    // browser removes afterwards is never reported (this made the e2e "the browser throws the database away" fail about 1 run in 90).
    const rows = new Map<string, unknown>();
    const o1 = createOutbox(memoryPort(rows));
    const o2 = createOutbox(memoryPort(rows));
    const q1 = await createQueue({ sub: 'u1', outbox: o1, deps: deps(o1), persist: async () => null, triggers: false, createdFresh: () => false });
    const q2 = await createQueue({ sub: 'u1', outbox: o2, deps: deps(o2), persist: async () => null, triggers: false, createdFresh: () => false });
    await q2.enqueue(change);
    await idle(q2);
    expect(readCountMarker('u1')).toBe(1);
    expect(q1.snapshot().entries).toHaveLength(0); // tab 1 is stale
    void q1.engine.flush({ force: true }); // the run's first step announces itself with tab 1's stale snapshot
    expect(q1.snapshot().running).toBe(true);
    expect(readCountMarker('u1')).toBe(1);
    await idle(q1);
    expect(readCountMarker('u1')).toBe(1); // the run's own read of the database agrees
    expect(q1.snapshot().entries).toHaveLength(1);
    q1.dispose();
    q2.dispose();
  });

  it('a corrupt count reads as none', () => {
    for (const bad of ['abc', '-2', '1.5', '', 'NaN']) {
      localStorage.setItem(`${COUNT_KEY_PREFIX}u1`, bad);
      expect(readCountMarker('u1')).toBe(0);
    }
  });
});

describe('triggers', () => {
  it('the online event, the page becoming visible and focus each try to send', async () => {
    const send = vi.fn(async (): Promise<SendResult> => ({ kind: 'sent' }));
    const rows = new Map<string, unknown>();
    const outbox = createOutbox(memoryPort(rows));
    const q = await createQueue({ sub: 'u1', outbox, deps: deps(outbox, send), persist: async () => null, createdFresh: () => false });
    // Put an entry in without letting enqueue flush it.
    await outbox.add({ id: 'key-trig-0001', sub: 'u1', tripId: '7', kind: 'activity.create', target: {}, payload: { name: 'x' }, ifMatch: null, base: null, name: 'x', createdAt: 1, attempts: 0, nextAttemptAt: 0, state: 'pending', error: null, theirs: null });
    await q.engine.reload();
    window.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    await idle(q);
    await outbox.add({ id: 'key-trig-0002', sub: 'u1', tripId: '7', kind: 'activity.create', target: {}, payload: { name: 'y' }, ifMatch: null, base: null, name: 'y', createdAt: 1, attempts: 0, nextAttemptAt: 0, state: 'pending', error: null, theirs: null });
    await q.engine.reload();
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    await idle(q);
    await outbox.add({ id: 'key-trig-0003', sub: 'u1', tripId: '7', kind: 'activity.create', target: {}, payload: { name: 'z' }, ifMatch: null, base: null, name: 'z', createdAt: 1, attempts: 0, nextAttemptAt: 0, state: 'pending', error: null, theirs: null });
    await q.engine.reload();
    window.dispatchEvent(new Event('focus'));
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(3));
    await idle(q);
    q.dispose();
    window.dispatchEvent(new Event('online'));
    await Promise.resolve();
    expect(send).toHaveBeenCalledTimes(3); // disposed: no more listeners
  });
});
