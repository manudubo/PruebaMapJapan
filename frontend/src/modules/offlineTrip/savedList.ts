/**
 * The trips saved on this device, as a list of links, for a page that cannot reach the sign-in service while the phone
 * is offline (dashboard, editor, profile). Without it that state offered only "Retry" and "Back to home", while a saved
 * trip was sitting on the phone and opens without a connection (trip.html reads it from IndexedDB).
 *
 * Loaded on demand by auth/authStatusUI.ts so the page entry does not carry it. No network, no token: it reads the
 * store through `listSavedTrips`, which answers an empty list when storage is missing, blocked or has several owners.
 */
import '@/i18n/areas/savedTrip';
import { t } from '@/i18n';
import { whenText } from './age';
import { listSavedTrips } from './read';
import type { SavedTrip } from './store';

export const SAVED_LIST_CLASS = 'auth-saved-trips';

/** Link to the saved trip's own page; relative to the current page so the base path is kept. */
export function savedTripHref(tripId: string): string {
  return new URL(`trip.html?tripId=${encodeURIComponent(tripId)}`, window.location.href).href;
}

function nameOf(record: SavedTrip): string {
  const name = typeof record.trip.name === 'string' ? record.trip.name.trim() : '';
  return name || t('savedTrip.offlineList.untitled');
}

/** The list element for `records` (newest first), or null when there are none. */
export function buildSavedList(records: readonly SavedTrip[], idPrefix = 'auth-saved'): HTMLElement | null {
  if (records.length === 0) return null;
  const section = document.createElement('section');
  section.className = SAVED_LIST_CLASS;
  section.setAttribute('aria-labelledby', `${idPrefix}-title`);
  const heading = document.createElement('h2');
  heading.id = `${idPrefix}-title`;
  heading.textContent = t('savedTrip.offlineList.heading');
  const intro = document.createElement('p');
  intro.className = 'auth-saved-intro';
  intro.textContent = t('savedTrip.offlineList.intro');
  const list = document.createElement('ul');
  for (const record of records) {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.className = 'auth-saved-link';
    link.href = savedTripHref(record.tripId);
    link.textContent = nameOf(record);
    const when = document.createElement('span');
    when.className = 'auth-saved-when';
    when.textContent = t('savedTrip.offlineList.saved', { when: whenText(record.savedAt) });
    item.append(link, when);
    list.appendChild(item);
  }
  section.append(heading, intro, list);
  return section;
}

/** Put the saved trips after `anchor` (replacing an earlier list). Resolves with whether a list was shown. */
export async function showSavedTrips(anchor: Element): Promise<boolean> {
  const records = (await listSavedTrips()).slice().sort((a, b) => b.savedAt - a.savedAt);
  anchor.parentElement?.querySelector(`.${SAVED_LIST_CLASS}`)?.remove();
  const list = buildSavedList(records);
  if (!list || !anchor.isConnected) return false;
  anchor.after(list);
  return true;
}
