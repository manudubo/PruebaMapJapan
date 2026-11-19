// WP-11: one-shot location (only on a tap, once, never stored) and the optional Wake Lock.
import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { GEO_TIMEOUT_MS, locateOnce } from '@/modules/changeQueue/geo';
import { createWakeKeeper, wakeLockSupported, type WakeApi } from '@/modules/changeQueue/wake';

describe('locateOnce', () => {
  const position = (latitude: number, longitude: number, accuracy = 18.4) => ({ coords: { latitude, longitude, accuracy } }) as GeolocationPosition;

  it('asks once, with no cache, and rounds the answer', async () => {
    const getCurrentPosition = vi.fn((ok: PositionCallback) => ok(position(35.011636789, 135.768029123)));
    await expect(locateOnce({ getCurrentPosition })).resolves.toEqual({ ok: true, lat: 35.011637, lng: 135.768029, accuracyM: 18 });
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect((getCurrentPosition.mock.calls[0] as unknown[])[2]).toEqual({ enableHighAccuracy: true, timeout: GEO_TIMEOUT_MS, maximumAge: 0 });
  });

  it.each([
    [1, 'denied'],
    [2, 'unavailable'],
    [3, 'timeout'],
  ])('error code %i is "%s"', async (code, reason) => {
    const getCurrentPosition = (_ok: PositionCallback, fail?: PositionErrorCallback | null) => fail?.({ code } as GeolocationPositionError);
    await expect(locateOnce({ getCurrentPosition })).resolves.toEqual({ ok: false, reason });
  });

  it('no Geolocation, a missing method, or one that throws is "unsupported"', async () => {
    await expect(locateOnce(undefined)).resolves.toEqual({ ok: false, reason: 'unsupported' });
    await expect(locateOnce({} as Geolocation)).resolves.toEqual({ ok: false, reason: 'unsupported' });
    await expect(locateOnce({ getCurrentPosition: () => { throw new Error('x'); } })).resolves.toEqual({ ok: false, reason: 'unsupported' });
  });

  it('an impossible reading is unavailable, not a pin in the sea', async () => {
    const bad = (lat: number, lng: number) => locateOnce({ getCurrentPosition: (ok) => ok(position(lat, lng)) });
    await expect(bad(Number.NaN, 10)).resolves.toEqual({ ok: false, reason: 'unavailable' });
    await expect(bad(95, 10)).resolves.toEqual({ ok: false, reason: 'unavailable' });
    await expect(bad(10, 200)).resolves.toEqual({ ok: false, reason: 'unavailable' });
  });

  it('is never called by anything on load: no watchPosition and no getCurrentPosition outside geo.ts and the taps of the two callers (the sheet; the editor Near me, WP-13)', () => {
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.ts$/.test(name)) files.push(p);
      }
    };
    walk(resolve(__dirname, '../src'));
    const watchers = files.filter((f) => /watchPosition/.test(readFileSync(f, 'utf8')));
    expect(watchers).toEqual([]);
    const readers = files.filter((f) => /getCurrentPosition/.test(readFileSync(f, 'utf8')) && !/changeQueue[\\/]geo\.ts$/.test(f));
    expect(readers).toEqual([]);
    const callers = files.filter((f) => /locateOnce/.test(readFileSync(f, 'utf8')) && !/changeQueue[\\/](geo|sheets)\.ts$|trip-edit[\\/]addPlace\.ts$/.test(f));
    expect(callers).toEqual([]);
  });
});

function fakeWake() {
  const listeners: Array<() => void> = [];
  const sentinels: Array<{ released: boolean; release: ReturnType<typeof vi.fn>; fire(): void }> = [];
  const api: WakeApi = {
    request: vi.fn(async () => {
      const sentinel = {
        released: false,
        release: vi.fn(async () => { sentinel.released = true; }),
        addEventListener: (_t: 'release', l: () => void) => { listeners.push(l); },
        fire() { sentinel.released = true; listeners.forEach((l) => l()); },
      };
      sentinels.push(sentinel);
      return sentinel;
    }),
  };
  return { api, sentinels };
}

function fakeDoc(initial: 'visible' | 'hidden' = 'visible') {
  const handlers: Array<() => void> = [];
  const doc = {
    visibilityState: initial as DocumentVisibilityState,
    addEventListener: (_type: 'visibilitychange', h: () => void) => { handlers.push(h); },
    removeEventListener: (_type: 'visibilitychange', h: () => void) => { handlers.splice(handlers.indexOf(h), 1); },
  };
  return { doc, set: (v: DocumentVisibilityState) => { doc.visibilityState = v; handlers.slice().forEach((h) => h()); }, handlers };
}

describe('Wake Lock', () => {
  it('is detected, not assumed', () => {
    expect(wakeLockSupported({})).toBe(false);
    expect(wakeLockSupported({ wakeLock: { request: () => Promise.resolve() } })).toBe(true);
    expect(wakeLockSupported(undefined)).toBe(false);
  });

  it('is requested only when the person switches it on, and released when they switch it off', async () => {
    const w = fakeWake();
    const d = fakeDoc();
    const seen: string[] = [];
    const keeper = createWakeKeeper((s) => seen.push(s), w.api, d.doc);
    expect(w.api.request).not.toHaveBeenCalled();
    await expect(keeper.enable()).resolves.toBe('on');
    expect(w.api.request).toHaveBeenCalledWith('screen');
    await keeper.disable();
    expect(w.sentinels[0]!.release).toHaveBeenCalled();
    expect(seen).toEqual(['on', 'off']);
  });

  it('hidden page: not requested; coming back asks again (the browser released the old one)', async () => {
    const w = fakeWake();
    const d = fakeDoc('hidden');
    const keeper = createWakeKeeper(() => undefined, w.api, d.doc);
    await keeper.enable();
    expect(w.api.request).not.toHaveBeenCalled();
    d.set('visible');
    await Promise.resolve();
    await Promise.resolve();
    expect(w.api.request).toHaveBeenCalledTimes(1);
    expect(keeper.status()).toBe('on');
    // The page is hidden: the browser releases it; that is not a loss. Back again: asked again.
    d.doc.visibilityState = 'hidden';
    w.sentinels[0]!.fire();
    expect(keeper.status()).toBe('on');
    d.set('visible');
    await Promise.resolve();
    await Promise.resolve();
    expect(w.api.request).toHaveBeenCalledTimes(2);
  });

  it('a lock the system took away while the page is visible turns the switch off and says so', async () => {
    const w = fakeWake();
    const d = fakeDoc();
    const keeper = createWakeKeeper(() => undefined, w.api, d.doc);
    await keeper.enable();
    w.sentinels[0]!.fire();
    expect(keeper.status()).toBe('lost');
  });

  it('a refusal is "denied" and nothing stays requested', async () => {
    const d = fakeDoc();
    const keeper = createWakeKeeper(() => undefined, { request: async () => { throw new DOMException('no', 'NotAllowedError'); } }, d.doc);
    await expect(keeper.enable()).resolves.toBe('denied');
    d.set('visible');
    expect(keeper.status()).toBe('denied');
  });

  it('without the API it is denied at once (and the page never offers the switch)', async () => {
    const keeper = createWakeKeeper(() => undefined, undefined, fakeDoc().doc);
    await expect(keeper.enable()).resolves.toBe('denied');
  });

  it('dispose releases the lock and stops listening', async () => {
    const w = fakeWake();
    const d = fakeDoc();
    const keeper = createWakeKeeper(() => undefined, w.api, d.doc);
    await keeper.enable();
    keeper.dispose();
    expect(w.sentinels[0]!.release).toHaveBeenCalled();
    expect(d.handlers).toHaveLength(0);
  });
});
