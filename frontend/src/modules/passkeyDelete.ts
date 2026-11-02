/**
 * Page-side parts of deleting a passkey (ID-D05). The rule itself is the server's: DELETE /api/users/me/passkeys/:id
 * needs a sign-in no older than 5 minutes and refuses the last passkey of an account without a password
 * (docs/design/PASSKEY-LAST-DELETE.md). This module only:
 *
 *  - sorts the server's answer into what the page does next (`classifyPasskeyDeleteFailure`), by status and `code`,
 *    never by the server's text;
 *  - remembers, across the Keycloak round trip of a fresh sign-in, WHICH passkey the person asked to delete (an id
 *    and a time, no secret) so the page can finish the action when it comes back instead of losing the context.
 *
 * Pure apart from the storage handed in. Tests: tests/passkey-delete.test.ts.
 */

import { ApiError } from '@/api/client';
import { t } from '@/i18n';

export const DELETE_MARKER_KEY = 'travelmap.passkeyDelete.pending';
/** The Keycloak round trip (a passkey prompt included) should not take longer than this. */
export const DELETE_MARKER_TTL_MS = 10 * 60 * 1000;

type MarkerStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): MarkerStorage | null {
  try { return window.sessionStorage; } catch { return null; }
}

/** Remember the passkey being deleted while the browser is away signing in again. */
export function rememberDelete(credentialId: string, now = Date.now(), storage: MarkerStorage | null = defaultStorage()): void {
  try { storage?.setItem(DELETE_MARKER_KEY, JSON.stringify({ id: credentialId, at: now })); } catch { /* blocked storage: the person confirms again */ }
}

/** The pending credential id, once: removed on read, and only while recent. */
export function takeDeleteMarker(now = Date.now(), storage: MarkerStorage | null = defaultStorage()): string | null {
  try {
    const raw = storage?.getItem(DELETE_MARKER_KEY) ?? null;
    if (raw === null) return null;
    storage?.removeItem(DELETE_MARKER_KEY);
    const parsed = JSON.parse(raw) as { id?: unknown; at?: unknown };
    if (typeof parsed.id !== 'string' || parsed.id === '' || typeof parsed.at !== 'number') return null;
    return now - parsed.at <= DELETE_MARKER_TTL_MS && parsed.at <= now + 60_000 ? parsed.id : null;
  } catch {
    return null;
  }
}

export type PasskeyDeleteFailure = 'reauth' | 'last' | 'gone' | 'busy' | 'unavailable' | 'other';

/** What a failed DELETE means for the page. Only the status and the stable `code` count. */
export function classifyPasskeyDeleteFailure(err: unknown): PasskeyDeleteFailure {
  if (!(err instanceof ApiError)) return 'unavailable'; // no answer: network down or offline
  if (err.status === 403 && err.code === 'reauth_required') return 'reauth';
  if (err.status === 409 && err.code === 'last_passkey') return 'last';
  if (err.status === 409 && err.code === 'passkey_busy') return 'busy';
  if (err.status === 404) return 'gone';
  if (err.status === 503 || err.status === 429) return 'unavailable';
  return 'other';
}

export const deleteLastMessage = (): string => t('profile.passkeys.last');
export const deleteGoneMessage = (): string => t('profile.passkeys.gone');
export const deleteBusyMessage = (): string => t('profile.passkeys.busy');
export const deleteFailedMessage = (): string => t('profile.passkeys.deleteFailed');
export const deleteNotFreshMessage = (): string => t('profile.passkeys.notFresh');
export const deletedMessage = (): string => t('profile.passkeys.deleted');
