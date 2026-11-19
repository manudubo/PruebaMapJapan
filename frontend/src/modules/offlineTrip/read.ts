/**
 * Reading the saved trip (WP-10): the copy the person saved with "Save for the trip", for the trip page when the network
 * does not answer. Everything here resolves to "no copy" instead of throwing: IndexedDB can be missing, blocked,
 * evicted by the browser under storage pressure, or hold a record of an older shape.
 */
import '@/i18n/areas/savedTrip';
import { t } from '@/i18n';
import { whenText } from './age';
import { savedStore, type SavedTrip } from './store';

/**
 * The saved copy of a trip. With `sub` (who is signed in) the copy of that account; without it (offline, the sign-in
 * check failed) the copy of the single stored owner, which the store guarantees is the only one on this browser.
 */
export async function findSavedCopy(sub: string | null, tripId: string): Promise<SavedTrip | null> {
  try {
    return sub ? await savedStore().get(sub, tripId) : await savedStore().getStored(tripId);
  } catch {
    return null;
  }
}

/** Every trip saved on this phone (newest first), for a page that has no network to ask which trips there are. */
export async function listSavedTrips(): Promise<SavedTrip[]> {
  try {
    return await savedStore().listStored();
  } catch {
    return [];
  }
}

export type CopyReason = 'offline' | 'slow';

/** The one-line sync status above a copy: where it is from and why it is shown ("Saved copy from today at 21:40 - offline"). */
export function copyBannerText(savedAt: number, reason: CopyReason): string {
  return t(reason === 'offline' ? 'savedTrip.syncOffline' : 'savedTrip.syncSlow', { when: whenText(savedAt) });
}
