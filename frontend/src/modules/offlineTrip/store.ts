/**
 * The trip saved on this phone ("Save for the trip", WP-10): one IndexedDB database, versioned, read and written by
 * the page only. The service worker never sees it (it never sees the API or a token either).
 *
 * Database `travelmap-offline` (deleted on sign-out by auth/clientState.ts):
 *   v1  store `saved`   keyPath `key` = `<keycloak sub>/<tripId>`   one SavedTrip per saved trip
 *   v2  store `outbox`  keyPath `id`, index `sub`  (WP-11)          pending changes: modules/changeQueue/outbox.ts
 *   v3  stores `documents` (metadata) and `docblobs` (the bytes), keyPath `key` = `<sub>/<tripId>/<docId>` (WP-19)
 *       the person's own tickets, QR codes and PDFs, only on this phone: modules/tripDocs/store.ts
 *
 * Rules, all pinned by tests/offline-trip-store.test.ts:
 * - One owner at a time: `put` for a subject first drops every other subject's records, so a user switch on a shared
 *   browser can never read or keep the previous user's trip (same rule as modules/tripCache.ts).
 * - At most MAX_SAVED trips per owner; saving another one drops the oldest by `savedAt`.
 * - A record that fails `isSavedTrip` (older shape, hand-edited, half written) reads as "no copy", never as a crash.
 * - Storage missing, blocked or full: every call rejects with a SavedStoreError the caller turns into a sentence.
 * - Nothing here stores a token or anything the page does not already show.
 */
import type { ApiTrip } from '@/types';
import type { BudgetRate } from '@/modules/budgetSummary';

/**
 * Same string as OFFLINE_DB_NAME in auth/clientState.ts, which deletes the database on sign-out. Not imported on purpose:
 * clientState is in every page's entry, and a module shared with this lazy one would be split into a chunk of its own that
 * every page then fetches. tests/offline-trip-store.test.ts pins that the two are equal.
 */
export const DB_NAME = 'travelmap-offline';
export const MAX_SAVED = 5;
export const SAVED_STORE = 'saved';
/** Shape of a SavedTrip; bump when the shape changes and migrate in `readSaved`. */
export const SAVED_RECORD_VERSION = 1;

/** A stored forecast: the raw Open-Meteo answer for one destination, with the moment it was fetched. */
export interface SavedForecast {
  fetchedAt: number;
  /** Rounded like the request (modules/tripWeather.ts cacheKeyFor): the entry is for these coordinates. */
  lat: number;
  lng: number;
  payload: unknown;
}

export interface SavedTrip {
  /** `<sub>/<tripId>` */
  key: string;
  sub: string;
  tripId: string;
  v: typeof SAVED_RECORD_VERSION;
  /** epoch ms: when this copy last matched the server (the Save tap, or a later refresh while online). */
  savedAt: number;
  /** epoch ms of the person's own Save tap; never moved by a background refresh. */
  savedByUser: number;
  trip: ApiTrip;
  /** The trip's currency and exchange rates; null when the account may not read them (not the owner) or the call failed. */
  budget: { baseCurrency: string | null; rates: BudgetRate[]; fetchedAt: number } | null;
  /** Forecast per destination id. */
  weather: Record<string, SavedForecast>;
  /** What the worker stored for a cold start (null: the worker was not available when saving). */
  files: { count: number; bytes: number; cachedAt: number } | null;
  /** Size of the data above as JSON, in bytes (the page files are in `files`). */
  dataBytes: number;
}

export type SavedErrorKind = 'unavailable' | 'quota' | 'failed';

export class SavedStoreError extends Error {
  constructor(readonly kind: SavedErrorKind, message: string) {
    super(message);
    this.name = 'SavedStoreError';
  }
}

/** The storage seam: IndexedDB in the browser, a map in tests. */
export interface SavedPort {
  getAll(): Promise<unknown[]>;
  put(record: SavedTrip): Promise<void>;
  remove(keys: string[]): Promise<void>;
}

export function isSavedTrip(value: unknown): value is SavedTrip {
  if (typeof value !== 'object' || value === null) return false;
  const r = value as Partial<SavedTrip>;
  const trip = r.trip as { id?: unknown } | undefined;
  return (
    typeof r.key === 'string' &&
    typeof r.sub === 'string' && r.sub !== '' &&
    typeof r.tripId === 'string' &&
    r.v === SAVED_RECORD_VERSION &&
    typeof r.savedAt === 'number' && Number.isFinite(r.savedAt) &&
    typeof r.savedByUser === 'number' && Number.isFinite(r.savedByUser) &&
    typeof trip === 'object' && trip !== null && String(trip.id) === r.tripId &&
    typeof r.weather === 'object' && r.weather !== null &&
    typeof r.dataBytes === 'number'
  );
}

export interface SavedStore {
  get(sub: string, tripId: string): Promise<SavedTrip | null>;
  /** For a page that cannot tell who is signed in (offline): answers only when the stored copies have a single owner. */
  getStored(tripId: string): Promise<SavedTrip | null>;
  /** Every saved trip of the single stored owner (empty when there are none or the owners differ). */
  listStored(): Promise<SavedTrip[]>;
  put(record: SavedTrip): Promise<void>;
  /**
   * Read-modify-write of one record, queued behind every other write of this store so two updates (a background refresh
   * and a forecast arriving at the same time) never overwrite each other. `change` returns the new record, or null to
   * leave it as it is. Resolves with what was written (null: no such record, or no change).
   */
  update(sub: string, tripId: string, change: (current: SavedTrip) => SavedTrip | null): Promise<SavedTrip | null>;
  remove(sub: string, tripId: string): Promise<void>;
}

export function createSavedStore(port: SavedPort, max: number = MAX_SAVED): SavedStore {
  const readAll = async (): Promise<SavedTrip[]> => (await port.getAll()).filter(isSavedTrip);
  // Writes run one after the other; a failed one does not block the next.
  let queue: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(job: () => Promise<T>): Promise<T> => {
    const run = queue.then(job);
    queue = run.catch(() => undefined);
    return run;
  };
  return {
    async get(sub, tripId) {
      if (!sub) return null;
      return (await readAll()).find((r) => r.sub === sub && r.tripId === tripId) ?? null;
    },
    async getStored(tripId) {
      const all = await readAll();
      if (new Set(all.map((r) => r.sub)).size !== 1) return null;
      return all.find((r) => r.tripId === tripId) ?? null;
    },
    async listStored() {
      const all = await readAll();
      if (new Set(all.map((r) => r.sub)).size !== 1) return [];
      return all.sort((a, b) => b.savedAt - a.savedAt);
    },
    put: (record) =>
      enqueue(async () => {
        const all = await readAll();
        const foreign = all.filter((r) => r.sub !== record.sub).map((r) => r.key);
        const own = all.filter((r) => r.sub === record.sub && r.key !== record.key).sort((a, b) => b.savedAt - a.savedAt);
        const excess = own.slice(Math.max(0, max - 1)).map((r) => r.key);
        await port.put(record);
        const drop = [...foreign, ...excess];
        if (drop.length > 0) await port.remove(drop);
      }),
    update: (sub, tripId, change) =>
      enqueue(async () => {
        const current = (await readAll()).find((r) => r.sub === sub && r.tripId === tripId);
        const next = current ? change(current) : null;
        if (!next) return null;
        await port.put(next);
        return next;
      }),
    remove: (sub, tripId) => enqueue(() => port.remove([`${sub}/${tripId}`])),
  };
}

// ---------------------------------------------------------------------------
// IndexedDB
// ---------------------------------------------------------------------------

/**
 * One function per version, applied in order from the stored version up to the current one inside the single
 * `versionchange` transaction, so a database is never left half upgraded. To add a version: append one entry; the
 * database version is `UPGRADES.length`. Never edit an entry that shipped: an installed browser already ran it.
 *   v1  `saved`: one SavedTrip per saved trip (WP-10)
 *   v2  `outbox`: the changes made on the phone that are not yet on the server, keyPath `id` (the Idempotency-Key), an index
 *       on `sub` (the account). WP-11, modules/changeQueue/outbox.ts. An existing v1 database keeps `saved` untouched.
 *   v3  `documents` + `docblobs`: files the person attached to a trip on this phone (WP-19, modules/tripDocs/). The list reads
 *       only `documents` (small records); the bytes are read from `docblobs` one file at a time. A v1 or v2 database keeps
 *       `saved` and `outbox` untouched.
 */
export const OUTBOX_STORE = 'outbox';
export const OUTBOX_SUB_INDEX = 'sub';
export const DOCS_STORE = 'documents';
export const DOC_BLOBS_STORE = 'docblobs';

export const UPGRADES: ReadonlyArray<(db: IDBDatabase) => void> = [
  (db) => { db.createObjectStore(SAVED_STORE, { keyPath: 'key' }); }, // v1
  (db) => { db.createObjectStore(OUTBOX_STORE, { keyPath: 'id' }).createIndex(OUTBOX_SUB_INDEX, 'sub'); }, // v2
  (db) => { db.createObjectStore(DOCS_STORE, { keyPath: 'key' }); db.createObjectStore(DOC_BLOBS_STORE, { keyPath: 'key' }); }, // v3
];

export const DB_VERSION = UPGRADES.length;

/** Run the upgrades a stored `oldVersion` still needs (0: a new database). Exported for the test. */
export function upgradeDb(db: IDBDatabase, oldVersion: number): void {
  for (let v = oldVersion; v < UPGRADES.length; v++) UPGRADES[v]!(db);
}

export function toStoreError(err: unknown): SavedStoreError {
  const name = (err as { name?: unknown } | null)?.name;
  if (name === 'QuotaExceededError') return new SavedStoreError('quota', 'storage is full');
  const message = err instanceof Error ? err.message : 'IndexedDB failed';
  return new SavedStoreError(/unavailable|blocked|denied|SecurityError/i.test(`${name} ${message}`) ? 'unavailable' : 'failed', message);
}

/** The shared connection to the database: one per factory, reopened after a failure, a version change or a sign-out deletion. */
export interface DbOpener {
  open(): Promise<IDBDatabase>;
  /** Forget the connection (the next call opens a new one). */
  reset(): void;
  /**
   * Called when the connection went away under the page: the browser closed it (storage cleared by the user or the system) or
   * another tab, or a deletion of the database, asked it to close. The next call opens a new one; `createdFresh()` then says
   * whether that was a new, empty database.
   */
  onDropped(listener: () => void): void;
  /** The last open found no database and made a new one (a first visit, or the browser deleted ours). */
  createdFresh(): boolean;
}

export function createDbOpener(factory: IDBFactory | undefined = typeof indexedDB === 'undefined' ? undefined : indexedDB): DbOpener {
  let opened: Promise<IDBDatabase> | null = null;
  const dropped: Array<() => void> = [];
  let fresh = false;
  const open = (): Promise<IDBDatabase> => {
    opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      if (!factory) return reject(new SavedStoreError('unavailable', 'IndexedDB unavailable'));
      let req: IDBOpenDBRequest;
      fresh = false;
      try {
        req = factory.open(DB_NAME, DB_VERSION);
      } catch (err) {
        return reject(toStoreError(err));
      }
      req.onupgradeneeded = (event) => {
        fresh = event.oldVersion === 0;
        upgradeDb(req.result, event.oldVersion);
      };
      req.onsuccess = () => {
        const db = req.result;
        // Another tab upgrading, or the sign-out deleting the database, must not wait for this connection.
        db.onversionchange = () => { db.close(); opened = null; for (const listener of dropped) listener(); };
        // `close` (not a `close()` of ours) fires when the browser drops the database: storage cleared or evicted.
        db.onclose = () => { opened = null; for (const listener of dropped) listener(); };
        resolve(db);
      };
      req.onerror = () => reject(toStoreError(req.error));
      req.onblocked = () => reject(new SavedStoreError('unavailable', 'IndexedDB open blocked'));
    });
    // A failed open is retried on the next call instead of being remembered forever.
    opened.catch(() => { opened = null; });
    return opened;
  };
  return {
    open,
    reset: () => { opened = null; },
    onDropped: (listener) => { dropped.push(listener); },
    createdFresh: () => fresh,
  };
}

/** Run one transaction on `storeName`; rejects with a SavedStoreError (missing, blocked or full storage). */
export async function runInStore<T>(
  opener: DbOpener,
  storeName: string,
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | undefined> {
  const db = await opener.open();
  return new Promise<T | undefined>((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(storeName, mode);
    } catch (err) {
      opener.reset(); // a closed connection (versionchange): reopen next time
      return reject(toStoreError(err));
    }
    let req: IDBRequest<T> | void;
    try {
      req = work(tx.objectStore(storeName));
    } catch (err) {
      return reject(toStoreError(err));
    }
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(toStoreError(tx.error));
    tx.onabort = () => reject(toStoreError(tx.error));
  });
}

/** IndexedDB-backed port. Rejects with a SavedStoreError when IndexedDB is missing, blocked or full. */
export function createIdbPort(
  factory: IDBFactory | undefined = typeof indexedDB === 'undefined' ? undefined : indexedDB,
  opener: DbOpener = createDbOpener(factory),
): SavedPort {
  const run = <T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | void) =>
    runInStore(opener, SAVED_STORE, mode, work);
  return {
    async getAll() {
      const rows = await run<unknown[]>('readonly', (s) => s.getAll());
      return Array.isArray(rows) ? rows : [];
    },
    async put(record) {
      await run('readwrite', (s) => s.put(record));
    },
    async remove(keys) {
      await run('readwrite', (s) => { for (const k of keys) s.delete(k); });
    },
  };
}

let sharedOpener: DbOpener | null = null;

/** The app-wide connection (lazy: nothing touches IndexedDB until a caller asks). The saved trips and the outbox share it. */
export function appDbOpener(): DbOpener {
  sharedOpener ??= createDbOpener();
  return sharedOpener;
}

let shared: SavedStore | null = null;

/** The app-wide store (lazy: nothing touches IndexedDB until a caller asks). */
export function savedStore(): SavedStore {
  shared ??= createSavedStore(createIdbPort(undefined, appDbOpener()));
  return shared;
}

/** Test hook. */
export function resetSavedStore(): void {
  shared = null;
  sharedOpener = null;
}
