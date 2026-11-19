/**
 * Before a voluntary sign-out: say how many changes made on this phone have not been sent yet (WP-11). A sign-out deletes
 * the outbox with the rest of the account's data on the phone (auth/clientState.ts), so it must not be a surprise.
 *
 * It reads only the small per-account count the queue keeps in localStorage (`travelmap.queue.count.<sub>`), so a page that
 * never used the queue pays nothing: no IndexedDB, no catalog, no module. The sentence and the browser's own confirm are
 * loaded only when the count is above zero. Cancel leaves the person signed in with the queue untouched.
 */
import { plural } from '@/i18n';
import { QUEUE_COUNT_KEY_PREFIX } from './clientState';

export function unsentChangeCount(sub: string | undefined, storage: Pick<Storage, 'getItem'> | undefined = safeStorage()): number {
  if (!sub || !storage) return 0;
  try {
    const n = Number(storage.getItem(QUEUE_COUNT_KEY_PREFIX + sub));
    return Number.isInteger(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function safeStorage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

/** True when the sign-out may go ahead: nothing is waiting, or the person said to sign out anyway. */
export async function confirmSignOut(sub: string | undefined, ask: (message: string) => boolean = (m) => window.confirm(m)): Promise<boolean> {
  const n = unsentChangeCount(sub);
  if (n === 0) return true;
  await import('@/i18n/areas/queue');
  return ask(plural('queue.signOut.warn', n));
}
