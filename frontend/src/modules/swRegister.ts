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
