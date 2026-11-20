import type { CatalogValue } from '../types';

/**
 * English, area `addplace`: the trip editor's add-place helpers of WP-13 (pages/trip-edit/addPlace.ts): the confirmation row
 * with Change day and Undo, Near me and Paste a Google Maps link. The location sentences are the WP-11 ones (area `queue`,
 * `queue.add.*`), loaded with this area so the wording stays in one place. Keys are flat, `addplace.element.detail`; `{name}`
 * placeholders. Add a key here first, then its Spanish in `../es/addplace.ts` (the compiler insists).
 */
export const en = {
  'addplace.added': 'Added {name} to {day}.',
  'addplace.addedNear': 'Added a pin at your location to {day}. Give it a name.',
  'addplace.moved': 'Moved {name} to {day}.',
  'addplace.removed': 'Removed {name}.',
  'addplace.changeDay': 'Change day',
  'addplace.undo': 'Undo',
  'addplace.pickDay': 'Move to which day?',
  'addplace.dayOption': 'Move {name} to {day}',
  'addplace.nearMe': 'Near me',
  'addplace.pasteLink': 'Paste a Google Maps link',
  'addplace.linkEmpty': 'The clipboard has no Google Maps link. Copy one in Google Maps, or paste it in the search box above.',
  'addplace.linkBlocked': 'This browser did not let the app read the clipboard. Paste the link in the search box above.',
  'addplace.linkShort': 'That is a short link and only Google can open it. Open it in Google Maps and copy the long link from the address bar, or search by name.',
} as const satisfies Record<string, CatalogValue>;
