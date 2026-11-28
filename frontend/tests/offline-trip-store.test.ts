// The trip saved on this device (WP-10): per-account, one owner at a time, bounded, tolerant of bad records, versioned.
// Tested with an in-memory port; the real IndexedDB path is exercised by tests/e2e/mobile-offline-trip.spec.ts.
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  createSavedStore,
  createIdbPort,
  DB_NAME,
  DB_VERSION,
  DOCS_STORE,
  DOC_BLOBS_STORE,
  isSavedTrip,
  MAX_SAVED,
  SAVED_RECORD_VERSION,
  OUTBOX_STORE,
  OUTBOX_SUB_INDEX,
  SAVED_STORE,
  UPGRADES,
  upgradeDb,
  type SavedPort,
  type SavedTrip,
} from '@/modules/offlineTrip/store';
import { OFFLINE_DB_NAME, clearUserStorage } from '@/auth/clientState';
import type { ApiTrip } from '@/types';

function memoryPort(): SavedPort & { rows: Map<string, unknown> } {
  const rows = new Map<string, unknown>();
  return {
    rows,
    async getAll() { return [...rows.values()].map((r) => structuredClone(r)); },
    async put(record) { rows.set(record.key, structuredClone(record)); },
    async remove(keys) { keys.forEach((k) => rows.delete(k)); },
  };
}

const trip = (id: string): ApiTrip => ({ id, name: `Trip ${id}`, destinations: [] }) as unknown as ApiTrip;
const record = (sub: string, id: string, savedAt: number): SavedTrip => ({
  key: `${sub}/${id}`,
  sub,
  tripId: id,
  v: SAVED_RECORD_VERSION,
  savedAt,
  savedByUser: savedAt,
  trip: trip(id),
  budget: null,
  weather: {},
  files: null,
  dataBytes: 10,
});

afterEach(() => vi.restoreAllMocks());

describe('saved trip store', () => {
  it('stores and reads a trip for its account', async () => {
    const store = createSavedStore(memoryPort());
    await store.put(record('u1', 'a', 1));
    expect((await store.get('u1', 'a'))?.tripId).toBe('a');
    expect(await store.get('u1', 'zzz')).toBeNull();
    expect(await store.get('', 'a')).toBeNull();
  });

  it('keeps one owner at a time: saving for another account drops the first one\'s trips', async () => {
    const port = memoryPort();
    const store = createSavedStore(port);
    await store.put(record('u1', 'a', 1));
    await store.put(record('u1', 'b', 2));
    await store.put(record('u2', 'c', 3));
    expect([...port.rows.keys()]).toEqual(['u2/c']);
    expect(await store.get('u1', 'a')).toBeNull();
  });

  it('answers a page that cannot tell who is signed in only when a single owner is stored', async () => {
    const port = memoryPort();
    const store = createSavedStore(port);
    await store.put(record('u1', 'a', 1));
    expect((await store.getStored('a'))?.sub).toBe('u1');
    // A second owner can only appear if the one-owner rule was bypassed; then nobody is answered.
    port.rows.set('u2/a', record('u2', 'a', 2));
    expect(await store.getStored('a')).toBeNull();
    expect(await store.listStored()).toEqual([]);
  });

  it('keeps at most MAX_SAVED trips per owner, dropping the oldest', async () => {
    const port = memoryPort();
    const store = createSavedStore(port);
    for (let i = 0; i < MAX_SAVED + 2; i++) await store.put(record('u1', `t${i}`, 100 + i));
    expect(port.rows.size).toBe(MAX_SAVED);
    expect(await store.get('u1', 't0')).toBeNull();
    expect(await store.get('u1', `t${MAX_SAVED + 1}`)).not.toBeNull();
  });

  it('saving a trip again replaces it instead of evicting another', async () => {
    const port = memoryPort();
    const store = createSavedStore(port, 2);
    await store.put(record('u1', 'a', 1));
    await store.put(record('u1', 'b', 2));
    await store.put(record('u1', 'a', 3));
    expect(port.rows.size).toBe(2);
    expect((await store.get('u1', 'a'))?.savedAt).toBe(3);
  });

  it('ignores a record of another shape instead of failing', async () => {
    const port = memoryPort();
    port.rows.set('u1/old', { key: 'u1/old', sub: 'u1', tripId: 'old', savedAt: 1, trip: trip('old') }); // no `v`
    port.rows.set('u1/bad', 'not an object');
    port.rows.set('u1/mismatch', { ...record('u1', 'x', 1), key: 'u1/mismatch', tripId: 'mismatch' }); // trip.id differs
    const store = createSavedStore(port);
    await store.put(record('u1', 'ok', 5));
    expect(await store.get('u1', 'old')).toBeNull();
    expect(await store.get('u1', 'mismatch')).toBeNull();
    expect((await store.listStored()).map((r) => r.tripId)).toEqual(['ok']);
    expect(isSavedTrip(record('u1', 'a', 1))).toBe(true);
    expect(isSavedTrip({ ...record('u1', 'a', 1), sub: '' })).toBe(false);
  });

  it('accepts a numeric trip id from the API (ids compare as text)', () => {
    const numeric = { ...record('u1', '11', 1), trip: { ...trip('11'), id: 11 } };
    expect(isSavedTrip(numeric)).toBe(true);
  });

  it('removes one trip and leaves the rest', async () => {
    const store = createSavedStore(memoryPort());
    await store.put(record('u1', 'a', 1));
    await store.put(record('u1', 'b', 2));
    await store.remove('u1', 'a');
    expect(await store.get('u1', 'a')).toBeNull();
    expect(await store.get('u1', 'b')).not.toBeNull();
  });

  it('serialises updates: two read-modify-writes in flight both land', async () => {
    const store = createSavedStore(memoryPort());
    await store.put(record('u1', 'a', 1));
    await Promise.all([
      store.update('u1', 'a', (r) => ({ ...r, weather: { ...r.weather, d1: { fetchedAt: 1, lat: 1, lng: 2, payload: {} } } })),
      store.update('u1', 'a', (r) => ({ ...r, weather: { ...r.weather, d2: { fetchedAt: 2, lat: 3, lng: 4, payload: {} } } })),
      store.update('u1', 'a', (r) => ({ ...r, savedAt: 99 })),
    ]);
    const after = await store.get('u1', 'a');
    expect(Object.keys(after!.weather).sort()).toEqual(['d1', 'd2']);
    expect(after!.savedAt).toBe(99);
  });

  it('an update of a trip that is not saved creates nothing', async () => {
    const port = memoryPort();
    const store = createSavedStore(port);
    expect(await store.update('u1', 'nope', (r) => r)).toBeNull();
    expect(port.rows.size).toBe(0);
  });

  it('a failing write does not block the next one', async () => {
    const port = memoryPort();
    const put = vi.spyOn(port, 'put').mockRejectedValueOnce(new Error('quota'));
    const store = createSavedStore(port);
    await expect(store.put(record('u1', 'a', 1))).rejects.toThrow('quota');
    await store.put(record('u1', 'b', 2));
    expect(put).toHaveBeenCalledTimes(2);
    expect(port.rows.has('u1/b')).toBe(true);
  });
});

describe('database versions', () => {
  it('has one upgrade step per version: v1 creates the saved store, v2 the outbox with its index on the account, v3 the document stores', () => {
    expect(DB_VERSION).toBe(UPGRADES.length);
    expect(DB_VERSION).toBe(3);
    const created: Array<[string, unknown]> = [];
    const indexes: Array<[string, string, unknown]> = [];
    const db = {
      createObjectStore: (name: string, options: unknown) => {
        created.push([name, options]);
        return { createIndex: (index: string, keyPath: string) => void indexes.push([name, index, keyPath]) };
      },
    } as unknown as IDBDatabase;
    upgradeDb(db, 0);
    expect(created).toEqual([
      [SAVED_STORE, { keyPath: 'key' }],
      [OUTBOX_STORE, { keyPath: 'id' }],
      [DOCS_STORE, { keyPath: 'key' }],
      [DOC_BLOBS_STORE, { keyPath: 'key' }],
    ]);
    expect(indexes).toEqual([[OUTBOX_STORE, OUTBOX_SUB_INDEX, 'sub']]);
  });

  it('upgrading a v1 database adds the outbox and the document stores and leaves the saved store alone (the saved trip is kept)', () => {
    const created: string[] = [];
    const db = {
      createObjectStore: (name: string) => {
        created.push(name);
        return { createIndex: () => undefined };
      },
    } as unknown as IDBDatabase;
    upgradeDb(db, 1);
    expect(created).toEqual([OUTBOX_STORE, DOCS_STORE, DOC_BLOBS_STORE]);
  });

  it('upgrading a v2 database adds only the document stores: the saved trip and the outbox are kept (WP-19)', () => {
    const created: string[] = [];
    const db = { createObjectStore: (name: string) => void created.push(name) } as unknown as IDBDatabase;
    upgradeDb(db, 2);
    expect(created).toEqual([DOCS_STORE, DOC_BLOBS_STORE]);
  });

  it('runs only the steps a stored version still needs', () => {
    const created: string[] = [];
    const db = { createObjectStore: (name: string) => void created.push(name) } as unknown as IDBDatabase;
    upgradeDb(db, DB_VERSION); // already current: nothing to do
    expect(created).toEqual([]);
  });

  it('the database name matches the one sign-out deletes', () => {
    expect(DB_NAME).toBe(OFFLINE_DB_NAME);
  });

  it('IndexedDB missing: every call rejects with a typed error instead of throwing into the page', async () => {
    const port = createIdbPort(undefined);
    await expect(port.getAll()).rejects.toMatchObject({ name: 'SavedStoreError', kind: 'unavailable' });
  });

  it('IndexedDB that refuses to open reads as unavailable', async () => {
    const factory = { open: () => { throw new DOMException('denied', 'SecurityError'); } } as unknown as IDBFactory;
    await expect(createIdbPort(factory).getAll()).rejects.toMatchObject({ kind: 'unavailable' });
  });
});

describe('sign-out', () => {
  it('clearUserStorage deletes the saved-trip database', () => {
    const deleteDatabase = vi.fn();
    vi.stubGlobal('indexedDB', { deleteDatabase });
    clearUserStorage();
    expect(deleteDatabase).toHaveBeenCalledWith(OFFLINE_DB_NAME);
    vi.unstubAllGlobals();
  });

  it('a browser without IndexedDB, or one that throws, signs out without an error', () => {
    vi.stubGlobal('indexedDB', { deleteDatabase: () => { throw new DOMException('blocked', 'SecurityError'); } });
    expect(() => clearUserStorage()).not.toThrow();
    vi.unstubAllGlobals();
    expect(() => clearUserStorage()).not.toThrow();
  });
});
