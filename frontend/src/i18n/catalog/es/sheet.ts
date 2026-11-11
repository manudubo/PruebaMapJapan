import type { CatalogOf } from '../types';
import type { en } from '../en/sheet';

/** Spanish (voseo), area `sheet`. Typed against the English area: a missing key is a compile error. */
export const es: CatalogOf<typeof en> = {
  'sheet.close': 'Cerrar',
};
