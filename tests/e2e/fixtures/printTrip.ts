import { city, day, trip } from './mockTripView';

/**
 * A Lisboa / Oporto trip for the print specs: two cities, hotels with check-in and check-out, timed and untimed
 * stops, a long note, an optional place, places added by somebody else and by the viewer, and one train leg.
 * Dates are fixed (never today's) so the printed pages are the same on every run.
 */
export const PRINT_SLUG = 'c0ffee00-1111-4222-8333-444455556666';
const lisbon = 'Lisboa';
const porto = 'Oporto';

export const LONG_NOTE =
  'Book the 10:30 tram in advance, bring cash for the viewpoint and leave the afternoon free for the castle walls and the old town streets nearby.';

export function lisbonPortoTrip(over: Record<string, unknown> = {}) {
  const t = trip(
    {
      id: 41,
      name: 'Lisboa y Oporto, primavera',
      description: 'Five days of tiles, trams and custard tarts.',
      start_date: '2031-04-10',
      end_date: '2031-04-14',
      is_public: true,
      public_slug: PRINT_SLUG,
      ...over,
    },
    [
      city({
        name: lisbon, lat: 38.7223, lng: -9.1393, start: '2031-04-10', end: '2031-04-12',
        hotel: { name: 'Hotel Avenida Palace', lat: 38.7149, lng: -9.1403 },
        days: [
          day('2031-04-10', 'Fri 10', '#ff3b30', [
            { name: 'Check-in Hotel Avenida Palace', lat: 38.7149, lng: -9.1403, time: '14:00' },
            { name: 'Alfama walk', lat: 38.7139, lng: -9.1334, notes: LONG_NOTE, time: '16:30' },
            { name: 'Miradouro da Senhora do Monte', lat: 38.7195, lng: -9.1327 },
          ]),
          day('2031-04-11', 'Sat 11', '#ff9500', [
            { name: 'Torre de Belem', lat: 38.6916, lng: -9.2160, time: '10:00' },
            { name: 'Pasteis de Belem', lat: 38.6975, lng: -9.2033, notes: 'Queue is shorter before noon', time: '11:30' },
            { name: 'LX Factory', lat: 38.7032, lng: -9.1780, optional: true },
          ]),
          day('2031-04-12', 'Sun 12', '#ffcc00', [{ name: 'Sintra day trip', lat: 38.7978, lng: -9.3881, notes: 'Train from Rossio' }]),
        ],
      }, 0),
      city({
        name: porto, lat: 41.1579, lng: -8.6291, start: '2031-04-12', end: '2031-04-14',
        hotel: { name: 'Pestana Vintage Porto', lat: 41.1403, lng: -8.6147 },
        days: [
          day('2031-04-13', 'Mon 13', '#34c759', [
            { name: 'Livraria Lello', lat: 41.1469, lng: -8.6153, time: '09:30' },
            { name: 'Ribeira', lat: 41.1405, lng: -8.6112 },
            { name: 'Port cellar tour', lat: 41.1374, lng: -8.6165, notes: 'Reserved for two', time: '17:00' },
          ]),
          day('2031-04-14', 'Tue 14', '#5ac8fa', [{ name: 'Sao Bento station', lat: 41.1456, lng: -8.6106 }]),
        ],
      }, 1),
    ],
  );
  // Check-in and check-out of the hotels (the builder leaves them null).
  (t.destinations[0]!.hotel as Record<string, unknown>)['check_in_date'] = '2031-04-10';
  (t.destinations[0]!.hotel as Record<string, unknown>)['check_out_date'] = '2031-04-12';
  (t.destinations[1]!.hotel as Record<string, unknown>)['check_in_date'] = '2031-04-12';
  (t.destinations[1]!.hotel as Record<string, unknown>)['check_out_date'] = '2031-04-14';
  return t;
}

/** The same trip with places added by the viewer and by a collaborator (a shared trip, GET /trips/:id). */
export function sharedLisbonPortoTrip(over: Record<string, unknown> = {}) {
  const t = lisbonPortoTrip(over);
  const days = t.destinations[0]!.days as Array<{ activities: Array<Record<string, unknown>> }>;
  for (const a of days[0]!.activities) { a['added_by_name'] = 'Ana'; a['added_by_you'] = true; }
  days[1]!.activities[0]!['added_by_name'] = 'Marta';
  days[1]!.activities[0]!['added_by_you'] = false;
  return t;
}
