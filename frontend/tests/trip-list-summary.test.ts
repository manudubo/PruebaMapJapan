import { describe, it, expect } from 'vitest';
import { renderTripCard } from '@/pages/tripCards';
import { buildTripStops, describeCounts, summarizeTrip, tripDateSpan } from '@/modules/tripView';
import type { ApiRouteStop, ApiTrip } from '@/types';

/**
 * GET /trips returns bare rows plus a summary (destination_count, day_count, activity_count,
 * route), never the nested destinations. These cases use that real list shape.
 */

const NOW = new Date(2027, 1, 10, 12);

const stop = (city_name: string, order_index: number, over: Partial<ApiRouteStop> = {}): ApiRouteStop => ({
  city_name, lat: '35.6762000', lng: '139.6503000', order_index, start_date: null, end_date: null, ...over,
});

function listRow(route: ApiRouteStop[], over: Partial<ApiTrip> = {}): ApiTrip {
  const row: Record<string, unknown> = {
    id: '5', user_id: 'u', name: 'Japan', description: null, start_date: '2027-03-01', end_date: '2027-03-08',
    cover_image_url: null, is_public: false, public_slug: null,
    destination_count: route.length, day_count: 0, activity_count: 0, route,
    ...over,
  };
  return row as unknown as ApiTrip;
}

const meta = (card: HTMLElement) => [...card.querySelectorAll('.trip-card-meta li')].map((l) => l.textContent);
const chips = (card: HTMLElement) => [...card.querySelectorAll('.trip-card-route li')].map((l) => l.textContent);

describe('trip card from the list summary', () => {
  it('many cities: counts come from the summary and the route lists every city in order', () => {
    const trip = listRow([stop('Kyoto', 1), stop('Tokyo', 0), stop('Osaka', 2)], { day_count: 6, activity_count: 5 });
    const card = renderTripCard(trip, NOW);
    expect(meta(card)).toEqual(['3 cities', '8 days', '5 places']);
    expect(chips(card)).toEqual(['Tokyo', 'Kyoto', 'Osaka']);
  });

  it('one city reads "1 city, 1 place" and shows a single route chip', () => {
    const card = renderTripCard(listRow([stop('Tokyo', 0)], { activity_count: 1 }), NOW);
    expect(meta(card)[0]).toBe('1 city');
    expect(meta(card)[2]).toBe('1 place');
    expect(chips(card)).toEqual(['Tokyo']);
  });

  it('no destinations: zero counts and no route strip', () => {
    const card = renderTripCard(listRow([]), NOW);
    expect(meta(card)).toEqual([]);
    expect(card.querySelector('.trip-card-hint')?.textContent).toBe('No stops yet. Use Edit to add a city.');
    expect(card.querySelector('.trip-card-route')).toBeNull();
  });

  it('null coordinates do not hide the stop: the city still counts and is in the route', () => {
    const trip = listRow([stop('Tokyo', 0, { lat: null, lng: null }), stop('Kyoto', 1)]);
    const stops = buildTripStops(trip);
    expect(stops.map((s) => [s.name, s.coords])).toEqual([['Tokyo', null], ['Kyoto', [35.6762, 139.6503]]]);
    expect(chips(renderTripCard(trip, NOW))).toEqual(['Tokyo', 'Kyoto']);
  });

  it('a repeated city keeps its return-visit label', () => {
    expect(buildTripStops(listRow([stop('Tokyo', 0), stop('Kyoto', 1), stop('Tokyo', 2)])).map((s) => s.label))
      .toEqual(['Tokyo', 'Kyoto', 'Tokyo (return)']);
  });

  it('an undated trip takes its dates from the route stops', () => {
    const trip = listRow(
      [
        stop('Tokyo', 0, { start_date: '2027-03-01', end_date: '2027-03-03' }),
        stop('Kyoto', 1, { start_date: '2027-03-03', end_date: '2027-03-06' }),
      ],
      { start_date: null, end_date: null },
    );
    expect(tripDateSpan(trip)).toEqual({ start: '2027-03-01', end: '2027-03-06' });
    expect(summarizeTrip(trip, NOW).phase).toBe('upcoming');
  });

  it('saved-day count is used when the trip has no dates', () => {
    const trip = listRow([stop('Tokyo', 0)], { start_date: null, end_date: null, day_count: 4, activity_count: 9 });
    expect(describeCounts(summarizeTrip(trip, NOW))).toEqual(['1 city', '4 days', '9 places']);
  });

  it('an old backend (no summary at all) degrades to zero counts without throwing', () => {
    const bare = {
      id: '5', user_id: 'u', name: 'Old', description: null, start_date: null, end_date: null,
      cover_image_url: null, is_public: false, public_slug: null,
    } as unknown as ApiTrip;
    const card = renderTripCard(bare, NOW);
    expect(meta(card)).toEqual([]);
    expect(card.querySelector('.trip-card-route')).toBeNull();
  });

  it('the nested shape of the detail endpoint still wins over a summary', () => {
    const nested = listRow([stop('Ignored', 0)], {
      destinations: [{
        id: 'd', trip_id: '5', city_name: 'Tokyo', country: 'Japan', start_date: null, end_date: null,
        lat: 1, lng: 2, zoom_level: 12, order_index: 0, days: [],
      }],
    });
    expect(buildTripStops(nested).map((s) => s.name)).toEqual(['Tokyo']);
    expect(summarizeTrip(nested, NOW).cityCount).toBe(1);
  });
});
