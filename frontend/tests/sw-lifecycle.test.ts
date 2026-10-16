// IR-01 / IR-02 (docs/audits/2026-10-15-integrations-releases.md): the service worker must only retire
// its own caches (CacheStorage is shared by every app on the origin), and a build whose scripts and
// styles could not be cached must not install, so it cannot replace the working previous worker.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import vm from 'vm';

const SCOPE = 'https://x.test/PruebaMapJapan/';
const ASSETS = ['./assets/index-abc.js', './assets/main-def.css', './assets/map-123.js'];
const SRC = readFileSync(resolve(__dirname, '../public/sw.js'), 'utf8')
  .replace('[] /* __BUILD_ASSETS__ */', JSON.stringify(ASSETS))
  .replace(/__BUILD_VERSION__/g, 'new');

function load(opts: { existing: string[]; failing?: string[] }) {
  const listeners: Record<string, (e: unknown) => void> = {};
  const names = new Set(opts.existing);
  const deleted: string[] = [];
  const store = new Map<string, unknown>();
  const failing = new Set((opts.failing ?? []).map((u) => new URL(u, SCOPE).href));
  const calls = { skipWaiting: 0, claim: 0 };
  const fetchFor = async (k: string | { url: string }) => {
    const u = new URL(typeof k === 'string' ? k : k.url, SCOPE).href;
    if (failing.has(u)) throw new TypeError(`fetch failed ${u}`);
    return u;
  };
  const cache = {
    add: async (k: string) => void store.set(String(k), await fetchFor(k)),
    addAll: async (ks: string[]) => {
      const out = await Promise.all(ks.map(fetchFor)); // atomic like the real one
      ks.forEach((k, i) => store.set(k, out[i]));
    },
    put: async () => undefined,
  };
  vm.runInNewContext(SRC, {
    self: {
      addEventListener: (t: string, fn: (e: unknown) => void) => void (listeners[t] = fn),
      skipWaiting: () => void (calls.skipWaiting += 1),
      clients: { claim: () => void (calls.claim += 1) },
      registration: { scope: SCOPE },
      location: { href: `${SCOPE}sw.js` },
    },
    caches: {
      open: async (n: string) => (names.add(n), cache),
      keys: async () => [...names],
      delete: async (n: string) => (deleted.push(n), names.delete(n)),
      match: async () => undefined,
    },
    fetch: async () => undefined,
    console: { ...console, warn: () => undefined },
    URL,
    Promise,
  });
  const run = async (type: 'install' | 'activate') => {
    let p: Promise<unknown> = Promise.resolve();
    listeners[type]!({ waitUntil: (x: Promise<unknown>) => (p = x) });
    return p;
  };
  return { run, names, deleted, calls };
}

describe('IR-01: activation only retires this app\'s own caches', () => {
  it('deletes older japan-trip-* caches and leaves other apps\' caches alone', async () => {
    const sw = load({ existing: ['japan-trip-old', 'japan-trip-older', 'other-app-cache', 'workbox-precache-v2'] });
    await sw.run('install');
    await sw.run('activate');
    expect(sw.deleted.sort()).toEqual(['japan-trip-old', 'japan-trip-older']);
    expect([...sw.names].sort()).toEqual(['japan-trip-new', 'other-app-cache', 'workbox-precache-v2']);
    expect(sw.calls.claim).toBe(1);
  });

  it('never deletes the cache it is serving from (rollback to an older name keeps its own)', async () => {
    const sw = load({ existing: ['japan-trip-new', 'japan-trip-x'] });
    await sw.run('activate');
    expect(sw.deleted).toEqual(['japan-trip-x']);
  });
});

describe('IR-02: a build without its scripts and styles does not install', () => {
  it('installs when everything is reachable and caches the hashed assets', async () => {
    const sw = load({ existing: [] });
    await expect(sw.run('install')).resolves.toBeUndefined();
    expect(sw.names.has('japan-trip-new')).toBe(true);
  });

  it.each(ASSETS)('a failing build asset (%s) rejects the install, so the previous worker and cache stay', async (asset) => {
    const sw = load({ existing: ['japan-trip-old'], failing: [asset] });
    await expect(sw.run('install')).rejects.toThrow();
    expect(sw.deleted).toEqual([]); // nothing retired: activation never runs after a rejected install
  });

  it('every build asset failing (the audit simulation) rejects the install', async () => {
    const sw = load({ existing: ['japan-trip-old'], failing: ASSETS });
    await expect(sw.run('install')).rejects.toThrow();
  });

  it('optional pages and icons may still fail without blocking the install', async () => {
    const sw = load({ existing: [], failing: ['./kyoto.html', './icons/icon-512.png'] });
    await expect(sw.run('install')).resolves.toBeUndefined();
  });
});
