/**
 * Ask the service worker to cache the trip page's own files ("Save for the trip", WP-10), so the saved trip opens on a
 * cold start without a connection.
 *
 * The message carries a command and nothing else. The worker caches the list that was stamped into it at build time
 * (build/swVersionPlugin.ts, SAVE_ASSETS), so this page cannot make it fetch another URL, and no trip data, API
 * response or token ever reaches the worker: the trip is written to IndexedDB by the page (store.ts).
 */

/** Must equal SAVE_MESSAGE in public/sw.js (tests/offline-trip-files.test.ts pins it). */
export const SAVE_FILES_MESSAGE = 'japan-trip:save-trip-files';

export interface FilesResult {
  ok: boolean;
  total: number;
  fetched: number;
  failed: number;
  /** Decoded size of the files the worker holds for this trip page, in bytes. */
  bytes: number;
}

function isResult(value: unknown): value is FilesResult {
  const r = value as Partial<FilesResult> | null;
  return !!r && typeof r.ok === 'boolean' && typeof r.total === 'number' && typeof r.fetched === 'number' && typeof r.failed === 'number' && typeof r.bytes === 'number';
}

function within<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  return new Promise<T | undefined>((resolve) => {
    const timer = setTimeout(() => resolve(undefined), ms);
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      () => { clearTimeout(timer); resolve(undefined); },
    );
  });
}

/**
 * The worker's answer, or null when there is no worker to ask (a browser without one, a dev server, a first visit whose
 * worker is not active yet) or it did not answer in time. Never throws.
 */
export async function askWorkerForTripFiles(timeoutMs = 60_000, onProgress?: (done: number, total: number) => void): Promise<FilesResult | null> {
  try {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
    const registration = await within(navigator.serviceWorker.getRegistration(), 3000);
    if (!registration) return null;
    const worker = registration.active ?? (await within(navigator.serviceWorker.ready, 8000))?.active;
    if (!worker) return null;
    return await new Promise<FilesResult | null>((resolve) => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => resolve(null), timeoutMs);
      channel.port1.onmessage = (event: MessageEvent<unknown>) => {
        // Progress notes come first ({ progress: true, done, total }); the final answer is the one that resolves.
        const note = event.data as { progress?: unknown; done?: unknown; total?: unknown } | null;
        if (note && note.progress === true && typeof note.done === 'number' && typeof note.total === 'number') {
          try { onProgress?.(note.done, note.total); } catch { /* a listener's failure never stops the save */ }
          return;
        }
        clearTimeout(timer);
        resolve(isResult(event.data) ? event.data : null);
      };
      worker.postMessage({ type: SAVE_FILES_MESSAGE }, [channel.port2]);
    });
  } catch {
    return null;
  }
}
