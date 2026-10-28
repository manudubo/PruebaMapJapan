import type { CatalogValue } from './types';

/**
 * English, the source of truth and the default language. Keys are flat, `area.element.detail`.
 * `{name}` placeholders are filled by `t(key, { name })`; plural messages use `{ one, other }` and `{n}`.
 * Add a key here first, then its Spanish in `es.ts` (the compiler insists).
 */
export const en = {
  // Shared
  'common.notifications': 'Notifications',
  'common.dismiss': 'Dismiss',
  'common.unexpectedError': 'An unexpected error occurred',
} as const satisfies Record<string, CatalogValue>;
