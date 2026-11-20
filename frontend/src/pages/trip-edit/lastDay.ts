/**
 * The day last edited in a trip, remembered on this device only (WP-13). The editor opens a city on that day, so the place a
 * person adds next lands where they were working. Nothing here reaches the server: one localStorage key per trip holding an
 * ISO date (`YYYY-MM-DD`), removed at sign-out (auth/clientState.ts lists the prefix). Storage can be missing or blocked: then
 * nothing is remembered and the editor falls back to its own default (first day with places, else the first day).
 */

/** localStorage prefix, `<prefix><tripId>`. Under USER_STORAGE_PREFIXES in auth/clientState.ts. */
export const LAST_DAY_KEY_PREFIX = 'travelmap.addplace.lastDay.';

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function rememberLastDay(tripId: string, date: string): void {
  if (!tripId || !ISO.test(date)) return;
  try {
    window.localStorage.setItem(LAST_DAY_KEY_PREFIX + tripId, date);
  } catch {
    // Blocked or full storage: the default of the editor applies next time.
  }
}

export function recallLastDay(tripId: string): string | null {
  if (!tripId) return null;
  try {
    const v = window.localStorage.getItem(LAST_DAY_KEY_PREFIX + tripId);
    return v !== null && ISO.test(v) ? v : null;
  } catch {
    return null;
  }
}
