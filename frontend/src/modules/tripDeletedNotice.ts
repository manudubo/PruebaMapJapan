/**
 * One-shot hand-off between the trip editor and the dashboard after a trip was deleted:
 * the editor leaves the trip's name here, the dashboard (a fresh page load that fetches
 * the list again) shows "Trip deleted" once and clears it. sessionStorage, so it never
 * outlives the tab and never reaches other tabs; every access is guarded because storage
 * can be blocked (private windows, site data off) and the flow must work without it.
 */

import { t } from '@/i18n';

const KEY = 'travelmap:trip-deleted';

export function setTripDeletedNotice(name: string): void {
  try {
    window.sessionStorage.setItem(KEY, name);
  } catch {
    /* storage blocked: the dashboard simply shows no notice */
  }
}

/** The pending notice text, once; null when there is none. */
export function takeTripDeletedNotice(): string | null {
  try {
    const name = window.sessionStorage.getItem(KEY);
    if (name === null) return null;
    window.sessionStorage.removeItem(KEY);
    return tripDeletedMessage(name);
  } catch {
    return null;
  }
}

export function tripDeletedMessage(name: string): string {
  const trimmed = name.trim();
  return trimmed ? t('tripDeleted.named', { name: trimmed }) : t('tripDeleted.plain');
}
