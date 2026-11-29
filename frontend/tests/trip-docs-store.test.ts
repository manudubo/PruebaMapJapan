// WP-19: the documents kept only on this device. The store rules (caps in plain bytes, one owner at a time, types, a failed
// write that never leaves half a file), the database step v3 on top of a v2 phone, and that "Remove saved copy" and the
// account are separate things. The real stores run against tests/helpers/fakeIdb.ts.
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createDocsStore,
  createIdbDocsPort,
  DocError,
  docKey,
  isDocMeta,
  kindOf,
  labelOf,
  MAX_ACCOUNT_BYTES,
  MAX_FILE_BYTES,
  MAX_LABEL,
  MAX_TRIP_BYTES,
  mimeOf,
  usageOf,
  type DocMeta,
  type DocsPort,
} from '@/modules/tripDocs/store';
import { COUNT_KEY_PREFIX } from '@/modules/tripDocs/controller';
import {
  createDbOpener,
  createIdbPort,
  createSavedStore,
  DB_NAME,
  DB_VERSION,
  DOCS_STORE,
  DOC_BLOBS_STORE,
  OUTBOX_STORE,
  SAVED_STORE,
} from '@/modules/offlineTrip/store';
import { DOCS_COUNT_KEY_PREFIX, OFFLINE_DB_NAME, USER_STORAGE_PREFIXES } from '@/auth/clientState';
import { createFakeIdb, stubKeyRange } from './helpers/fakeIdb';

const file = (name: string, type: string, size = 10): File => new File([new Uint8Array(size)], name, { type });

/** A port in memory, with the same contract as the IndexedDB one. */
function memoryPort(): DocsPort & { metas: Map<string, DocMeta>; blobs: Map<string, Blob> } {
  const metas = new Map<string, DocMeta>();
  const blobs = new Map<string, Blob>();
  return {
    metas,
    blobs,
    async listMeta(prefix) { return [...metas.values()].filter((m) => !prefix || m.key.startsWith(prefix)); },
    async getMeta(key) { return metas.get(key); },
    async put(meta, blob) { metas.set(meta.key, meta); blobs.set(meta.key, blob); },
    async putMeta(meta) { metas.set(meta.key, meta); },
    async getBlob(key) { return blobs.get(key) ?? null; },
    async remove(keys) { for (const k of keys) { metas.delete(k); blobs.delete(k); } },
  };
}

describe('what a document is', () => {
  it('keeps images and PDFs, by the browser type or, when it says nothing, by the extension', () => {
    expect(kindOf({ type: 'application/pdf', name: 'a.pdf' })).toBe('pdf');
    expect(kindOf({ type: 'image/png', name: 'a.png' })).toBe('image');
    expect(kindOf({ type: 'image/heic', name: 'IMG_1.HEIC' })).toBe('image');
    expect(kindOf({ type: '', name: 'ticket.PDF' })).toBe('pdf');
    expect(kindOf({ type: '', name: 'qr.jpeg' })).toBe('image');
    expect(mimeOf({ type: '', name: 'qr.jpeg' })).toBe('image/jpeg');
  });

  it('refuses everything else, an SVG included (it can carry script)', () => {
    expect(kindOf({ type: 'image/svg+xml', name: 'a.svg' })).toBeNull();
    expect(kindOf({ type: 'text/html', name: 'a.html' })).toBeNull();
    expect(kindOf({ type: 'video/mp4', name: 'a.mp4' })).toBeNull();
    expect(kindOf({ type: '', name: 'notes' })).toBeNull();
  });

  it('a label starts as the file name, without control characters, and is never longer than the cap', () => {
    expect(labelOf('  my\nticket\t.pdf ', 'x')).toBe('my ticket .pdf');
    expect(labelOf('', 'pdf')).toBe('pdf');
    expect(labelOf('a'.repeat(300), 'x')).toHaveLength(MAX_LABEL);
  });

  it('a record of another shape reads as "not a document"', () => {
    const ok: DocMeta = { key: 'u/t/1', v: 1, sub: 'u', tripId: 't', id: '1', label: 'a', kind: 'pdf', mime: 'application/pdf', size: 1, day: null, addedAt: 1 };
    expect(isDocMeta(ok)).toBe(true);
    expect(isDocMeta({ ...ok, kind: 'video' })).toBe(false);
    expect(isDocMeta({ ...ok, v: 2 })).toBe(false);
    expect(isDocMeta({ ...ok, sub: '' })).toBe(false);
    expect(isDocMeta(null)).toBe(false);
    expect(isDocMeta('x')).toBe(false);
  });
});

describe('the caps, in plain bytes, checked before anything is written', () => {
  it('says the numbers: 15 MB a file, 60 MB a trip, 100 MB an account', () => {
    expect(MAX_FILE_BYTES).toBe(15 * 1024 * 1024);
    expect(MAX_TRIP_BYTES).toBe(60 * 1024 * 1024);
    expect(MAX_ACCOUNT_BYTES).toBe(100 * 1024 * 1024);
  });

  it('refuses a file over the cap and an empty or unsupported one, and writes nothing', async () => {
    const port = memoryPort();
    const store = createDocsStore(port);
    const big = { name: 'big.pdf', type: 'application/pdf', size: MAX_FILE_BYTES + 1 } as unknown as File;
    await expect(store.add({ sub: 'u', tripId: 't', file: big })).rejects.toMatchObject({ kind: 'file' });
    await expect(store.add({ sub: 'u', tripId: 't', file: file('e.pdf', 'application/pdf', 0) })).rejects.toMatchObject({ kind: 'empty' });
    await expect(store.add({ sub: 'u', tripId: 't', file: file('a.docx', 'application/msword') })).rejects.toMatchObject({ kind: 'type' });
    expect(port.metas.size).toBe(0);
    expect(port.blobs.size).toBe(0);
  });

  it('a file of exactly the cap is accepted, and the trip cap and the account cap are separate checks', async () => {
    const port = memoryPort();
    const store = createDocsStore(port);
    const sized = (name: string, size: number): File => ({ name, type: 'application/pdf', size }) as unknown as File;
    await store.add({ sub: 'u', tripId: 't1', file: sized('a.pdf', MAX_FILE_BYTES) });
    await store.add({ sub: 'u', tripId: 't1', file: sized('b.pdf', MAX_FILE_BYTES) });
    await store.add({ sub: 'u', tripId: 't1', file: sized('c.pdf', MAX_FILE_BYTES) });
    await store.add({ sub: 'u', tripId: 't1', file: sized('d.pdf', MAX_FILE_BYTES) });
    await expect(store.add({ sub: 'u', tripId: 't1', file: sized('e.pdf', 1) })).rejects.toMatchObject({ kind: 'trip' });
    // Another trip still has room until the account is full: 60 MB + 40 MB.
    await store.add({ sub: 'u', tripId: 't2', file: sized('f.pdf', MAX_FILE_BYTES) });
    await store.add({ sub: 'u', tripId: 't2', file: sized('g.pdf', MAX_FILE_BYTES) });
    await store.add({ sub: 'u', tripId: 't2', file: sized('h.pdf', 10 * 1024 * 1024) });
    await expect(store.add({ sub: 'u', tripId: 't3', file: sized('i.pdf', 1) })).rejects.toMatchObject({ kind: 'account' });
    expect(usageOf(await store.listAccount('u')).bytes).toBe(MAX_ACCOUNT_BYTES);
  });
});

describe('adding, renaming, removing and bringing back', () => {
  it('stores the original bytes untouched, with a label from the file name, and lists only that trip', async () => {
    const port = memoryPort();
    const store = createDocsStore(port, () => 1000);
    const png = file('qr.png', 'image/png', 2048);
    const meta = await store.add({ sub: 'u', tripId: 't', file: png });
    expect(meta).toMatchObject({ sub: 'u', tripId: 't', label: 'qr.png', kind: 'image', mime: 'image/png', size: 2048, day: null, addedAt: 1000 });
    expect(meta.key).toBe(docKey('u', 't', meta.id));
    expect(await store.blob(meta.key)).toBe(png); // not re-encoded, not copied
    await store.add({ sub: 'u', tripId: 'other', file: file('x.pdf', 'application/pdf') });
    expect((await store.list('u', 't')).map((d) => d.label)).toEqual(['qr.png']);
    expect(await store.list('', 't')).toEqual([]);
  });

  it('a file whose type the browser left empty is stored with the type of its extension', async () => {
    const store = createDocsStore(memoryPort());
    const meta = await store.add({ sub: 'u', tripId: 't', file: file('ticket.pdf', '') });
    expect(meta.mime).toBe('application/pdf');
    expect((await store.blob(meta.key))?.type).toBe('application/pdf');
  });

  it('renames and tags a day without touching the bytes, and keeps the old label for an empty name', async () => {
    const port = memoryPort();
    const store = createDocsStore(port);
    const meta = await store.add({ sub: 'u', tripId: 't', file: file('a.pdf', 'application/pdf') });
    const bytes = port.blobs.get(meta.key);
    const next = await store.update(meta.key, { label: ' Flight NH 7 ', day: '2027-02-12' });
    expect(next).toMatchObject({ label: 'Flight NH 7', day: '2027-02-12' });
    expect(port.blobs.get(meta.key)).toBe(bytes);
    expect((await store.update(meta.key, { label: '   ', day: null }))).toMatchObject({ label: 'Flight NH 7', day: null });
    expect(await store.update('u/t/missing', { label: 'x' })).toBeNull();
  });

  it('remove takes the file and its bytes together, restore puts back the same key', async () => {
    const port = memoryPort();
    const store = createDocsStore(port);
    const meta = await store.add({ sub: 'u', tripId: 't', file: file('a.pdf', 'application/pdf', 5) });
    const blob = (await store.blob(meta.key))!;
    await store.remove(meta.key);
    expect(port.metas.size + port.blobs.size).toBe(0);
    await store.restore(meta, blob);
    expect((await store.list('u', 't')).map((d) => d.key)).toEqual([meta.key]);
    expect(await store.blob(meta.key)).toBe(blob);
  });

  it('restore checks the caps again, counting the document itself once', async () => {
    const store = createDocsStore(memoryPort());
    const sized = (name: string, size: number): File => ({ name, type: 'application/pdf', size }) as unknown as File;
    const a = await store.add({ sub: 'u', tripId: 't', file: sized('a.pdf', MAX_FILE_BYTES) });
    await store.remove(a.key);
    for (const n of ['b', 'c', 'd', 'e']) await store.add({ sub: 'u', tripId: 't', file: sized(`${n}.pdf`, MAX_FILE_BYTES) });
    await expect(store.restore(a, new Blob(['x']))).rejects.toMatchObject({ kind: 'trip' });
  });

  it('the first file of an account drops every other account\'s documents (one owner at a time)', async () => {
    const port = memoryPort();
    const store = createDocsStore(port);
    await store.add({ sub: 'alice', tripId: 't', file: file('a.pdf', 'application/pdf') });
    await store.add({ sub: 'bob', tripId: 't', file: file('b.pdf', 'application/pdf') });
    expect([...port.metas.values()].map((m) => m.sub)).toEqual(['bob']);
    expect(port.blobs.size).toBe(1);
    expect(await store.listAccount('alice')).toEqual([]);
  });

  it('a record of another shape in the store is ignored, never a crash', async () => {
    const port = memoryPort();
    port.metas.set('u/t/bad', { key: 'u/t/bad', sub: 'u' } as unknown as DocMeta);
    const store = createDocsStore(port);
    expect(await store.list('u', 't')).toEqual([]);
  });

  it('writes run one after the other: two adds at once both land', async () => {
    const store = createDocsStore(memoryPort());
    await Promise.all([
      store.add({ sub: 'u', tripId: 't', file: file('a.pdf', 'application/pdf') }),
      store.add({ sub: 'u', tripId: 't', file: file('b.pdf', 'application/pdf') }),
    ]);
    expect(await store.list('u', 't')).toHaveLength(2);
  });

  it('turns a full browser and an unreadable file into words the page can use', async () => {
    const quota = Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    const failing = { ...memoryPort(), put: async () => { throw quota; } } as DocsPort;
    await expect(createDocsStore(failing).add({ sub: 'u', tripId: 't', file: file('a.pdf', 'application/pdf') })).rejects.toMatchObject({ kind: 'quota' });
    const unreadable = { ...memoryPort(), put: async () => { throw Object.assign(new Error('x'), { name: 'NotReadableError' }); } } as DocsPort;
    await expect(createDocsStore(unreadable).add({ sub: 'u', tripId: 't', file: file('a.pdf', 'application/pdf') })).rejects.toBeInstanceOf(DocError);
    const gone = { ...memoryPort(), listMeta: async () => { throw Object.assign(new Error('IndexedDB blocked'), { name: 'SecurityError' }); } } as DocsPort;
    await expect(createDocsStore(gone).listAccount('u')).rejects.toMatchObject({ kind: 'unavailable' });
  });
});

describe('the IndexedDB port on the version 3 database', () => {
  beforeEach(() => stubKeyRange());

  it('a phone with a v2 database keeps the saved trip and the outbox and gets the two document stores', async () => {
    const idb = createFakeIdb();
    idb.seed(DB_NAME, 2, {
      [SAVED_STORE]: { keyPath: 'key', rows: [{ key: 'u/11', trip: { id: 11 } }] },
      [OUTBOX_STORE]: { keyPath: 'id', rows: [{ id: 'change-1', sub: 'u' }] },
    });
    const opener = createDbOpener(idb.factory);
    await opener.open();
    expect(DB_VERSION).toBe(3);
    expect(idb.dbs.get(DB_NAME)?.version).toBe(3);
    const stores = idb.dbs.get(DB_NAME)!.stores;
    expect([...stores.keys()].sort()).toEqual([DOC_BLOBS_STORE, DOCS_STORE, OUTBOX_STORE, SAVED_STORE].sort());
    expect(stores.get(SAVED_STORE)!.rows.size).toBe(1);
    expect(stores.get(OUTBOX_STORE)!.rows.size).toBe(1);
    expect(opener.createdFresh()).toBe(false); // an upgrade is not a new database: nothing was lost
    // And the page can use the saved trip as before.
    const saved = createIdbPort(idb.factory, opener);
    expect(await saved.getAll()).toHaveLength(1);
  });

  it('a new phone gets all four stores and says the database is fresh', async () => {
    const idb = createFakeIdb();
    const opener = createDbOpener(idb.factory);
    await opener.open();
    expect([...idb.dbs.get(DB_NAME)!.stores.keys()]).toEqual([SAVED_STORE, OUTBOX_STORE, DOCS_STORE, DOC_BLOBS_STORE]);
    expect(opener.createdFresh()).toBe(true);
  });

  it('a file goes in with its details and its bytes in ONE transaction, and a failed write leaves nothing', async () => {
    const idb = createFakeIdb();
    const opener = createDbOpener(idb.factory);
    const store = createDocsStore(createIdbDocsPort(opener));
    const pdf = file('a.pdf', 'application/pdf', 64);
    const meta = await store.add({ sub: 'u', tripId: '11', file: pdf });
    expect(idb.touched.some((t) => t.length === 2 && t.includes(DOCS_STORE) && t.includes(DOC_BLOBS_STORE))).toBe(true);
    // The list reads the small records only: no transaction of the listing touches the bytes.
    idb.touched.length = 0;
    expect((await store.list('u', '11')).map((d) => d.key)).toEqual([meta.key]);
    expect(idb.touched.every((t) => t.length === 1 && t[0] === DOCS_STORE)).toBe(true);
    expect((await store.blob(meta.key))?.size).toBe(64);

    idb.failNextWrite('QuotaExceededError');
    await expect(store.add({ sub: 'u', tripId: '11', file: file('b.pdf', 'application/pdf') })).rejects.toMatchObject({ kind: 'quota' });
    expect(await store.list('u', '11')).toHaveLength(1);
    expect(idb.dbs.get(DB_NAME)!.stores.get(DOC_BLOBS_STORE)!.rows.size).toBe(1);

    await store.remove(meta.key);
    expect(idb.dbs.get(DB_NAME)!.stores.get(DOCS_STORE)!.rows.size).toBe(0);
    expect(idb.dbs.get(DB_NAME)!.stores.get(DOC_BLOBS_STORE)!.rows.size).toBe(0);
  });

  it('an engine that refuses a Blob in IndexedDB still keeps the file, as an ArrayBuffer, and reads it back as a Blob', async () => {
    const idb = createFakeIdb();
    idb.rejectBlobs(true);
    const store = createDocsStore(createIdbDocsPort(createDbOpener(idb.factory)));
    const pdf = file('a.pdf', 'application/pdf', 32);
    const meta = await store.add({ sub: 'u', tripId: '11', file: pdf });
    const row = idb.dbs.get(DB_NAME)!.stores.get(DOC_BLOBS_STORE)!.rows.get(meta.key) as { buffer?: ArrayBuffer; blob?: Blob; type?: string };
    expect(row.blob).toBeUndefined();
    expect(row.buffer?.byteLength).toBe(32);
    const back = await store.blob(meta.key);
    expect(back).toBeInstanceOf(Blob);
    expect(back?.size).toBe(32);
    expect(back?.type).toBe('application/pdf');
    expect(await store.list('u', '11')).toHaveLength(1); // details and bytes landed together
  });

  it('a full browser is NOT retried as an ArrayBuffer', async () => {
    const idb = createFakeIdb();
    const store = createDocsStore(createIdbDocsPort(createDbOpener(idb.factory)));
    idb.failNextWrite('QuotaExceededError');
    await expect(store.add({ sub: 'u', tripId: '11', file: file('a.pdf', 'application/pdf') })).rejects.toMatchObject({ kind: 'quota' });
    expect(idb.touched.filter((t) => t.length === 2)).toHaveLength(1);
  });

  it('"Remove saved copy" (WP-10) touches only the saved store: the documents stay', async () => {
    const idb = createFakeIdb();
    const opener = createDbOpener(idb.factory);
    const docs = createDocsStore(createIdbDocsPort(opener));
    await docs.add({ sub: 'u', tripId: '11', file: file('a.pdf', 'application/pdf') });
    const saved = createSavedStore(createIdbPort(idb.factory, opener));
    idb.touched.length = 0;
    await saved.remove('u', '11'); // what the panel's Remove button calls
    expect(idb.touched.flat().every((name) => name === SAVED_STORE)).toBe(true);
    expect(await docs.list('u', '11')).toHaveLength(1);
  });
});

describe('what sign-out, an account deletion and a 401 do to the documents', () => {
  it('they live in the database a voluntary sign-out deletes, and its count is cleared with the other per-account keys', () => {
    expect(DB_NAME).toBe(OFFLINE_DB_NAME);
    expect(USER_STORAGE_PREFIXES.some((p) => DOCS_COUNT_KEY_PREFIX.startsWith(p))).toBe(true);
  });

  it('the lazy controller spells the count key like the entry does (it cannot import it: that would split a chunk)', () => {
    expect(COUNT_KEY_PREFIX).toBe(DOCS_COUNT_KEY_PREFIX);
  });
});
