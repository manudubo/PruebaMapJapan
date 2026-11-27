// WP-19: the state of a trip's documents, with a fake store: what is asked of the browser and when, what is said when the
// browser removed the documents, and Undo.
import { describe, expect, it, vi } from 'vitest';
import { createDocsController, readCountMarker, writeCountMarker, type ControllerDeps } from '@/modules/tripDocs/controller';
import { createDocsStore, DocError, type DocMeta, type DocsPort } from '@/modules/tripDocs/store';

const file = (name: string, type = 'application/pdf', size = 10): File => new File([new Uint8Array(size)], name, { type });

function memoryPort(): DocsPort & { metas: Map<string, DocMeta> } {
  const metas = new Map<string, DocMeta>();
  const blobs = new Map<string, Blob>();
  return {
    metas,
    async listMeta(prefix) { return [...metas.values()].filter((m) => !prefix || m.key.startsWith(prefix)); },
    async getMeta(key) { return metas.get(key); },
    async put(meta, blob) { metas.set(meta.key, meta); blobs.set(meta.key, blob); },
    async putMeta(meta) { metas.set(meta.key, meta); },
    async getBlob(key) { return blobs.get(key) ?? null; },
    async remove(keys) { for (const k of keys) { metas.delete(k); blobs.delete(k); } },
  };
}

function setup(over: Partial<ControllerDeps> & { marker?: number } = {}) {
  const port = memoryPort();
  const store = createDocsStore(port);
  const written: number[] = [];
  const keep = vi.fn(async () => 'granted' as const);
  const kept = vi.fn(async () => 'denied' as const);
  const controller = createDocsController({
    store,
    sub: 'u',
    tripId: 't',
    keep,
    kept,
    readMarker: () => over.marker ?? 0,
    writeMarker: (_sub, n) => { written.push(n); },
    createdFresh: () => false,
    ...over,
  });
  return { port, store, controller, written, keep, kept };
}

describe('loading', () => {
  it('lists this trip, counts the account, and does NOT ask the browser for anything on load', async () => {
    const { controller, store, keep, kept } = setup();
    await store.add({ sub: 'u', tripId: 't', file: file('a.pdf') });
    await store.add({ sub: 'u', tripId: 'other', file: file('b.pdf') });
    await controller.load();
    const s = controller.snapshot();
    expect(s.status).toBe('ready');
    expect(s.docs.map((d) => d.label)).toEqual(['a.pdf']);
    expect(s.account.files).toBe(2);
    expect(s.trip.files).toBe(1);
    expect(keep).not.toHaveBeenCalled(); // never on load
    expect(kept).toHaveBeenCalledTimes(1); // only reads the state (no prompt) when there are documents
    expect(s.keep).toBe('denied');
  });

  it('with no documents it reads nothing about the browser at all', async () => {
    const { controller, kept } = setup();
    await controller.load();
    expect(kept).not.toHaveBeenCalled();
    expect(controller.snapshot().keep).toBe('unknown');
  });

  it('says "unavailable" when the browser cannot keep files, instead of showing an empty list', async () => {
    const port = { ...memoryPort(), listMeta: async () => { throw new DocError('unavailable'); } } as DocsPort;
    const controller = createDocsController({ store: createDocsStore(port), sub: 'u', tripId: 't', readMarker: () => 0, writeMarker: () => undefined });
    await controller.load();
    expect(controller.snapshot().status).toBe('unavailable');
  });
});

describe('the browser removed the documents', () => {
  it('a database created new while documents were known says so, once', async () => {
    const { controller } = setup({ marker: 3, createdFresh: () => true });
    await controller.load();
    expect(controller.snapshot().lost).toBe(3);
    controller.acknowledgeLost();
    expect(controller.snapshot().lost).toBe(0);
  });

  it('is not said when the database was not created new, or when nothing was known', async () => {
    const a = setup({ marker: 3, createdFresh: () => false });
    await a.controller.load();
    expect(a.controller.snapshot().lost).toBe(0);
    const b = setup({ marker: 0, createdFresh: () => true });
    await b.controller.load();
    expect(b.controller.snapshot().lost).toBe(0);
  });

  it('is not said when documents are still there', async () => {
    const { controller, store } = setup({ marker: 3, createdFresh: () => true });
    await store.add({ sub: 'u', tripId: 't', file: file('a.pdf') });
    await controller.load();
    expect(controller.snapshot().lost).toBe(0);
  });

  it('adding a document after that clears the message', async () => {
    const { controller } = setup({ marker: 2, createdFresh: () => true });
    await controller.load();
    await controller.add([file('a.pdf')]);
    expect(controller.snapshot().lost).toBe(0);
  });

  it('the database going away under an open page is noticed too', async () => {
    let drop: () => void = () => undefined;
    const { controller, store, port } = setup({ createdFresh: () => true, onDropped: (l) => { drop = l; } });
    await store.add({ sub: 'u', tripId: 't', file: file('a.pdf') });
    await controller.load();
    port.metas.clear();
    drop();
    await vi.waitFor(() => { expect(controller.snapshot().lost).toBe(1); });
    expect(controller.snapshot().docs).toEqual([]);
  });
});

describe('adding', () => {
  it('asks the browser to keep the storage once, right after the first document, and says what it answered', async () => {
    const { controller, keep } = setup();
    await controller.load();
    expect(keep).not.toHaveBeenCalled();
    const first = await controller.add([file('a.pdf')]);
    expect(first).toEqual([{ name: 'a.pdf', ok: true }]);
    expect(keep).toHaveBeenCalledTimes(1);
    expect(controller.snapshot().keep).toBe('granted');
    await controller.add([file('b.pdf')]);
    expect(keep).toHaveBeenCalledTimes(1); // not again in this page
  });

  it('does not ask when nothing was added', async () => {
    const { controller, keep } = setup();
    await controller.load();
    const out = await controller.add([file('a.docx', 'application/msword')]);
    expect(out).toEqual([{ name: 'a.docx', ok: false, error: 'type' }]);
    expect(keep).not.toHaveBeenCalled();
  });

  it('reports each file on its own: one refused file does not stop the next', async () => {
    const { controller } = setup();
    await controller.load();
    const out = await controller.add([file('a.docx', 'application/msword'), file('b.png', 'image/png'), file('c.pdf', 'application/pdf', 0)]);
    expect(out.map((o) => [o.name, o.ok, o.error])).toEqual([['a.docx', false, 'type'], ['b.png', true, undefined], ['c.pdf', false, 'empty']]);
    expect(controller.snapshot().docs.map((d) => d.label)).toEqual(['b.png']);
  });

  it('keeps the count the sign-out reads up to date', async () => {
    const { controller, written } = setup();
    await controller.load();
    await controller.add([file('a.pdf'), file('b.pdf')]);
    expect(written.at(-1)).toBe(2);
  });
});

describe('remove and Undo', () => {
  it('Remove keeps the bytes in memory so Undo brings the same document back', async () => {
    const { controller } = setup();
    await controller.load();
    await controller.add([file('a.pdf', 'application/pdf', 7)]);
    const doc = controller.snapshot().docs[0]!;
    await controller.remove(doc.key);
    expect(controller.snapshot().docs).toEqual([]);
    expect(controller.snapshot().removed?.label).toBe('a.pdf');
    const back = await controller.undo();
    expect(back?.key).toBe(doc.key);
    expect((await controller.blob(doc.key))?.size).toBe(7);
    expect(controller.snapshot().removed).toBeNull();
  });

  it('adding something else ends the Undo (the old bytes are let go)', async () => {
    const { controller } = setup();
    await controller.load();
    await controller.add([file('a.pdf')]);
    await controller.remove(controller.snapshot().docs[0]!.key);
    await controller.add([file('b.pdf')]);
    expect(controller.snapshot().removed).toBeNull();
    expect(await controller.undo()).toBeNull();
  });

  it('Undo refused by a cap says so instead of pretending', async () => {
    const { controller, store } = setup();
    await controller.load();
    await controller.add([file('a.pdf')]);
    await controller.remove(controller.snapshot().docs[0]!.key);
    vi.spyOn(store, 'restore').mockRejectedValueOnce(new DocError('trip'));
    await expect(controller.undo()).rejects.toMatchObject({ kind: 'trip' });
    expect(controller.snapshot().removed).not.toBeNull(); // still there to try again after freeing room
  });

  it('rename and day go through the store and the list follows', async () => {
    const { controller } = setup();
    await controller.load();
    await controller.add([file('a.pdf')]);
    const key = controller.snapshot().docs[0]!.key;
    await controller.update(key, { label: 'Shinkansen', day: '2027-02-12' });
    expect(controller.snapshot().docs[0]).toMatchObject({ label: 'Shinkansen', day: '2027-02-12' });
  });
});

describe('the count kept for the sign-out question', () => {
  it('is a small per-account number in localStorage, zero removes the key', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
    writeCountMarker('u', 3, storage);
    expect(readCountMarker('u', storage)).toBe(3);
    expect(readCountMarker('other', storage)).toBe(0);
    writeCountMarker('u', 0, storage);
    expect(readCountMarker('u', storage)).toBe(0);
    expect(store.size).toBe(0);
  });

  it('blocked storage reads as none and never throws', () => {
    const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } };
    expect(readCountMarker('u', blocked)).toBe(0);
    expect(() => writeCountMarker('u', 2, blocked)).not.toThrow();
  });
});
