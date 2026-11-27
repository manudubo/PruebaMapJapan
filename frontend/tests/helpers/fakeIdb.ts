/**
 * A small in-memory IndexedDB for the tests of the trip documents (WP-19): databases with a version, object stores with a
 * key path, one transaction over one or several stores, `getAll` with a string key range. Just what modules/offlineTrip/store.ts
 * and modules/tripDocs/store.ts use, so the real code (the opener, the upgrade steps, the transactions) runs against it.
 * It records which stores each transaction touched (`touched`) and can fail the next write with a named error.
 */
interface StoreData {
  keyPath: string;
  rows: Map<unknown, unknown>;
}
interface DbData {
  version: number;
  stores: Map<string, StoreData>;
}

export interface FakeIdb {
  factory: IDBFactory;
  dbs: Map<string, DbData>;
  /** Names of the stores of each transaction, in order. */
  touched: string[][];
  /** The next readwrite transaction aborts with an error of this name (QuotaExceededError, ...). */
  failNextWrite(name: string): void;
  /** Writes that carry a Blob abort with no reason (the Linux WebKit build and some older iOS); an ArrayBuffer is kept. */
  rejectBlobs(on: boolean): void;
  /** Make a database of this version already exist (what an installed phone has), with rows per store. */
  seed(name: string, version: number, stores: Record<string, { keyPath: string; rows?: unknown[] }>): void;
  /** How many times a database was deleted. */
  deleted: string[];
}

const request = <T>(result: T): IDBRequest<T> => ({ result }) as unknown as IDBRequest<T>;

export function createFakeIdb(): FakeIdb {
  const dbs = new Map<string, DbData>();
  const touched: string[][] = [];
  const deleted: string[] = [];
  let failing: string | null = null;
  let blobsRejected = false;

  const makeTx = (data: DbData, names: string[], mode: IDBTransactionMode): IDBTransaction => {
    touched.push(names);
    let failure: DOMException | null = null;
    let blobFailure = false;
    if (mode === 'readwrite' && failing) {
      failure = new DOMException('no room', failing);
      failing = null;
    }
    const tx = { oncomplete: null, onerror: null, onabort: null, error: null } as Record<string, unknown>;
    const writes: Array<() => void> = [];
    tx['objectStore'] = (name: string): IDBObjectStore => {
      const store = data.stores.get(name);
      if (!store || !names.includes(name)) throw new DOMException('not in this transaction', 'NotFoundError');
      return {
        put: (value: Record<string, unknown>) => {
          if (blobsRejected && value['blob'] instanceof Blob) blobFailure = true;
          writes.push(() => { store.rows.set(value[store.keyPath], structuredCloneKeepBlob(value)); }); return request(undefined);
        },
        get: (key: unknown) => request(store.rows.get(key)),
        getAll: (range?: { lower: string; upper: string }) =>
          request([...store.rows.entries()].filter(([k]) => !range || (String(k) >= range.lower && String(k) <= range.upper)).map(([, v]) => v)),
        delete: (key: unknown) => { writes.push(() => { store.rows.delete(key); }); return request(undefined); },
      } as unknown as IDBObjectStore;
    };
    tx['abort'] = () => undefined;
    setTimeout(() => {
      if (failure || blobFailure) {
        tx['error'] = failure; // null for a refused Blob: the browser gives no reason
        (tx['onabort'] as (() => void) | null)?.();
        return;
      }
      for (const w of writes) w(); // a transaction either writes all of it or none
      (tx['oncomplete'] as (() => void) | null)?.();
    }, 0);
    return tx as unknown as IDBTransaction;
  };

  const factory = {
    open(name: string, version: number): IDBOpenDBRequest {
      const req = { result: undefined, error: null } as Record<string, unknown>;
      queueMicrotask(() => {
        let data = dbs.get(name);
        const oldVersion = data?.version ?? 0;
        if (!data) {
          data = { version: 0, stores: new Map() };
          dbs.set(name, data);
        }
        const target = data;
        const db = {
          createObjectStore: (storeName: string, options: { keyPath: string }) => {
            target.stores.set(storeName, { keyPath: options.keyPath, rows: new Map() });
            return { createIndex: () => undefined };
          },
          transaction: (names: string | string[], mode: IDBTransactionMode) => makeTx(target, ([] as string[]).concat(names), mode),
          close: () => undefined,
          onversionchange: null,
          onclose: null,
        };
        req['result'] = db;
        if (oldVersion < version) {
          target.version = version;
          (req['onupgradeneeded'] as ((e: unknown) => void) | undefined)?.({ oldVersion });
        }
        (req['onsuccess'] as (() => void) | undefined)?.();
      });
      return req as unknown as IDBOpenDBRequest;
    },
    deleteDatabase(name: string): IDBOpenDBRequest {
      dbs.delete(name);
      deleted.push(name);
      return request(undefined) as unknown as IDBOpenDBRequest;
    },
  } as unknown as IDBFactory;

  return {
    factory,
    dbs,
    touched,
    deleted,
    failNextWrite: (name) => { failing = name; },
    rejectBlobs: (on) => { blobsRejected = on; },
    seed(name, version, stores) {
      const data: DbData = { version, stores: new Map() };
      for (const [storeName, spec] of Object.entries(stores)) {
        const rows = new Map<unknown, unknown>();
        for (const row of spec.rows ?? []) rows.set((row as Record<string, unknown>)[spec.keyPath], row);
        data.stores.set(storeName, { keyPath: spec.keyPath, rows });
      }
      dbs.set(name, data);
    },
  };
}

/** A copy that keeps Blobs as they are (structuredClone of a Blob is not available in every test environment). */
function structuredCloneKeepBlob(value: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) out[k] = v instanceof Blob || v instanceof ArrayBuffer ? v : typeof v === 'object' && v !== null ? JSON.parse(JSON.stringify(v)) : v;
  return out;
}

/** `IDBKeyRange` for jsdom: only `bound` on string keys, which is all the document store uses. */
export function stubKeyRange(): void {
  (globalThis as Record<string, unknown>)['IDBKeyRange'] = { bound: (lower: string, upper: string) => ({ lower, upper }) };
}
