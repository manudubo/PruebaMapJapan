/**
 * The words of the account export and deletion (ACC-01), apart from accountDelete.ts so the profile page only
 * loads them with the dialogs (bundle budget). Each message says whether anything was deleted and what to do
 * next, and never shows the raw server text.
 */
import { ApiError } from '@/api/client';

export type DeleteFailure =
  | 'reauth'
  | 'mismatch'
  | 'rate'
  | 'unavailable'
  | 'in_progress'
  | 'session'
  | 'network'
  | 'other';

export function classifyDeleteFailure(err: unknown): DeleteFailure {
  if (!(err instanceof ApiError)) return 'network';
  if (err.status === 401) return 'session';
  if (err.status === 403 && err.code === 'reauth_required') return 'reauth';
  if (err.status === 422) return 'mismatch';
  if (err.status === 429) return 'rate';
  if (err.status === 503) return 'unavailable';
  if (err.status === 409 && err.code === 'account_deleting') return 'in_progress';
  return 'other';
}

/** Honest messages: each says whether anything was deleted and what to do next. Never the raw server text. */
export const DELETE_MESSAGES: Record<DeleteFailure, string> = {
  reauth: 'Your sign-in is too old to delete an account. Nothing was deleted. Sign in again to continue.',
  mismatch: 'That is not the address of this account. Nothing was deleted.',
  rate: 'Too many attempts. Nothing was deleted. Wait an hour and try again.',
  unavailable: 'Deleting accounts is not available right now. Nothing was deleted. Try again later, or ask the person who runs this site.',
  in_progress: 'A deletion of this account is already in progress. It cannot be used any more and will be finished by itself.',
  session: 'Your session has ended. Sign in again, then try again. Nothing was deleted.',
  network: 'Could not reach the server. Nothing was deleted. Check your connection and try again.',
  other: 'Something went wrong. We could not tell whether the account was deleted. Reload the page: if you can still see your trips, nothing was deleted, and you can try again.',
};

export const EXPORT_MESSAGES = {
  ok: 'Your data was downloaded as a JSON file.',
  rate: 'Too many exports for now. Wait a while and try again.',
  large: 'Your data is too large to export in one file. Ask the person who runs this site.',
  failed: 'Could not export your data. Try again in a moment.',
  network: 'Could not reach the server. Check your connection and try again.',
} as const;

export function exportFailureMessage(err: unknown): string {
  if (!(err instanceof ApiError)) return EXPORT_MESSAGES.network;
  if (err.status === 429) return EXPORT_MESSAGES.rate;
  if (err.status === 413) return EXPORT_MESSAGES.large;
  return EXPORT_MESSAGES.failed;
}

