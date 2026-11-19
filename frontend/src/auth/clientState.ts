/**
 * Per-account state this app keeps in the browser, and what happens to it when the account signs out
 * (SESS-AUDIT-09). Tokens are never stored (keycloak-js memory only); what is left is small and not a
 * secret, but on a shared browser it tells the next person which accounts used it. Keys are scoped by
 * the Keycloak subject, so they are matched by prefix: this also covers accounts that signed out
 * without a logout (session ended, tab closed).
 *
 * Leaf module (no imports): keycloak.ts calls it from logout(), passkeyCampaign.ts writes the cookie.
 */

/** localStorage prefixes of per-account keys: `<prefix><sub>` (or `<prefix><field>.<sub>`). */
export const USER_STORAGE_PREFIXES = [
  'travelmap.passkeyCampaign.', // passkey / password-backup campaign throttle (copy of the account preferences)
  'travelmap.emailVerified.', // "this address was verified" signal for the other tabs
  'travelmap.cooldown.email-verify.', // resend-code timer of the verification screen
  'travelmap.today.done.', // places ticked as done on the trip's Today card (modules/todayNow.ts), one key per trip
] as const;

/**
 * IndexedDB database of the trip saved on this phone ("Save for the trip", WP-10: modules/offlineTrip/). It holds the
 * person's trip, notes, rates and forecast, so it follows the same rule as the keys above: a voluntary sign-out deletes
 * it, and so does `clearUserStorage()`. A session that merely ends (401) does NOT: the copy is what lets the same person
 * keep using the trip offline, and the store keeps one owner at a time (a different account that saves drops the
 * previous owner's copy). Never holds a token.
 */
export const OFFLINE_DB_NAME = 'travelmap-offline';

/** Delete the saved-trip database (fire and forget; storage may be missing or blocked: then there is nothing to delete). */
export function deleteOfflineDb(): void {
  try {
    if (typeof indexedDB !== 'undefined') indexedDB.deleteDatabase(OFFLINE_DB_NAME);
  } catch {
    // Blocked or throwing storage: nothing was written, nothing to delete.
  }
}

/**
 * sessionStorage prefix of the editor's unsaved-work copy (F2, pages/trip-edit/draft.ts): `<prefix>v<n>.<tripId>`.
 * It holds trip text, never a token, lives only as long as the tab and is removed at sign-out.
 */
export const DRAFT_KEY_PREFIX = 'travelmap.tripDraft.';

/** Name prefix of the per-device passkey-nudge cookie: `pnk_<sub>`. */
export const PASSKEY_NUDGE_COOKIE_PREFIX = 'pnk_';
const PASSKEY_NUDGE_MAX_AGE_S = 30 * 24 * 60 * 60;

/** Forget the per-account localStorage keys. Storage can be blocked: then there is nothing to forget. */
export function clearUserStorage(): number {
  let removed = 0;
  try {
    const ls = window.localStorage;
    const keys: string[] = [];
    for (let i = 0; i < ls.length; i++) {
      const key = ls.key(i);
      if (key !== null && USER_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix))) keys.push(key);
    }
    for (const key of keys) {
      ls.removeItem(key);
      removed++;
    }
  } catch {
    // Blocked or throwing storage: nothing was written, nothing to clear.
  }
  try {
    const ss = window.sessionStorage;
    const keys: string[] = [];
    for (let i = 0; i < ss.length; i++) {
      const key = ss.key(i);
      if (key !== null && key.startsWith(DRAFT_KEY_PREFIX)) keys.push(key);
    }
    for (const key of keys) {
      ss.removeItem(key);
      removed++;
    }
  } catch {
    // Same: nothing to clear.
  }
  deleteOfflineDb();
  return removed;
}

/**
 * The cookie that records "this device was already nudged to create a passkey". Scoped to the app's
 * path (not the page directory the browser would otherwise pick) and `Secure` wherever the page is
 * served over https; plain http (localhost, tests) could not store a Secure cookie at all.
 *
 * Logout deliberately leaves it: the nudge is throttled per device for 30 days, and removing it on
 * sign-out would send the same person to Keycloak's passkey registration at every sign-in.
 */
export function passkeyNudgeCookie(userId: string): string {
  const base = ((import.meta.env.BASE_URL as string | undefined) ?? '/').replace(/\/?$/, '/');
  const secure = typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : '';
  return `${PASSKEY_NUDGE_COOKIE_PREFIX}${userId}=1; max-age=${PASSKEY_NUDGE_MAX_AGE_S}; Path=${base}; SameSite=Strict${secure}`;
}
