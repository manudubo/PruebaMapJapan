import type { CatalogValue } from '../types';

/**
 * English, area `sheet`: texts shared by every sheet (the bottom-sheet / centred dialog primitive, modules/sheet.ts).
 * Keys are flat, `area.element.detail`; `{name}` placeholders, plural messages `{ one, other }`.
 * Add a key here first, then its Spanish in `../es/sheet.ts` (the compiler insists).
 */
export const en = {
  'sheet.close': 'Close',
} as const satisfies Record<string, CatalogValue>;
