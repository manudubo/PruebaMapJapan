/**
 * Page-side rules around deleting a passkey (ID-D05). Keycloak's own `delete_credential` action does the
 * deleting and, as far as is known, it does not refuse the LAST passkey of a passkey-only account (a direct
 * `kc_action=delete_credential:<id>` link works; docs/design/PASSKEY-LAST-DELETE.md). The page therefore:
 *
 *  - decides on a FRESH list read when the person confirms, not on the count from page load, so a second tab
 *    (or a passkey removed on another device) cannot leave a stale "you have two" answer;
 *  - remembers which credential it asked Keycloak to delete (an id, no secret) and, after the round trip,
 *    says so in words when that credential is still there, instead of staying silent. That also covers a realm
 *    that switched the action off (`delete_credential_action_enabled = false`, terraform/keycloak).
 *
 * Pure apart from the storage handed in. Tests: tests/passkey-delete.test.ts.
 */

export const DELETE_MARKER_KEY = 'travelmap.passkeyDelete.pending';

export type DeleteDecision = 'ok' | 'last' | 'gone';

/** What the fresh list allows: `last` = only this one is left, `gone` = it was already removed elsewhere. */
export function deleteDecision(freshIds: readonly string[], credentialId: string): DeleteDecision {
  if (!freshIds.includes(credentialId)) return 'gone';
  return freshIds.length <= 1 ? 'last' : 'ok';
}

type MarkerStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): MarkerStorage | null {
  try { return window.sessionStorage; } catch { return null; }
}

export function rememberDelete(credentialId: string, storage: MarkerStorage | null = defaultStorage()): void {
  try { storage?.setItem(DELETE_MARKER_KEY, credentialId); } catch { /* blocked storage: no follow-up message */ }
}

/** The pending credential id, removed on read so it is reported once. */
export function takeDeleteMarker(storage: MarkerStorage | null = defaultStorage()): string | null {
  try {
    const id = storage?.getItem(DELETE_MARKER_KEY) ?? null;
    if (id !== null) storage?.removeItem(DELETE_MARKER_KEY);
    return id;
  } catch {
    return null;
  }
}

export type DeleteOutcome = 'none' | 'removed' | 'refused';

/** After the round trip to Keycloak: was the credential we asked about removed? */
export function deleteOutcome(markerId: string | null, currentIds: readonly string[]): DeleteOutcome {
  if (markerId === null) return 'none';
  return currentIds.includes(markerId) ? 'refused' : 'removed';
}

export const DELETE_REFUSED_MESSAGE =
  'That passkey was not removed. Removing passkeys may be turned off for this sign-in service, or the request was cancelled. Nothing was changed.';
export const DELETE_LAST_MESSAGE =
  'You must register another passkey on another device before deleting this one.';
export const DELETE_GONE_MESSAGE = 'That passkey was already removed. The list has been refreshed.';
export const DELETE_CHECK_FAILED_MESSAGE = 'Could not check your passkeys just now, so nothing was deleted. Try again.';
