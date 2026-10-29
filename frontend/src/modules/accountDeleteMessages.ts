/**
 * The words of the account export and deletion (ACC-01), apart from accountDelete.ts so the profile page only
 * loads them with the dialogs (bundle budget). Each message says whether anything was deleted and what to do
 * next, and never shows the raw server text.
 */
import { ApiError } from '@/api/client';
import { t, type MessageKey } from '@/i18n';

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

const DELETE_KEYS = {
  reauth: 'accountDelete.failure.reauth',
  mismatch: 'accountDelete.failure.mismatch',
  rate: 'accountDelete.failure.rate',
  unavailable: 'accountDelete.failure.unavailable',
  in_progress: 'accountDelete.failure.inProgress',
  session: 'accountDelete.failure.session',
  network: 'accountDelete.failure.network',
  other: 'accountDelete.failure.other',
} as const satisfies Record<DeleteFailure, MessageKey>;

const EXPORT_KEYS = {
  ok: 'accountDelete.export.ok',
  rate: 'accountDelete.export.rate',
  large: 'accountDelete.export.large',
  failed: 'accountDelete.export.failed',
  network: 'common.network',
} as const satisfies Record<string, MessageKey>;

/** Object whose properties read the catalog when asked, so the language is the one active at that moment. */
function lazyMessages<K extends string>(keys: Record<K, MessageKey>): Readonly<Record<K, string>> {
  const out = {} as Record<K, string>;
  for (const name of Object.keys(keys) as K[]) Object.defineProperty(out, name, { enumerable: true, get: () => t(keys[name]) });
  return out;
}

/** Honest messages: each says whether anything was deleted and what to do next. Never the raw server text. */
export const DELETE_MESSAGES = lazyMessages<DeleteFailure>(DELETE_KEYS);

export const EXPORT_MESSAGES = lazyMessages<keyof typeof EXPORT_KEYS>(EXPORT_KEYS);

export function exportFailureMessage(err: unknown): string {
  if (!(err instanceof ApiError)) return EXPORT_MESSAGES.network;
  if (err.status === 429) return EXPORT_MESSAGES.rate;
  if (err.status === 413) return EXPORT_MESSAGES.large;
  return EXPORT_MESSAGES.failed;
}

