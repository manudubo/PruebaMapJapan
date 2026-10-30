import { activityRow, dayRow, destinationRow, hotelRow, meRow, tripDetail } from './apiRows';

/** Default trip of mockApi(): rows shaped like the real backend's (see apiRows.ts, fake-fidelity.spec.ts). */
export const mockTrip = tripDetail(
  { id: 1, name: 'Test Trip', start_date: '2026-01-01', end_date: '2026-01-10', is_public: true },
  [
    {
      ...destinationRow({
        id: 1, trip_id: 1, city_name: 'Tokyo', country: 'Japan', lat: 35.6762, lng: 139.6503, zoom_level: 13,
        start_date: '2026-01-01', end_date: '2026-01-05', order_index: 0,
      }),
      hotel: hotelRow({
        id: 1, destination_id: 1, name: 'Test Hotel', lat: 35.6762, lng: 139.6503,
        check_in_date: '2026-01-01', check_out_date: '2026-01-05',
      }),
      days: [
        {
          ...dayRow({ id: 1, destination_id: 1, date: '2026-01-01', label: 'Day 1', color_hex: '#FF6B6B', order_index: 0 }),
          activities: [
            activityRow({
              id: 1, day_id: 1, name: 'Senso-ji Temple', lat: 35.7148, lng: 139.7967, notes: 'Famous temple', order_index: 0,
            }),
          ],
        },
      ],
    },
  ],
);

export const mockTripsApiResponse = {
  success: true,
  data: [mockTrip],
};

export const mockSingleTripApiResponse = {
  success: true,
  data: mockTrip,
};

export const mockUserApiResponse = {
  success: true,
  data: meRow({ id: 1, keycloak_id: 'test-user-id', email: 'test@example.com', name: 'Test User' }),
};

type MockDestination = {
  city_name?: string;
  lat?: unknown;
  lng?: unknown;
  order_index?: number;
  start_date?: string | null;
  end_date?: string | null;
  days?: Array<{ activities?: unknown[] }>;
};

/**
 * A trip as GET /api/trips returns it: the row without `destinations`, plus the summary the
 * dashboard cards read (counts and the ordered route). Mirrors backend getTripListByUser; the
 * nested tree only exists on GET /api/trips/:id.
 */
export function toTripListItem(trip: unknown): Record<string, unknown> {
  // The tree, the legs and the caller's role/permissions exist only on GET /api/trips/:id.
  const { destinations, transits: _legs, role: _role, permissions: _permissions, ...row } = trip as { destinations?: MockDestination[] } & Record<string, unknown>;
  const dests = (destinations ?? []).slice().sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));
  const days = dests.flatMap((d) => d.days ?? []);
  return {
    ...row,
    destination_count: dests.length,
    day_count: days.length,
    activity_count: days.reduce((n, d) => n + (d.activities?.length ?? 0), 0),
    route: dests.map((d, i) => ({
      city_name: d.city_name,
      lat: d.lat ?? null,
      lng: d.lng ?? null,
      order_index: d.order_index ?? i,
      start_date: d.start_date ?? null,
      end_date: d.end_date ?? null,
    })),
  };
}
