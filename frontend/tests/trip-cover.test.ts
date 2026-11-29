// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { coverBandKey, coverEditHref, coverKey, coverPhotoUrl, coverSourceOf, forgetCoverUrls, paintCover, publicCoverDeps, type CoverDeps } from '@/modules/tripCover';
import { MAX_COVERS, cacheStorageStore, type CoverStore } from '@/modules/coverCache';

const VERSION = 'a1b2c3d4e5f60718';

function fakeStore(initial: Record<string, Blob> = {}): CoverStore & { map: Map<string, Blob> } {
  const map = new Map(Object.entries(initial));
  return {
    map,
    match: async (k) => map.get(k) ?? null,
    put: async (k, b) => { map.set(k, b); },
    clear: async () => map.clear(),
  };
}

function deps(over: Partial<CoverDeps> = {}): CoverDeps {
  return {
    store: fakeStore(),
    fetchBlob: vi.fn(async () => new Blob(['picture'], { type: 'image/webp' })),
    createUrl: vi.fn((b: Blob) => `blob:fake/${b.size}`),
    ...over,
  };
}

// jsdom has no object URLs: the module only revokes the ones it made.
URL.revokeObjectURL = vi.fn();

afterEach(() => forgetCoverUrls());

describe('coverSourceOf: which cover a trip shows', () => {
  it('an uploaded photo wins over a link, and a link must be http(s)', () => {
    expect(coverSourceOf({ id: 7, cover_image_url: 'https://upload.wikimedia.org/a.jpg', cover_version: VERSION })).toEqual({ kind: 'photo', tripId: '7', version: VERSION });
    expect(coverSourceOf({ id: 7, cover_image_url: 'https://upload.wikimedia.org/a.jpg', cover_version: null })).toEqual({ kind: 'link', url: 'https://upload.wikimedia.org/a.jpg' });
    expect(coverSourceOf({ id: 7, cover_image_url: 'javascript:alert(1)' })).toEqual({ kind: 'none' });
    expect(coverSourceOf({ id: 7, cover_image_url: null })).toEqual({ kind: 'none' });
  });

  it('a version that is not 16 hex digits is not trusted (it goes into a URL and a cache key)', () => {
    expect(coverSourceOf({ id: 7, cover_image_url: null, cover_version: '../../etc/passwd' })).toEqual({ kind: 'none' });
    expect(coverSourceOf({ id: 7, cover_image_url: null, cover_version: 'ABCDEF0123456789' })).toEqual({ kind: 'none' });
  });
});

describe('coverPhotoUrl: server once, then this device', () => {
  const source = { kind: 'photo' as const, tripId: '7', version: VERSION };

  it('downloads with the sign-in token path once, keeps a copy under the versioned key, and reuses it', async () => {
    const d = deps();
    expect(await coverPhotoUrl(source, d)).toBe('blob:fake/7');
    expect(await coverPhotoUrl(source, d)).toBe('blob:fake/7'); // same page: no second request
    expect(d.fetchBlob).toHaveBeenCalledTimes(1);
    expect((d.store as ReturnType<typeof fakeStore>).map.has(coverKey('7', VERSION))).toBe(true);
  });

  it('a fresh page (empty memory) with the picture on the device does not touch the network, so it also works offline', async () => {
    const store = fakeStore({ [coverKey('7', VERSION)]: new Blob(['device copy']) });
    const fetchBlob = vi.fn(async () => { throw new TypeError('offline'); });
    expect(await coverPhotoUrl(source, deps({ store, fetchBlob }))).toBe('blob:fake/11');
    expect(fetchBlob).not.toHaveBeenCalled();
  });

  it('a changed cover is another key: the old picture is never shown for the new version', async () => {
    const store = fakeStore({ [coverKey('7', VERSION)]: new Blob(['old']) });
    const fetchBlob = vi.fn(async () => new Blob(['newer picture']));
    const out = await coverPhotoUrl({ ...source, version: 'ffffffffffffffff' }, deps({ store, fetchBlob }));
    expect(fetchBlob).toHaveBeenCalledOnce();
    expect(out).toBe('blob:fake/13');
  });

  it('offline and never seen: null (the tint stays), and the next render tries again', async () => {
    const fetchBlob = vi.fn().mockRejectedValueOnce(new TypeError('offline')).mockResolvedValue(new Blob(['ok']));
    const d = deps({ fetchBlob });
    expect(await coverPhotoUrl(source, d)).toBeNull();
    await Promise.resolve();
    expect(await coverPhotoUrl(source, d)).toBe('blob:fake/2');
  });

  it('a device store that fails is not fatal: the picture still shows', async () => {
    const broken: CoverStore = { match: async () => { throw new Error('denied'); }, put: async () => { throw new Error('full'); }, clear: async () => {} };
    expect(await coverPhotoUrl(source, deps({ store: broken }))).toBe('blob:fake/7');
  });

  it('no Cache Storage at all (an insecure origin) is a plain download every time the page opens', async () => {
    expect(await coverPhotoUrl(source, deps({ store: null }))).toBe('blob:fake/7');
  });
});

describe('paintCover', () => {
  it('paints a link at once, a photo when it arrives, and nothing when it cannot be had', async () => {
    const link = document.createElement('div');
    paintCover(link, { kind: 'link', url: 'https://upload.wikimedia.org/a.jpg' }, { imageClass: 'has-image' });
    expect(link.style.backgroundImage).toContain('upload.wikimedia.org/a.jpg');
    expect(link.classList.contains('has-image')).toBe(true);

    const photo = document.createElement('div');
    paintCover(photo, { kind: 'photo', tripId: '9', version: VERSION }, { imageClass: 'has-image', deps: deps() });
    expect(photo.classList.contains('has-image')).toBe(false);
    await vi.waitFor(() => expect(photo.style.backgroundImage).toContain('blob:fake/7'));

    const offline = document.createElement('div');
    paintCover(offline, { kind: 'photo', tripId: '10', version: VERSION }, { imageClass: 'has-image', deps: deps({ fetchBlob: async () => { throw new TypeError('offline'); } }) });
    await new Promise((r) => setTimeout(r, 0));
    expect(offline.style.backgroundImage).toBe('');
    expect(offline.classList.contains('has-image')).toBe(false);
  });
});

describe('cacheStorageStore keeps only the newest covers', () => {
  it('drops the oldest beyond the cap and can be emptied', async () => {
    const entries: string[] = [];
    const cache = {
      match: async (k: string) => (entries.includes(k) ? new Response('x') : undefined),
      put: async (k: string) => { entries.push(k); },
      keys: async () => entries.map((u) => ({ url: u }) as Request),
      delete: async (r: Request) => { entries.splice(entries.indexOf(r.url), 1); return true; },
    };
    const storage = { open: async () => cache, delete: vi.fn(async () => true) } as unknown as CacheStorage;
    const store = cacheStorageStore(storage)!;
    for (let i = 0; i < MAX_COVERS + 5; i++) await store.put(`https://x.test/${i}`, new Blob(['x']));
    expect(entries).toHaveLength(MAX_COVERS);
    expect(entries[0]).toBe('https://x.test/5');
    await store.clear();
    expect(storage.delete).toHaveBeenCalledOnce();
    expect(cacheStorageStore(undefined)).toBeNull();
  });
});

describe('trip page header helpers', () => {
  it('coverBandKey names the picture, so the same one is not fetched or redrawn twice, and none has no key', () => {
    expect(coverBandKey({ kind: 'photo', tripId: '5', version: VERSION })).toBe(`photo:5:${VERSION}`);
    expect(coverBandKey({ kind: 'photo', tripId: '5', version: 'b'.repeat(16) })).not.toBe(coverBandKey({ kind: 'photo', tripId: '5', version: VERSION }));
    expect(coverBandKey({ kind: 'link', url: 'https://upload.wikimedia.org/a.jpg' })).toBe('link:https://upload.wikimedia.org/a.jpg');
    expect(coverBandKey({ kind: 'none' })).toBeNull();
    expect(coverBandKey(coverSourceOf({ id: 1, cover_image_url: null, cover_version: null }))).toBeNull();
  });

  it('coverEditHref is the editor deep link that opens the cover card', () => {
    expect(coverEditHref(11)).toBe('trip-edit.html?tripId=11#cover');
    expect(coverEditHref('a b')).toBe('trip-edit.html?tripId=a%20b#cover');
  });

  it('publicCoverDeps reads the public route without a device copy, and a missing cover gives no URL (no band)', async () => {
    const getBlob = vi.fn(async () => new Blob(['pic']));
    const d = publicCoverDeps('slug-1', getBlob);
    expect(d.store).toBeNull();
    const url = await coverPhotoUrl({ kind: 'photo', tripId: '9', version: VERSION }, { ...d, createUrl: () => 'blob:x' });
    expect(url).toBe('blob:x');
    expect(getBlob).toHaveBeenCalledWith('slug-1', VERSION);
    forgetCoverUrls();
    const gone = publicCoverDeps('slug-1', async () => null);
    expect(await coverPhotoUrl({ kind: 'photo', tripId: '9', version: VERSION }, gone)).toBeNull();
  });
});
