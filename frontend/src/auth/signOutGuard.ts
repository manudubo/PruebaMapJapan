/**
 * Before a voluntary sign-out: say how many changes made on this phone have not been sent yet (WP-11). A sign-out deletes
 * the outbox with the rest of the account's data on the phone (auth/clientState.ts), so it must not be a surprise.
 *
 * It reads only the small per-account count the queue keeps in localStorage (`travelmap.queue.count.<sub>`), so a page that
 * never used the queue pays nothing: no IndexedDB, no catalog, no module. The sentence and the browser's own confirm are
 * loaded only when the count is above zero. Cancel leaves the person signed in with the queue untouched.
 */
import { isTripDocsEnabled } from '@/modules/tripDocsFlag';
import { DOCS_COUNT_KEY_PREFIX, QUEUE_COUNT_KEY_PREFIX } from './clientState';

export function unsentChangeCount(sub: string | undefined, storage: Pick<Storage, 'getItem'> | undefined = safeStorage(), prefix: string = QUEUE_COUNT_KEY_PREFIX): number {
  if (!sub || !storage) return 0;
  try {
    const n = Number(storage.getItem(prefix + sub));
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

/**
 * True when the sign-out may go ahead: nothing is waiting, or the person said to sign out anyway.
 * Trip documents (WP-19) are kept only on the phone and a sign-out deletes them, so when the count in localStorage says there
 * are some (and the switch is on) the question is the sheet of modules/tripDocs/signOut.ts, one message together with the
 * waiting changes, with Cancel focused (auth/signOutAsk.ts). `askDocs` is the test seam for it.
 */
export async function confirmSignOut(
  sub: string | undefined,
  ask: (message: string) => boolean = (m) => window.confirm(m),
  askDocs?: (counts: { changes: number; docs: number }) => Promise<boolean>,
): Promise<boolean> {
  const changes = unsentChangeCount(sub);
  const docs = isTripDocsEnabled() ? unsentChangeCount(sub, undefined, DOCS_COUNT_KEY_PREFIX) : 0;
  if (changes === 0 && docs === 0) return true;
  return (await import('./signOutAsk')).askBeforeSignOut(changes, docs, ask, askDocs);
}
