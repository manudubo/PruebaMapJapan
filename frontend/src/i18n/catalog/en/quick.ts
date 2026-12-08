import type { CatalogValue } from '../types';

/**
 * English, area `quick`: the date shortcuts (modules/dateShortcuts.ts) and the typed time (modules/typedTime.ts) of
 * WP-07. Keys are flat, `quick.element.detail`; `{name}` placeholders, plural messages `{ one, other }`.
 * Add a key here first, then its Spanish in `../es/quick.ts` (the compiler insists).
 */
export const en = {
  'quick.start.group': 'Start date shortcuts',
  'quick.start.today': 'Today',
  'quick.start.nextMonday': 'Next Monday',
  'quick.start.nextMonth': 'Next month',
  'quick.length.group': 'Length shortcuts',
  'quick.length.week': { one: '{n} week', other: '{n} weeks' },
  'quick.length.custom': 'Days',
  'quick.length.invalid': 'Enter a number of days from 1 to 366.',
  'quick.pick': 'Pick dates',
  'quick.applied': 'Dates set: {start} to {end}.',
  'quick.time.type': 'Type times',
  'quick.time.picker': 'Use the time picker',
  'quick.time.hint': 'Type a time like 0930, or 9:30 pm.',
  'quick.time.placeholder': 'HH:MM',
  'quick.time.errFormat': 'Use a time like 09:30 or 9:30 pm.',
  'quick.time.errHour': 'Hours go from 00 to 23, or from 1 to 12 with am or pm.',
  'quick.time.errMinute': 'Minutes go from 00 to 59.',
} as const satisfies Record<string, CatalogValue>;
