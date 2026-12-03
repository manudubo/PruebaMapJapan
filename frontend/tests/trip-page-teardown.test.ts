// FEWER-DOCUMENTS-SESSION-CHECKS.md, phase 1 / CL 2: the trip page can be torn down inside a document that goes on living.
// The real tripDetail.ts on the real trip.html body, signed in (mocked keycloak-js), the trip answered by a mocked API,
// the change queue, the documents and the offline panel on (their flags default to on) over an in-memory IndexedDB.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { createFakeIdb, stubKeyRange } from './helpers/fakeIdb';
import { trackPageListeners, type PageListenerTracker } from './helpers/pageListeners';

const h = vi.hoisted(() => ({ tripAnswer: null as null | (() => Promise<unknown>) }));

vi.mock('keycloak-js', () => ({
  default: class FakeKeycloak {
    authenticated = false;
    token: string | undefined;
    tokenParsed: Record<string, unknown> | undefined;
    refreshToken = 'r';
    init = vi.fn(async () => {
      this.authenticated = true;
      this.token = 'tok';
      this.tokenParsed = { sub: 'user-1', name: 'Test User' };
      return true;
    });
    login = vi.fn(async () => undefined);
    logout = vi.fn(async () => undefined);
    clearToken = vi.fn();
    isTokenExpired = vi.fn(() => false);
    updateToken = vi.fn(async () => true);
  },
}));
vi.mock('@/components/Navbar', () => ({}));
vi.mock('@/components/SearchBar', () => ({}));

// jsdom has neither SVG nor canvas, so a real Leaflet polyline cannot be drawn in it. The map is not what is under test: the
// page must destroy the one it made, exactly once, when it is torn down.
const overview = vi.hoisted(() => ({ made: 0, destroyed: 0 }));
vi.mock('@/modules/overviewMap', () => ({
  createOverviewMap: vi.fn(() => {
    overview.made++;
    return new Proxy({}, { get: (_t, k) => (k === 'destroy' ? () => { overview.destroyed++; } : () => undefined) });
  }),
}));

const api = vi.hoisted(() => ({
  getTrip: vi.fn(),
  getPublicTrip: vi.fn(),
  getPublicCoverBlob: vi.fn(async () => null),
  apiUrl: (p: string) => `http://localhost:8787/api${p}`,
}));
vi.mock('@/api/client', async (orig) => ({ ...(await orig<object>()), ...api }));

// The Documents section holds no listener on the page, so count its handles: every one mounted must be disposed.
const docs = vi.hoisted(() => ({ entered: 0, mounted: 0, disposed: 0, gate: null as null | Promise<void> }));
vi.mock('@/modules/tripDocs/mount', async (orig) => {
  const real = await orig<typeof import('@/modules/tripDocs/mount')>();
  return {
    ...real,
    mountTripDocs: async (...args: Parameters<typeof real.mountTripDocs>) => {
      docs.entered++;
      if (docs.gate) await docs.gate; // a test holds the chunk while it tears the page down
      const handle = await real.mountTripDocs(...args);
      docs.mounted++;
      const dispose = handle.dispose.bind(handle);
      handle.dispose = () => { docs.disposed++; dispose(); };
      return handle;
    },
  };
});

const BODY = (() => {
  const html = readFileSync(resolve(__dirname, '..', 'trip.html'), 'utf8');
  return html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
})();

const trip = {
  id: 7, user_id: 1, name: 'Japan 2027', description: null, start_date: '2027-02-22', end_date: '2027-03-02',
  cover_image_url: null, is_public: false, public_slug: null, countries: ['JP'], transits: [], role: 'owner',
  destinations: [
    { id: 1, trip_id: 7, name: 'Tokyo', country: 'Japan', lat: 35.68, lng: 139.69, position: 0, start_date: '2027-02-22', end_date: '2027-02-25', days: [], hotel: null },
    { id: 2, trip_id: 7, name: 'Kyoto', country: 'Japan', lat: 35.01, lng: 135.76, position: 1, start_date: '2027-02-25', end_date: '2027-03-02', days: [], hotel: null },
  ],
};

let tracker: PageListenerTracker;
const tick = async (n = 30): Promise<void> => { for (let i = 0; i < n; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); };

/** The page of the running test: every test stops it, so one page never keeps running into the next test's DOM. */
let running: typeof import('@/pages/tripDetail') | null = null;

async function loadPage(): Promise<typeof import('@/pages/tripDetail')> {
  vi.resetModules();
  const mod = await import('@/pages/tripDetail');
  running = mod;
  await tick(); await tick();
  return mod;
}

/**
 * What stays on the document after the page is gone, on purpose: they belong to the document (the shell), not to the trip
 * page: the offline banner, the theme, the global error handler, form normalisation, the AI key's pagehide wipe, the
 * session watchers, and the browser's install event, which fires once per document and must be held until the trip is saved.
 */
const DOCUMENT_LEVEL = /offlineBanner|storagePersist|swRegister|theme\.ts|toast\.ts|i18n|authStatusUI|crossTab|keycloak|sessionTiming|viewportKeyboard|inAppBanner|formNormalization|ai\/keyStore|installCapture/;

beforeEach(() => {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => true });
  stubKeyRange();
  vi.stubGlobal('indexedDB', createFakeIdb().factory);
  window.sessionStorage.clear();
  window.localStorage.clear();
  api.getTrip.mockReset().mockImplementation(() => (h.tripAnswer ? h.tripAnswer() : Promise.resolve(trip)));
  h.tripAnswer = null;
  overview.made = 0;
  overview.destroyed = 0;
  docs.entered = 0;
  docs.mounted = 0;
  docs.disposed = 0;
  docs.gate = null;
  document.body.innerHTML = BODY;
  document.body.className = '';
  window.history.replaceState(null, '', '/PruebaMapJapan/trip.html?tripId=7');
  tracker = trackPageListeners();
});

afterEach(() => {
  running?.teardownTripPage();
  running = null;
  tracker.stop();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('teardownTripPage()', () => {
  it('the page really loaded the trip (so the teardown below has something to stop)', async () => {
    await loadPage();
    expect(document.getElementById('trip-title')?.textContent).toContain('Japan 2027');
  });

  /** Wait until the lazy parts are really mounted: the change queue, the offline panel and the countdown each listen on the page. */
  const lazyPartsMounted = (): Promise<void> =>
    vi.waitFor(() => {
      const w = tracker.live().map((r) => r.where);
      expect(w.some((x) => /changeQueue\/index/.test(x))).toBe(true);
      expect(w.some((x) => /offlineTrip\/panel/.test(x))).toBe(true);
      expect(w.some((x) => /countdown/.test(x))).toBe(true);
    }, { timeout: 4000, interval: 20 });

  it('leaves no window, document or media-query listener behind (everything mounted first)', async () => {
    const page = await loadPage();
    await lazyPartsMounted();
    const before = tracker.live().filter((r) => !DOCUMENT_LEVEL.test(r.where));
    expect(before.length).toBeGreaterThan(5); // the page, the change queue, its bar, the offline panel, the countdown...
    page.teardownTripPage();
    await tick();
    const left = tracker.live().filter((r) => !DOCUMENT_LEVEL.test(r.where));
    expect(left.map((r) => `${r.type} <- ${r.where.split('\n')[2]?.trim()}`)).toEqual([]);
  });

  it('is idempotent', async () => {
    const page = await loadPage();
    page.teardownTripPage();
    expect(() => page.teardownTripPage()).not.toThrow();
  });

  it('drops a trip that answers after the teardown (nothing is drawn any more)', async () => {
    let answer!: (v: unknown) => void;
    h.tripAnswer = () => new Promise((r) => { answer = r; });
    const page = await loadPage();
    expect(api.getTrip).toHaveBeenCalled();
    const heading = document.getElementById('trip-title')?.textContent;
    const title = document.title;
    page.teardownTripPage();
    // The DOM is left in place on purpose (the caller removes it): with the guard the late answer must not draw into it.
    // Without it the page would render the trip and set the title, into whatever view owns the ids by then.
    answer(trip);
    await tick();
    expect(document.getElementById('trip-title')?.textContent).toBe(heading);
    expect(document.getElementById('trip-title')?.textContent).not.toContain('Japan 2027');
    expect(document.title).toBe(title);
  });

  it('destroys the overview map it made, once', async () => {
    const page = await loadPage();
    await vi.waitFor(() => { expect(overview.made).toBeGreaterThan(0); }, { timeout: 4000 });
    page.teardownTripPage();
    page.teardownTripPage();
    expect(overview.destroyed).toBe(overview.made);
  });

  it('a chunk that finishes loading after the teardown leaves nothing listening', async () => {
    const page = await loadPage();
    page.teardownTripPage();
    await tick(60); // the change queue, documents and offline panel load lazily: whatever lands now must dispose itself
    const left = tracker.live().filter((r) => !DOCUMENT_LEVEL.test(r.where));
    expect(left.map((r) => `${r.type} <- ${r.where.split('\n')[2]?.trim()}`)).toEqual([]);
  });

  it('disposes the Documents handle that was mounted before the teardown', async () => {
    const page = await loadPage();
    await vi.waitFor(() => { expect(docs.mounted).toBeGreaterThan(0); }, { timeout: 4000, interval: 20 });
    page.teardownTripPage();
    expect(docs.disposed).toBe(docs.mounted);
  });

  it('disposes the Documents handle whose chunk answers after the teardown', async () => {
    let release!: () => void;
    docs.gate = new Promise<void>((r) => { release = r; });
    const page = await loadPage();
    await vi.waitFor(() => { expect(docs.entered).toBeGreaterThan(0); }, { timeout: 4000, interval: 20 });
    expect(docs.mounted).toBe(0); // the chunk is still on its way
    page.teardownTripPage();
    release();
    await tick(60);
    expect(docs.mounted).toBe(1);
    expect(docs.disposed).toBe(1);
  });
});

describe('mountTripPage() after a teardown (the editor handing the document back)', () => {
  const documentLevel = (): number => tracker.live().filter((r) => DOCUMENT_LEVEL.test(r.where)).length;
  const lazyParts = (): Promise<void> =>
    vi.waitFor(() => {
      const w = tracker.live().map((r) => r.where);
      expect(w.some((x) => /changeQueue\/index/.test(x))).toBe(true);
      expect(w.some((x) => /offlineTrip\/panel/.test(x))).toBe(true);
    }, { timeout: 4000, interval: 20 });
  const swapBackToTripShell = (): void => { document.body.innerHTML = BODY; };

  it('starts again on a fresh shell: the trip is read, drawn, and the lazy parts mount once more', async () => {
    const page = await loadPage();
    await lazyParts();
    expect(document.getElementById('trip-title')?.textContent).toContain('Japan 2027');
    page.teardownTripPage();
    swapBackToTripShell();
    expect(document.getElementById('trip-title')?.textContent).not.toContain('Japan 2027'); // a clean shell
    api.getTrip.mockClear();
    overview.made = 0;

    page.mountTripPage();
    await tick();
    expect(api.getTrip).toHaveBeenCalledTimes(1);
    expect(document.getElementById('trip-title')?.textContent).toContain('Japan 2027');
    await vi.waitFor(() => { expect(overview.made).toBeGreaterThan(0); }, { timeout: 4000 });
    await lazyParts(); // the change queue and the offline panel are not stuck on the first run's "already mounting"
  });

  it('mounting twice without a teardown does nothing the second time', async () => {
    const page = await loadPage();
    api.getTrip.mockClear();
    page.mountTripPage();
    await tick();
    expect(api.getTrip).not.toHaveBeenCalled();
  });

  it('a full cycle leaves nothing listening and the document-level listeners do not pile up', async () => {
    const page = await loadPage();
    await lazyParts();
    const base = documentLevel();
    for (let i = 0; i < 2; i++) {
      page.teardownTripPage();
      swapBackToTripShell();
      page.mountTripPage();
      await tick();
      await lazyParts();
    }
    page.teardownTripPage();
    await tick();
    expect(tracker.live().filter((r) => !DOCUMENT_LEVEL.test(r.where)).map((r) => `${r.type} <- ${r.where.split('\n')[2]?.trim()}`)).toEqual([]);
    expect(documentLevel()).toBeLessThanOrEqual(base);
  });

  it('an answer asked for by the first run is dropped even though the page is running again', async () => {
    let first!: (v: unknown) => void;
    const calls: Array<(v: unknown) => void> = [];
    h.tripAnswer = () => new Promise((r) => { calls.push(r); });
    const page = await loadPage();
    first = calls[0]!;
    page.teardownTripPage();
    swapBackToTripShell();
    page.mountTripPage();
    await tick();
    expect(calls).toHaveLength(2); // the second run asked again and is still waiting
    first(trip); // the first run's answer arrives while the second waits
    await tick();
    expect(document.getElementById('trip-title')?.textContent).not.toContain('Japan 2027');
    calls[1]!({ ...trip, name: 'Second run' });
    await tick();
    expect(document.getElementById('trip-title')?.textContent).toContain('Second run');
  });
});
