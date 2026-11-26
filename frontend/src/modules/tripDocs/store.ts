/**
 * Trip documents (WP-19): the tickets, QR codes, PDFs and booking confirmations a person attaches to a trip, kept ONLY on this
 * phone. Nothing here is uploaded, synced, exported or logged; the file names and bytes never leave the browser.
 *
 * Storage: the database `travelmap-offline` (modules/offlineTrip/store.ts, step v3 of UPGRADES), two stores that share one key
 * `<sub>/<tripId>/<docId>`:
 *   `documents`  one small DocMeta per file (label, kind, size, day): the list reads only this store, never the bytes
 *   `docblobs`   `{ key, blob }`: the original bytes, read one file at a time when the person opens it. An engine that cannot
 *                keep a Blob in IndexedDB gets `{ key, buffer, type }` (the same bytes as an ArrayBuffer): both read back as a Blob
 * A put or a remove touches both in ONE transaction, so a file is never left half written. The database is deleted at a voluntary
 * sign-out and at an account deletion (auth/clientState.ts) and kept at a 401 (the same person on the same device).
 *
 * Rules, all pinned by tests/trip-docs-store.test.ts:
 * - Plain caps in bytes (15 MB a file, 60 MB a trip, 100 MB an account on this phone), checked before anything is written.
 * - One owner at a time: the first file of an account drops every other account's documents (same rule as the saved trip).
 * - Images are stored as they came (no re-encoding: a QR must stay scannable). SVG is refused (it can carry script).
 * - A record of another shape reads as "no document", never as a crash. Storage missing, blocked or full rejects with a
 *   DocError the caller turns into a sentence.
 */
import { appDbOpener, DOCS_STORE, DOC_BLOBS_STORE, SavedStoreError, toStoreError, type DbOpener } from '@/modules/offlineTrip/store';

export const MB = 1024 * 1024;
export const MAX_FILE_BYTES = 15 * MB;
export const MAX_TRIP_BYTES = 60 * MB;
export const MAX_ACCOUNT_BYTES = 100 * MB;
export const MAX_LABEL = 80;
export const DOC_RECORD_VERSION = 1;

export type DocKind = 'image' | 'pdf';

export interface DocMeta {
  /** `<sub>/<tripId>/<docId>` */
  key: string;
  v: typeof DOC_RECORD_VERSION;
  sub: string;
  tripId: string;
  id: string;
  /** What the person calls it; starts as the file name. */
  label: string;
  kind: DocKind;
  mime: string;
  /** Bytes of the original file. */
  size: number;
  /** A day of the trip, `YYYY-MM-DD`, or null. */
  day: string | null;
  addedAt: number;
}

export type DocErrorKind = 'type' | 'empty' | 'file' | 'trip' | 'account' | 'quota' | 'unavailable' | 'unreadable' | 'failed';

export class DocError extends Error {
  constructor(readonly kind: DocErrorKind, message: string = kind) {
    super(message);
    this.name = 'DocError';
  }
}

const EXT_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
  avif: 'image/avif',
  bmp: 'image/bmp',
};

/** The type of a picked file, from what the browser says or, when it says nothing (some pickers), from the extension. */
export function mimeOf(file: { type: string; name?: string }): string {
  const type = (file.type || '').trim().toLowerCase();
  if (type) return type;
  const ext = /\.([a-z0-9]+)$/i.exec(file.name ?? '')?.[1]?.toLowerCase();
  return (ext && EXT_MIME[ext]) || '';
}

/** `image` or `pdf` for a type we keep; null for anything else (a document, a video, an SVG, an unknown type). */
export function kindOf(file: { type: string; name?: string }): DocKind | null {
  const mime = mimeOf(file);
  if (mime === 'application/pdf') return 'pdf';
  if (mime.startsWith('image/') && mime !== 'image/svg+xml') return 'image';
  return null;
}

export function labelOf(name: string | undefined, fallback: string): string {
  const cleaned = (name ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return (cleaned || fallback).slice(0, MAX_LABEL);
}

export function isDocMeta(value: unknown): value is DocMeta {
  if (typeof value !== 'object' || value === null) return false;
  const r = value as Partial<DocMeta>;
  return (
    typeof r.key === 'string' &&
    r.v === DOC_RECORD_VERSION &&
    typeof r.sub === 'string' && r.sub !== '' &&
    typeof r.tripId === 'string' &&
    typeof r.id === 'string' && r.id !== '' &&
    typeof r.label === 'string' &&
    (r.kind === 'image' || r.kind === 'pdf') &&
    typeof r.mime === 'string' &&
    typeof r.size === 'number' && Number.isFinite(r.size) && r.size >= 0 &&
    (r.day === null || typeof r.day === 'string') &&
    typeof r.addedAt === 'number' && Number.isFinite(r.addedAt)
  );
}

export const docKey = (sub: string, tripId: string, id: string): string => `${sub}/${tripId}/${id}`;

/** The storage seam: IndexedDB in the browser, a map in tests. */
export interface DocsPort {
  /** Every metadata record (of one account when `prefix` is `<sub>/`). */
  listMeta(prefix?: string): Promise<unknown[]>;
  getMeta(key: string): Promise<unknown>;
  /** Metadata and bytes, in one transaction. */
  put(meta: DocMeta, blob: Blob): Promise<void>;
  putMeta(meta: DocMeta): Promise<void>;
  getBlob(key: string): Promise<Blob | null>;
  /** Metadata and bytes of each key, in one transaction. */
  remove(keys: string[]): Promise<void>;
}

export interface Usage {
  files: number;
  bytes: number;
}

export interface DocsStore {
  /** The documents of one trip of one account, oldest first. */
  list(sub: string, tripId: string): Promise<DocMeta[]>;
  /** Every document of the account on this phone (all trips): the list is read once, the page splits it. */
  listAccount(sub: string): Promise<DocMeta[]>;
  add(input: { sub: string; tripId: string; file: Blob & { name?: string }; label?: string; day?: string | null; now?: number }): Promise<DocMeta>;
  update(key: string, change: { label?: string; day?: string | null }): Promise<DocMeta | null>;
  blob(key: string): Promise<Blob | null>;
  remove(key: string): Promise<void>;
  /** Put a removed document back (the Undo): the same key, label and bytes. Caps are checked again. */
  restore(meta: DocMeta, blob: Blob): Promise<DocMeta>;
}

function newId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  return c?.randomUUID ? c.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

function toDocError(err: unknown): DocError {
  if (err instanceof DocError) return err;
  const name = (err as { name?: unknown } | null)?.name;
  if (name === 'NotReadableError' || name === 'NotFoundError') return new DocError('unreadable');
  if (err instanceof SavedStoreError) return new DocError(err.kind, err.message);
  const converted = toStoreError(err);
  return new DocError(converted.kind, converted.message);
}

const sum = (docs: readonly DocMeta[]): number => docs.reduce((n, d) => n + d.size, 0);

export function usageOf(docs: readonly DocMeta[]): Usage {
  return { files: docs.length, bytes: sum(docs) };
}

export function createDocsStore(port: DocsPort, now: () => number = Date.now): DocsStore {
  const readAll = async (prefix?: string): Promise<DocMeta[]> => {
    try {
      return (await port.listMeta(prefix)).filter(isDocMeta);
    } catch (err) {
      throw toDocError(err);
    }
  };
  // Writes run one after the other; a failed one does not block the next.
  let queue: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(job: () => Promise<T>): Promise<T> => {
    const run = queue.then(job).catch((err) => { throw toDocError(err); });
    queue = run.catch(() => undefined);
    return run;
  };

  /** The caps, against what the account already holds. `exceptKey`: a document being put back is not counted twice. */
  const checkCaps = (own: readonly DocMeta[], tripId: string, size: number, exceptKey?: string): void => {
    const others = own.filter((d) => d.key !== exceptKey);
    if (size > MAX_FILE_BYTES) throw new DocError('file');
    if (sum(others.filter((d) => d.tripId === tripId)) + size > MAX_TRIP_BYTES) throw new DocError('trip');
    if (sum(others) + size > MAX_ACCOUNT_BYTES) throw new DocError('account');
  };

  return {
    async list(sub, tripId) {
      if (!sub) return [];
      return (await readAll(`${sub}/`)).filter((d) => d.sub === sub && d.tripId === tripId).sort((a, b) => a.addedAt - b.addedAt);
    },
    async listAccount(sub) {
      if (!sub) return [];
      return (await readAll(`${sub}/`)).filter((d) => d.sub === sub).sort((a, b) => a.addedAt - b.addedAt);
    },
    add: ({ sub, tripId, file, label, day = null, now: at }) =>
      enqueue(async () => {
        if (!sub) throw new DocError('unavailable');
        const kind = kindOf(file as { type: string; name?: string });
        if (!kind) throw new DocError('type');
        if (file.size === 0) throw new DocError('empty');
        const all = await readAll();
        const own = all.filter((d) => d.sub === sub);
        checkCaps(own, tripId, file.size);
        const mime = mimeOf(file as { type: string; name?: string });
        const id = newId();
        const meta: DocMeta = {
          key: docKey(sub, tripId, id),
          v: DOC_RECORD_VERSION,
          sub,
          tripId,
          id,
          label: labelOf(label ?? (file as { name?: string }).name, kind),
          kind,
          mime,
          size: file.size,
          day,
          addedAt: at ?? now(),
        };
        // A file with no type is stored with the one the extension gave, so the viewer and the system open it correctly.
        const bytes = file.type === mime ? file : new Blob([file], { type: mime });
        // One owner at a time (like the saved trip): another account's documents make way for the first file of this one.
        const foreign = all.filter((d) => d.sub !== sub).map((d) => d.key);
        await port.put(meta, bytes);
        if (foreign.length > 0) await port.remove(foreign).catch(() => undefined); // the new file is saved either way
        return meta;
      }),
    update: (key, change) =>
      enqueue(async () => {
        const current = await port.getMeta(key);
        if (!isDocMeta(current)) return null;
        const next: DocMeta = {
          ...current,
          label: change.label !== undefined ? labelOf(change.label, current.label) : current.label,
          day: change.day !== undefined ? change.day : current.day,
        };
        await port.putMeta(next);
        return next;
      }),
    async blob(key) {
      try {
        return await port.getBlob(key);
      } catch (err) {
        throw toDocError(err);
      }
    },
    remove: (key) => enqueue(() => port.remove([key])),
    restore: (meta, blob) =>
      enqueue(async () => {
        const own = (await readAll()).filter((d) => d.sub === meta.sub);
        checkCaps(own, meta.tripId, meta.size, meta.key);
        await port.put(meta, blob);
        return meta;
      }),
  };
}

// ---------------------------------------------------------------------------
// IndexedDB
// ---------------------------------------------------------------------------

/** Run one transaction over both stores; rejects with a SavedStoreError (missing, blocked or full storage). */
async function inDocsTx<T>(
  opener: DbOpener,
  mode: IDBTransactionMode,
  stores: string[],
  work: (tx: IDBTransaction) => IDBRequest<T> | void,
): Promise<T | undefined> {
  const db = await opener.open();
  return new Promise<T | undefined>((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(stores, mode);
    } catch (err) {
      opener.reset(); // a closed connection (versionchange): reopen next time
      return reject(toStoreError(err));
    }
    let req: IDBRequest<T> | void;
    try {
      req = work(tx);
    } catch (err) {
      try { tx.abort(); } catch { /* already finished */ }
      return reject(toStoreError(err));
    }
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(toStoreError(tx.error));
    tx.onabort = () => reject(toStoreError(tx.error));
  });
}

/** The bytes of a Blob (FileReader: `Blob.arrayBuffer` is missing in older iOS). */
function readBuffer(blob: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('unreadable'));
    reader.readAsArrayBuffer(blob);
  });
}

/** IndexedDB-backed port on the app's shared connection. */
export function createIdbDocsPort(opener: DbOpener = appDbOpener()): DocsPort {
  const bound = (prefix: string): IDBKeyRange => IDBKeyRange.bound(prefix, `${prefix}￿`);
  return {
    async listMeta(prefix) {
      const rows = await inDocsTx<unknown[]>(opener, 'readonly', [DOCS_STORE], (tx) =>
        prefix ? tx.objectStore(DOCS_STORE).getAll(bound(prefix)) : tx.objectStore(DOCS_STORE).getAll(),
      );
      return Array.isArray(rows) ? rows : [];
    },
    getMeta: (key) => inDocsTx<unknown>(opener, 'readonly', [DOCS_STORE], (tx) => tx.objectStore(DOCS_STORE).get(key)),
    async put(meta, blob) {
      const write = (row: Record<string, unknown>): Promise<unknown> =>
        inDocsTx(opener, 'readwrite', [DOCS_STORE, DOC_BLOBS_STORE], (tx) => {
          tx.objectStore(DOC_BLOBS_STORE).put(row);
          tx.objectStore(DOCS_STORE).put(meta);
        });
      try {
        await write({ key: meta.key, blob });
      } catch (err) {
        // Some engines cannot keep a Blob in IndexedDB (an older iOS, the Linux WebKit build): the transaction aborts with no
        // reason. The same bytes as an ArrayBuffer always fit. A full browser or blocked storage is not retried.
        const kind = (err as { kind?: string } | null)?.kind;
        if (kind === 'quota' || kind === 'unavailable') throw err;
        await write({ key: meta.key, buffer: await readBuffer(blob), type: blob.type });
      }
    },
    async putMeta(meta) {
      await inDocsTx(opener, 'readwrite', [DOCS_STORE], (tx) => { tx.objectStore(DOCS_STORE).put(meta); });
    },
    async getBlob(key) {
      const row = await inDocsTx<{ blob?: unknown; buffer?: unknown; type?: unknown } | undefined>(opener, 'readonly', [DOC_BLOBS_STORE], (tx) => tx.objectStore(DOC_BLOBS_STORE).get(key));
      if (!row) return null;
      if (row.blob instanceof Blob) return row.blob;
      return row.buffer instanceof ArrayBuffer ? new Blob([row.buffer], { type: typeof row.type === 'string' ? row.type : '' }) : null;
    },
    async remove(keys) {
      await inDocsTx(opener, 'readwrite', [DOCS_STORE, DOC_BLOBS_STORE], (tx) => {
        for (const key of keys) {
          tx.objectStore(DOCS_STORE).delete(key);
          tx.objectStore(DOC_BLOBS_STORE).delete(key);
        }
      });
    },
  };
}

let shared: DocsStore | null = null;

/** The app-wide store (lazy: nothing touches IndexedDB until a caller asks). */
export function docsStore(): DocsStore {
  shared ??= createDocsStore(createIdbDocsPort());
  return shared;
}

/** Test hook. */
export function resetDocsStore(): void {
  shared = null;
}
