import type { CatalogOf } from '../types';
import type { en } from '../en/mapsheet';

/** Spanish (voseo), area `mapsheet`. Typed against the English area: a missing key is a compile error. */
export const es: CatalogOf<typeof en> = {
  'mapsheet.region': 'Lista del día',
  'mapsheet.handle': '{summary}, lista del día, {position}',
  'mapsheet.pos.closed': 'cerrada',
  'mapsheet.pos.half': 'abierta a la mitad',
  'mapsheet.pos.full': 'abierta del todo',
  'mapsheet.up': 'Subir',
  'mapsheet.upSr': 'subir la lista del día',
  'mapsheet.down': 'Bajar',
  'mapsheet.downSr': 'bajar la lista del día',
  'mapsheet.empty': 'todavía no hay lugares',
  'mapsheet.said': 'Lista del día {position}.',
  'mapsheet.noDay': 'Lista del día',
};
