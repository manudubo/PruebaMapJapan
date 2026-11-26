/**
 * The question itself, loaded only when something would be lost by a chosen sign-out (auth/signOutGuard.ts reads the counts
 * from localStorage first, so a page where nothing is waiting never loads this). Kept apart from the guard so that the guard,
 * which is in every page's entry, carries one dynamic import and nothing of either message.
 *
 * - Only unsent changes (WP-11): the browser's own confirm, with the sentence of the `queue` text area.
 * - Trip documents (WP-19), with or without unsent changes: the sheet of modules/tripDocs/signOut.ts, one message for both,
 *   Cancel focused. `askDocs` is the test seam for it.
 */
import { plural } from '@/i18n';
import '@/i18n/areas/queue';

export async function askBeforeSignOut(
  changes: number,
  docs: number,
  ask: (message: string) => boolean,
  askDocs?: (counts: { changes: number; docs: number }) => Promise<boolean>,
): Promise<boolean> {
  if (docs > 0) {
    return askDocs ? askDocs({ changes, docs }) : (await import('@/modules/tripDocs/signOut')).confirmSignOutDocs({ changes, docs });
  }
  return ask(plural('queue.signOut.warn', changes));
}
