import type { CatalogValue } from '../types';

/**
 * English, area `trips`: Shared by the dashboard, the trip page and the editor: trip summaries, trip errors, form validation, transport kinds.
 * Keys are flat, `area.element.detail`; `{name}` placeholders, plural messages `{ one, other }`.
 * Add a key here first, then its Spanish in `../es/trips.ts` (the compiler insists).
 */
export const en = {
  // Trip form validation (pages/trip-edit/model.ts), shown by the dashboard dialog and the editor
  'validation.nameRequired': 'Give your trip a name.',
  'validation.nameNul': 'The name has a character that cannot be saved.',
  'validation.nameTooLong': 'Keep the name under {max} characters.',
  'validation.nameCheck': 'Check the trip name.',
  'validation.startInvalid': 'Enter a valid start date.',
  'validation.endInvalid': 'Enter a valid end date.',
  'validation.year': 'The year must have four digits, from 0001 to 9999.',
  'validation.endBeforeStart': 'The trip cannot end before it starts.',
  'validation.coverScheme': 'The link must start with http:// or https://',
  'validation.descriptionNul': 'The description has a character that cannot be saved.',
  'cards.noDates': 'Dates not set yet',
  'cards.glance': 'Trip at a glance',

  // Trip summaries shared by the dashboard cards and the trip page (modules/tripView.ts)
  'trip.phase.undated': 'No dates yet',
  'trip.phase.tomorrow': 'Tomorrow',
  'trip.phase.inDays': { one: 'In {n} day', other: 'In {n} days' },
  'trip.phase.completed': 'Completed',
  'trip.phase.dayOf': 'Day {n} of {total}',
  'trip.count.days': { one: '{n} day', other: '{n} days' },
  'trip.count.places': { one: '{n} place', other: '{n} places' },
  'trip.group.active': 'In progress',
  'trip.group.upcoming': 'Upcoming',
  'trip.group.undated': 'No dates yet',
  'trip.group.past': 'Past trips',
  'trip.range.from': 'From {date}',
  'trip.range.until': 'Until {date}',
  'trip.stop.fallback': 'Stop {n}',
  'trip.stop.return': '{name} (return)',
  'trip.stop.visit': '{name} (visit {n})',

  // Deleted-trip notice (modules/tripDeletedNotice.ts)
  'tripDeleted.named': 'Trip “{name}” was deleted',
  'tripDeleted.plain': 'Trip deleted',
  'tripPage.noAccess': "You don't have access to this trip. Ask the owner for the public link.",

  // Why a trip could not be loaded (modules/tripView.ts describeTripError)
  'tripError.session.title': 'Session expired',
  'tripError.session.message': 'Your session ended. Sign in to continue.',
  'tripError.shared.title': 'Shared trip not available',
  'tripError.shared.message': 'This link is not valid, or the owner has stopped sharing the trip.',
  'tripError.notFound.title': 'Trip not found',
  'tripError.notFound.message': "This trip doesn't exist, or you don't have access to it. Ask the owner for the public link.",
  'tripError.forbidden.title': 'No access to this trip',
  'tripError.unavailable.title': "Couldn't load the trip",
  'tripError.unavailable.message': 'The server did not answer as expected. Check your connection and try again.',

  // Legs between stops (modules/transits.ts, modules/transitView.ts)
  'transit.mode.flight': 'Flight',
  'transit.mode.train': 'Train',
  'transit.mode.bus': 'Bus',
  'transit.mode.car': 'Car',
  'transit.mode.ferry': 'Ferry',
  'transit.mode.other': 'Other',
  'transit.mode.unknown': 'Transport',
  'transit.arrives': 'Arrives {when}',
  'transit.arrivesAt': '{day}, arrives {time}',
  'transit.range': '{from} to {to}',
} as const satisfies Record<string, CatalogValue>;
