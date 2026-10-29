/**
 * Page-side rules for deleting the account and exporting its data (ACC-01,
 * docs/design/ACCOUNT-DELETION.md). Pure apart from the storage handed in; the dialogs are
 * modules/accountDeleteDialog.ts and the page wiring is pages/profile.ts.
 *
 * The round trip: "Delete my account" -> a dialog explains what goes and offers the export ->
 * "Continue" sends the browser to Keycloak with prompt=login&max_age=0 (the passkey or password is asked
 * again) and remembers that it did (a marker, no secret) -> the profile page comes back, sees the marker
 * and a sign-in that is really fresh (the token's auth_time), and opens the confirmation (type the
 * e-mail) -> DELETE /api/users/me. The server checks the same freshness again: this module is the courtesy,
 * the backend is the rule.
 */

export const DELETE_REAUTH_KEY = 'travelmap.account.deleteReauth';
/** The Keycloak round trip (a passkey prompt included) should not take longer than this. */
export const DELETE_REAUTH_TTL_MS = 10 * 60 * 1000;
/** The backend refuses a sign-in older than 300 s; the page asks for a little less so it never races that limit. */
export const FRESH_SIGN_IN_MAX_AGE_S = 240;

type MarkerStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): MarkerStorage | null {
  try { return window.sessionStorage; } catch { return null; }
}

/** Remember that the page sent the person to Keycloak to confirm a deletion. */
export function rememberDeleteReauth(now = Date.now(), storage: MarkerStorage | null = defaultStorage()): void {
  try { storage?.setItem(DELETE_REAUTH_KEY, String(now)); } catch { /* blocked storage: no confirmation step after the round trip */ }
}

/** True once when the marker is there and recent; it is removed on read so it never opens a dialog twice. */
export function takeDeleteReauth(now = Date.now(), storage: MarkerStorage | null = defaultStorage()): boolean {
  try {
    const raw = storage?.getItem(DELETE_REAUTH_KEY) ?? null;
    if (raw === null) return false;
    storage?.removeItem(DELETE_REAUTH_KEY);
    const at = Number(raw);
    return Number.isFinite(at) && now - at <= DELETE_REAUTH_TTL_MS && at <= now + 60_000;
  } catch {
    return false;
  }
}

/** Did the person sign in just now? `authTime` is the token's auth_time claim in seconds (undefined: unknown). */
export function isFreshSignIn(authTime: number | null | undefined, nowMs = Date.now()): boolean {
  if (typeof authTime !== 'number' || !Number.isFinite(authTime)) return false;
  const age = nowMs / 1000 - authTime;
  return age <= FRESH_SIGN_IN_MAX_AGE_S && age >= -60;
}

/** The typed confirmation matches the account's address (case and surrounding spaces do not matter). */
export function confirmationMatches(typed: string, email: string): boolean {
  const wanted = email.trim().toLowerCase();
  return wanted !== '' && typed.trim().toLowerCase() === wanted;
}

/** What to type when the account has no address on file. */
export const NO_EMAIL_CONFIRMATION = 'DELETE';

export function expectedConfirmation(email: string): string {
  return email.trim() === '' ? NO_EMAIL_CONFIRMATION : email.trim();
}

export function confirmationOk(typed: string, email: string): boolean {
  return email.trim() === '' ? typed.trim().toLowerCase() === NO_EMAIL_CONFIRMATION.toLowerCase() : confirmationMatches(typed, email);
}

/** travelmap-export-2026-10-28.json, from the local date (the server's name uses UTC; the person sees their own day). */
export function exportFilename(now: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `travelmap-export-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}

/** The page the browser goes to once the server answered; `pending` is the 202 (the last part is queued). */
export function accountDeletedUrl(base: string, pending: boolean): string {
  return `${base}${pending ? '?pending=1' : ''}`;
}
