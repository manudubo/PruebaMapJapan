// V4-05: the offline state lists the trips saved on this device, and the save runs its parts in parallel with real progress.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({ records: [] as unknown[] }));

vi.mock('@/modules/offlineTrip/read', () => ({
  listSavedTrips: vi.fn(async () => h.records),
}));

import { buildSavedList, savedTripHref, showSavedTrips } from '@/modules/offlineTrip/savedList';
import { saveForTrip, type SaveDeps } from '@/modules/offlineTrip/save';
import { askWorkerForTripFiles } from '@/modules/offlineTrip/files';
import { createSavedStore, type SavedPort, type SavedTrip } from '@/modules/offlineTrip/store';
import type { ApiTrip } from '@/types';

const rec = (id: string, name: string, savedAt: number): SavedTrip => ({
  key: `u1/${id}`, sub: 'u1', tripId: id, v: 1, savedAt, savedByUser: savedAt,
  trip: { id: Number(id), name, destinations: [] } as unknown as ApiTrip,
  budget: null, weather: {}, files: null, dataBytes: 10,
});

beforeEach(() => { document.body.innerHTML = ''; h.records = []; });
afterEach(() => { vi.unstubAllGlobals(); });

describe('saved trips on the offline state', () => {
  it('builds one link per saved trip to its own trip page, with when it was saved', () => {
    const list = buildSavedList([rec('11', 'Kyoto 2027', Date.now()), rec('12', '', Date.now())])!;
    const links = [...list.querySelectorAll<HTMLAnchorElement>('a.auth-saved-link')];
    expect(links.map((a) => a.textContent)).toEqual(['Kyoto 2027', 'Untitled trip']);
    expect(links[0]!.href).toBe(savedTripHref('11'));
    expect(new URL(links[0]!.href).searchParams.get('tripId')).toBe('11');
    expect(list.querySelector('h2')?.textContent).toBe('Saved on this device');
    expect(list.textContent).toMatch(/Saved today at/);
  });

  it('nothing saved, nothing shown', async () => {
    expect(buildSavedList([])).toBeNull();
    document.body.innerHTML = '<section><div role="alert" id="a"></div></section>';
    expect(await showSavedTrips(document.getElementById('a')!)).toBe(false);
    expect(document.querySelector('.auth-saved-trips')).toBeNull();
  });

  it('puts the list right after the alert, newest first, and replaces an older list', async () => {
    document.body.innerHTML = '<section><div role="alert" id="a"></div><div class="auth-unavailable-actions"></div></section>';
    h.records = [rec('1', 'Old', 1_000), rec('2', 'New', 2_000)];
    const anchor = document.getElementById('a')!;
    expect(await showSavedTrips(anchor)).toBe(true);
    expect(await showSavedTrips(anchor)).toBe(true);
    expect(document.querySelectorAll('.auth-saved-trips')).toHaveLength(1);
    expect(anchor.nextElementSibling?.classList.contains('auth-saved-trips')).toBe(true);
    expect([...document.querySelectorAll('.auth-saved-link')].map((a) => a.textContent)).toEqual(['New', 'Old']);
  });
});

describe('save runs the app files in parallel and reports their progress', () => {
  function memoryPort(): SavedPort {
    const rows = new Map<string, unknown>();
    return { async getAll() { return [...rows.values()]; }, async put(r) { rows.set(r.key, r); }, async remove(keys) { keys.forEach((k) => rows.delete(k)); } };
  }
  const trip = { id: 11, name: 'Japan', destinations: [] } as unknown as ApiTrip;

  it('asks the worker before the itinerary arrives, and starts rates with weather', async () => {
    const order: string[] = [];
    let releaseTrip!: (t: ApiTrip) => void;
    const deps: SaveDeps = {
      store: createSavedStore(memoryPort()),
      fetchTrip: vi.fn(() => new Promise<ApiTrip>((r) => { order.push('trip:start'); releaseTrip = r; })),
      fetchBudget: vi.fn(async () => { order.push('budget'); return { base_currency: 'EUR', rates: [] }; }),
      fetchForecast: vi.fn(async () => null),
      askFiles: vi.fn(async (onProgress) => { order.push('files:start'); onProgress?.(1, 2); onProgress?.(2, 2); return { ok: true, total: 2, fetched: 2, failed: 0, bytes: 10 }; }),
      now: () => 1,
      isOnline: () => true,
    };
    const seen: string[] = [];
    const p = saveForTrip({ sub: 'u1', tripId: '11', onFilesProgress: (d, t) => seen.push(`${d}/${t}`) }, deps);
    await Promise.resolve();
    expect(order[0]).toBe('files:start'); // before the itinerary is back
    releaseTrip(trip);
    const record = await p;
    expect(record.files).toMatchObject({ count: 2 });
    expect(order).toEqual(['files:start', 'trip:start', 'budget']);
  });

  it('a worker that never answers does not stop the save: no app files, the rest is kept', async () => {
    const deps: SaveDeps = {
      store: createSavedStore(memoryPort()),
      fetchTrip: vi.fn(async () => trip),
      fetchBudget: vi.fn(async () => ({ base_currency: null, rates: [] })),
      fetchForecast: vi.fn(async () => null),
      askFiles: vi.fn(async () => { throw new Error('worker gone'); }),
      now: () => 1,
      isOnline: () => true,
    };
    expect((await saveForTrip({ sub: 'u1', tripId: '11' }, deps)).files).toBeNull();
  });
});

describe('askWorkerForTripFiles progress notes', () => {
  it('forwards { progress, done, total } notes and resolves only on the final answer', async () => {
    let port!: MessagePort;
    const worker = { postMessage: (_m: unknown, ports: MessagePort[]) => { port = ports[0]!; } };
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => ({ active: worker }), ready: Promise.resolve({ active: worker }) } });
    const seen: string[] = [];
    const p = askWorkerForTripFiles(2000, (d, t) => seen.push(`${d}/${t}`));
    await vi.waitFor(() => expect(port).toBeDefined());
    port.postMessage({ progress: true, done: 1, total: 3 });
    port.postMessage({ progress: true, done: 2, total: 3 });
    port.postMessage({ ok: true, total: 3, fetched: 3, failed: 0, bytes: 5 });
    await expect(p).resolves.toMatchObject({ ok: true, total: 3 });
    expect(seen).toEqual(['1/3', '2/3']);
  });
});
