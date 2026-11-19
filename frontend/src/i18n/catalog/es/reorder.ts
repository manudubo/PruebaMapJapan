import type { CatalogOf } from '../types';
import type { en } from '../en/reorder';

/** Spanish (voseo), area `reorder`. Typed against the English area: a missing key is a compile error. */
export const es: CatalogOf<typeof en> = {
  'reorder.bar': 'Modo reordenar',
  'reorder.hint': 'Arrastrá el asa o usá las flechas.',
  'reorder.undo': 'Deshacer movimiento',
  'reorder.done': 'Listo',
  'reorder.on': 'El modo reordenar está activado. Arrastrá un asa o usá las flechas y después tocá Listo.',
  'reorder.off': 'El modo reordenar está desactivado.',
  'reorder.undone': 'Se deshizo el movimiento. {name} está en la posición {n} de {total}.',
};
