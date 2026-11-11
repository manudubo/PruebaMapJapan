/**
 * Ask the browser to keep this origin's storage (trip cache in IndexedDB, offline queue, SW caches) instead of
 * evicting it under pressure or after 7 days without a visit (Safari outside an installed app). X-12.
 *
 * The request waits for the first real interaction (Firefox shows a permission prompt for it, Chrome decides by
 * engagement), runs once per browser, never throws and never delays startup: it is a one-shot listener.
 */

const ASKED_KEY = 'jp-storage-persist-asked';
const EVENTS = ['pointerdown', 'keydown', 'touchstart'] as const;

export type PersistOutcome = 'granted' | 'denied' | 'already' | 'unsupported' | 'skipped';

function alreadyAsked(): boolean {
  try { return localStorage.getItem(ASKED_KEY) === '1'; } catch { return false; }
}
function markAsked(): void {
  try { localStorage.setItem(ASKED_KEY, '1'); } catch { /* storage blocked: ask again next visit, harmless */ }
}

/** Request persistent storage now. Resolves with what happened; never rejects. */
export async function requestPersistentStorage(): Promise<PersistOutcome> {
  try {
    const storage = typeof navigator === 'undefined' ? undefined : navigator.storage;
    if (!storage || typeof storage.persist !== 'function') return 'unsupported';
    if (typeof storage.persisted === 'function' && (await storage.persisted())) return 'already';
    if (alreadyAsked()) return 'skipped';
    markAsked();
    return (await storage.persist()) ? 'granted' : 'denied';
  } catch {
    return 'unsupported';
  }
}

let armed = false;

/** Arm the one-shot interaction listener. Idempotent. */
export function initStoragePersist(): void {
  if (armed) return;
  try {
    const storage = navigator.storage;
    if (!storage || typeof storage.persist !== 'function' || alreadyAsked()) return;
    armed = true;
    const fire = (): void => {
      for (const name of EVENTS) window.removeEventListener(name, fire, true);
      void requestPersistentStorage();
    };
    for (const name of EVENTS) window.addEventListener(name, fire, { capture: true, passive: true });
  } catch {
    // Feature detection can throw in locked-down WebViews: nothing to do.
  }
}

/** Test hook. */
export function resetStoragePersist(): void {
  armed = false;
}
