import type { CatalogValue } from '../types';

/**
 * English, area `reorder`: the text of the Reorder mode's own bar (WP-14, pages/trip-edit/views/reorderMode.ts), loaded
 * with that mode when someone turns it on. The words the handle and the keyboard pick-up need before then are in `editor`.
 * Keys are flat, `reorder.element`; `{name}` placeholders. Add a key here first, then its Spanish in `../es/reorder.ts`.
 */
export const en = {
  'reorder.bar': 'Reorder mode',
  'reorder.hint': 'Drag a handle, or use the arrows.',
  'reorder.undo': 'Undo move',
  'reorder.done': 'Done',
  'reorder.on': 'Reorder mode is on. Drag a handle or use the arrows, then press Done.',
  'reorder.off': 'Reorder mode is off.',
  'reorder.undone': 'Move undone. {name} is at position {n} of {total}.',
} as const satisfies Record<string, CatalogValue>;
