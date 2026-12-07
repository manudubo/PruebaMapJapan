import type { CatalogValue } from '../types';

/**
 * English, area `hints`: the day hints and Sort by proximity (V4-07, pages/trip-edit/views/dayHints.ts), loaded with that
 * chunk when a day has two places or more. Keys are flat, `hints.element`. Add a key here first, then its Spanish in `../es/hints.ts`.
 */
export const en = {
  'hints.region': 'Hints for this day',
  'hints.count': { one: '{n} hint', other: '{n} hints' },
  'hints.stops': 'This day has {n} places, more than the {max} that usually fit.',
  'hints.stopsWhy': 'Why: with more than {max} places there is little time at each one. You could move some to another day. This is only a hint.',
  'hints.hours': 'This day looks like about {hours} hours, more than {max}.',
  'hints.hoursWhy': 'Why: counted as one hour per place plus the estimated travel between places, or the span of the times you set. An estimate.',
  'hints.transfer': 'About {min} min between {from} and {to}.',
  'hints.transferWhy': 'Why: {km} apart in a straight line is about {min} min by transit, more than {limit} min. An estimate, not live times. If it is a day trip, ignore this.',
  'hints.dismiss': 'Dismiss',
  'hints.dismissLabel': 'Dismiss hint: {hint}',
  'hints.dismissed': 'Hint dismissed.',
  'hints.sort': 'Sort by proximity',
  'hints.sortWhy': 'Proposes an order that goes to the nearest place each time. Places with a time or without a location stay where they are. You see it first and can undo it.',
  'hints.previewTitle': 'Proposed order',
  'hints.before': 'Now',
  'hints.after': 'Proposed',
  'hints.stays': 'stays here',
  'hints.saving': 'About {before} now, {after} after: {saved} less (straight lines between places).',
  'hints.apply': 'Apply this order',
  'hints.applied': 'Sorted {n} places by proximity. Undo is available.',
  'hints.previewOpen': 'Showing the proposed order. Apply it or cancel.',
  'hints.why.near': 'Near {place}, about {distance} away',
  'hints.why.room': { one: 'Fits a free slot: this day has only {n} place', other: 'Fits a free slot: this day has only {n} places' },
  'hints.why.city': 'Around the city centre, {distance} away',
  'hints.why.cityOnly': 'A well-known place around {city}',
} as const satisfies Record<string, CatalogValue>;
