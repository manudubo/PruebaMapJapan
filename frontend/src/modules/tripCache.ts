/**
 * Offline copy of the last viewed trips (OFFLINE-02).
 *
 * Lives in the CLIENT (IndexedDB), never in the service worker: the API call carries a bearer
 * token and sw.js refuses every request that has an Authorization header, so the token and the
 * per-user response never reach the worker or its shared CacheStorage.
 *
 * Rules, all guarded by frontend/tests/trip-cache.test.ts:
 * - Records are keyed by Keycloak subject + trip id and at most MAX_TRIPS are kept (newest first).
 * - One owner at a time: saving for a different subject first drops every other subject's records,
 *   so a user switch on a shared browser can never read or keep the previous user's data.
 * - The copy is wiped on sign-out and when the session ends (401): see clearTripCache callers.
 * - Storage may be missing or throwing (private mode, blocked site data): every operation then
 *   degrades to "no copy" and never throws into the page.
 *
 * Only owner trips are stored. A shared (public) trip needs no sign-in and is not per-user data.
 */
import { intlLocale, locale as appLocale, t } from '@/i18n';
import type { ApiTrip } from '@/types';

export const MAX_TRIPS = 3;
const DB_NAME = 'travelmap-trip-cache';
const STORE_NAME = 'trips';

export interface TripRecord {
  /** `<sub>/<tripId>` */
  key: string;
  sub: string;
  tripId: string;
  /** epoch ms of the last successful network load */
  savedAt: number;
  trip: ApiTrip;
}

/** The storage seam: IndexedDB in the browser, an in-memory map in tests. */
export interface TripStore {
  getAll(): Promise<TripRecord[]>;
  put(record: TripRecord): Promise<void>;
  remove(keys: string[]): Promise<void>;
  clear(): Promise<void>;
}

export interface TripCache {
  save(sub: string, trip: ApiTrip): Promise<void>;
  /** The copy of this user's trip, or null. */
  load(sub: string, tripId: string): Promise<TripRecord | null>;
  /**
   * The copy for a page that cannot tell who is signed in (offline, the sign-in check failed).
   * Only answers when the stored copies belong to a single owner, which `save` guarantees.
   */
  loadStored(tripId: string): Promise<TripRecord | null>;
  /** Drop one trip (deleted or no longer accessible on the server). */
  forget(sub: string, tripId: string): Promise<void>;
  clear(): Promise<void>;
}

function isRecord(value: unknown): value is TripRecord {
  if (typeof value !== 'object' || value === null) return false;
  const r = value as Partial<TripRecord>;
  return (
    typeof r.key === 'string' &&
    typeof r.sub === 'string' && r.sub !== '' &&
    typeof r.tripId === 'string' &&
    typeof r.savedAt === 'number' && Number.isFinite(r.savedAt) &&
    typeof r.trip === 'object' && r.trip !== null &&
    (r.trip as { id?: unknown }).id === r.tripId
  );
}

export function createTripCache(store: TripStore, now: () => number = Date.now, max: number = MAX_TRIPS): TripCache {
  const readAll = async (): Promise<TripRecord[]> => (await store.getAll()).filter(isRecord);

  return {
    async save(sub, trip) {
      if (!sub || !trip?.id) return;
      try {
        const all = await readAll();
        const foreign = all.filter((r) => r.sub !== sub).map((r) => r.key);
        if (foreign.length > 0) await store.remove(foreign);
        const record: TripRecord = { key: `${sub}/${trip.id}`, sub, tripId: trip.id, savedAt: now(), trip };
        await store.put(record);
        const own = all.filter((r) => r.sub === sub && r.key !== record.key);
        own.sort((a, b) => b.savedAt - a.savedAt);
        const excess = own.slice(Math.max(0, max - 1)).map((r) => r.key);
        if (excess.length > 0) await store.remove(excess);
      } catch {
        // Storage unavailable or full: the page works without an offline copy.
      }
    },

    async load(sub, tripId) {
      if (!sub) return null;
      try {
        return (await readAll()).find((r) => r.sub === sub && r.tripId === tripId) ?? null;
      } catch {
        return null;
      }
    },

    async loadStored(tripId) {
      try {
        const all = await readAll();
        if (new Set(all.map((r) => r.sub)).size !== 1) return null;
        return all.find((r) => r.tripId === tripId) ?? null;
      } catch {
        return null;
      }
    },

    async forget(sub, tripId) {
      try {
        await store.remove([`${sub}/${tripId}`]);
      } catch {
        // nothing to forget
      }
    },

    async clear() {
      try {
        await store.clear();
      } catch {
        // nothing stored, or storage blocked
      }
    },
  };
}

/** IndexedDB-backed store. Rejects when IndexedDB is missing or blocked; the cache catches. */
export function createIdbStore(factory: IDBFactory | undefined = typeof indexedDB === 'undefined' ? undefined : indexedDB): TripStore {
  let opened: Promise<IDBDatabase> | null = null;
  const open = (): Promise<IDBDatabase> => {
    opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      if (!factory) return reject(new Error('IndexedDB unavailable'));
      let req: IDBOpenDBRequest;
      try {
        req = factory.open(DB_NAME, 1);
      } catch (err) {
        return reject(err instanceof Error ? err : new Error('IndexedDB open failed'));
      }
      req.onupgradeneeded = () => {
        req.result.createObjectStore(STORE_NAME, { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
      req.onblocked = () => reject(new Error('IndexedDB open blocked'));
    });
    // A failed open is retried on the next call instead of being remembered forever.
    opened.catch(() => { opened = null; });
    return opened;
  };

  const run = async (mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest | void): Promise<unknown> => {
    const db = await open();
    return new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      const req = work(tx.objectStore(STORE_NAME));
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
    });
  };

  return {
    async getAll() {
      const rows = await run('readonly', (s) => s.getAll());
      return Array.isArray(rows) ? (rows as TripRecord[]) : [];
    },
    async put(record) {
      await run('readwrite', (s) => s.put(record));
    },
    async remove(keys) {
      await run('readwrite', (s) => { for (const k of keys) s.delete(k); });
    },
    async clear() {
      await run('readwrite', (s) => s.clear());
    },
  };
}

let shared: TripCache | null = null;

/** The app-wide cache (lazy: nothing touches IndexedDB until a page asks). */
export function tripCache(): TripCache {
  shared ??= createTripCache(createIdbStore());
  return shared;
}

/** Wipe the offline copy. Safe to call anywhere (sign-out, session end); never throws. */
export function clearTripCache(): void {
  void tripCache().clear();
}

/** Text of the offline banner. Words only: the state is never carried by colour or a glyph. */
export function offlineBannerText(savedAt: number, locale?: string): string {
  const when = new Date(savedAt).toLocaleString(locale ?? (appLocale() === 'es' ? intlLocale() : undefined), { dateStyle: 'medium', timeStyle: 'short' });
  return t('tripPage.offline', { when });
}

/** True when a failed load is a connectivity/server problem (a copy is useful), not a verdict on access. */
export function isNetworkFailure(err: unknown): boolean {
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status === 'number') return status >= 500 || status === 0;
  return true; // fetch TypeError, token fetch failure, timeouts
}
