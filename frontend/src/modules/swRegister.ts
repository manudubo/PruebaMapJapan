/**
 * Service worker registration for every page (P3). The worker used to be registered only by main.ts, so a user
 * who landed straight on dashboard.html or trip.html (login return, a shared link) never got offline support.
 * initOfflineBanner() (which every page runs) calls this.
 *
 * Registration waits for `load` and then for an idle moment, so installing the worker (its precache download)
 * never competes with the first render. It is idempotent: main.ts still registers the same './sw.js' at
 * DOMContentLoaded, and registering an identical script URL and scope returns the existing registration.
 * Production builds only: the worker is stamped by the build and would cache dev-server modules.
 */

const SW_URL = './sw.js';
/** Upper bound for the idle wait, ms: a busy page must still get its worker. */
const IDLE_TIMEOUT_MS = 4000;

let scheduled = false;

/** sessionStorage: when this tab last reloaded because a lazy chunk was gone (loop guard). */
export const PRELOAD_RELOAD_KEY = 'travelmap.preloadReload';
/** A second chunk failure within this window after a reload is not answered with another reload. */
const PRELOAD_RELOAD_WINDOW_MS = 60_000;
/** After the page starts to unload, chunk errors are the navigation's own cancellations for this long. */
const LEAVING_MUTE_MS = 5_000;
let preloadHandlerInstalled = false;

/**
 * A tab that stays open across a deploy asks for lazy chunks (dialogs, planner, passkeys, the editor)
 * the new server no longer has: Vite fires `vite:preloadError`. One reload fetches the new build.
 * The marker is written BEFORE reloading and read back, so blocked storage or a chunk that is
 * really missing can never turn this into a reload loop.
 */
export function installPreloadErrorReload(reload: () => void = () => window.location.reload()): void {
  if (preloadHandlerInstalled || typeof window === 'undefined') return;
  preloadHandlerInstalled = true;
  // Leaving the page (a link, or the redirect to the sign-in page) makes the browser cancel the chunk loads still in
  // flight, and WebKit reports those as preload errors. They say nothing about the build being stale, and a reload
  // answered to them would cancel the navigation that caused them (the passkey invitation redirect to Keycloak was
  // lost this way, about 1 in 10 loads in WebKit). beforeunload fires when the navigation starts, pagehide when
  // it commits; either one mutes the handler for a few seconds, and a page that is shown again clears it.
  let leavingUntil = 0;
  const leaving = (): void => { leavingUntil = Date.now() + LEAVING_MUTE_MS; };
  window.addEventListener('beforeunload', leaving);
  window.addEventListener('pagehide', leaving);
  window.addEventListener('pageshow', () => { leavingUntil = 0; });
  window.addEventListener('vite:preloadError', (event) => {
    if (Date.now() < leavingUntil) return; // the import error is reported as usual; no reload
    try {
      const last = Number(window.sessionStorage.getItem(PRELOAD_RELOAD_KEY));
      if (Number.isFinite(last) && last > 0 && Date.now() - last < PRELOAD_RELOAD_WINDOW_MS) return;
      window.sessionStorage.setItem(PRELOAD_RELOAD_KEY, String(Date.now()));
      if (window.sessionStorage.getItem(PRELOAD_RELOAD_KEY) === null) return;
    } catch {
      return; // cannot remember the attempt: never reload
    }
    event.preventDefault(); // the import error is handled by the reload, not reported
    reload();
  });
}

/** Test hook. */
export function resetPreloadErrorReload(): void {
  preloadHandlerInstalled = false;
}

/** Run `fn` when the browser is idle; Safari has no requestIdleCallback, so it falls back to a timer. */
export function whenIdle(fn: () => void): void {
  const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number })
    .requestIdleCallback;
  if (typeof ric === 'function') ric.call(window, fn, { timeout: IDLE_TIMEOUT_MS });
  else window.setTimeout(fn, 1500);
}

/** One registration attempt. Never throws: WebViews, private modes and insecure origins refuse it. */
export async function registerNow(): Promise<ServiceWorkerRegistration | null> {
  try {
    if (!('serviceWorker' in navigator)) return null;
    return await navigator.serviceWorker.register(SW_URL);
  } catch (err) {
    // Expected in embedded browsers and Firefox private windows; one quiet line, no error report.
    console.warn('Service Worker registration failed:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

/** Schedule the registration (production only, once per page). */
export function scheduleServiceWorker(options: { prod?: boolean } = {}): void {
  const prod = options.prod ?? import.meta.env.PROD;
  if (!prod || scheduled) return;
  installPreloadErrorReload();
  try {
    if (!('serviceWorker' in navigator)) return;
    scheduled = true;
    const start = (): void => whenIdle(() => void registerNow());
    if (document.readyState === 'complete') start();
    else window.addEventListener('load', start, { once: true });
  } catch {
    // A hostile WebView can throw even on feature detection; the page works without a worker.
  }
}

/** Test hook. */
export function resetServiceWorkerSchedule(): void {
  scheduled = false;
}
