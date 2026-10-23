import { describe, it, expect } from 'vitest';
import { renderTodayCard, todayCardState } from '@/modules/todayCard';
import type { ApiDestination, ApiTrip } from '@/types';

// F7: the card above trip.html. "Today" is the viewer's LOCAL calendar day (see modules/todayCard.ts),
// so every instant below is built from local components, never from a UTC string.
const at = (y: number, m: number, d: number, h = 12, min = 0): Date => new Date(y, m - 1, d, h, min, 0);

const activity = (name: string) => ({
  id: name, name, lat: 35, lng: 139, notes: null, is_optional: false, is_generic: false,
  maps_url: null, order_index: 0, time: null,
});

function dest(over: Partial<ApiDestination> = {}): ApiDestination {
  return {
    id: 'd1', trip_id: 't1', city_name: 'Tokyo', country: 'Japan', start_date: '2027-03-10', end_date: '2027-03-12',
    lat: 35.6, lng: 139.7, zoom_level: 12, order_index: 0, days: [], ...over,
  };
}

function trip(destinations: ApiDestination[], over: Partial<ApiTrip> = {}): ApiTrip {
  return {
    id: 't1', user_id: 'u', name: 'Trip', description: null, start_date: null, end_date: null,
    cover_image_url: null, is_public: false, public_slug: null, destinations, ...over,
  };
}

// Tokyo 10-12 Mar, Kyoto 13-15 Mar 2027.
const TRIP = trip([
  dest({
    days: [
      { id: 'x1', date: '2027-03-11', label: null, color_hex: null, order_index: 0, activities: [activity('Senso-ji'), activity('Ueno Park')] },
    ],
  }),
  dest({ id: 'd2', city_name: 'Kyoto', start_date: '2027-03-13', end_date: '2027-03-15', order_index: 1 }),
]);

function render(t: ApiTrip, now: Date): { el: HTMLElement; text: string } {
  const el = document.createElement('div');
  el.hidden = true;
  renderTodayCard(el, t, now);
  return { el, text: el.textContent ?? '' };
}

describe('F7 today card: state by date', () => {
  it.each([
    ['long before', at(2027, 1, 1), 'upcoming'],
    ['the day before, 23:59', at(2027, 3, 9, 23, 59), 'upcoming'],
    ['first day, 00:00', at(2027, 3, 10, 0, 0), 'active'],
    ['a middle day', at(2027, 3, 12), 'active'],
    ['the last day, 23:59 (end of day)', at(2027, 3, 15, 23, 59), 'active'],
    ['the day after the last, 00:00', at(2027, 3, 16, 0, 0), 'hidden'],
    ['long after', at(2028, 1, 1), 'hidden'],
  ] as const)('%s -> %s', (_label, now, expected) => {
    expect(todayCardState(TRIP, now)).toBe(expected);
  });

  it('is hidden for an undated trip', () => {
    expect(todayCardState(trip([dest({ start_date: null, end_date: null })]), at(2027, 3, 10))).toBe('hidden');
  });

  it('is hidden in a gap between two stops of an active trip', () => {
    const gap = trip([
      dest({ start_date: '2027-03-10', end_date: '2027-03-11' }),
      dest({ id: 'd2', city_name: 'Kyoto', start_date: '2027-03-14', end_date: '2027-03-15', order_index: 1 }),
    ]);
    expect(todayCardState(gap, at(2027, 3, 12))).toBe('hidden');
  });
});

describe('F7 today card: not started', () => {
  it('shows the days left and the first stop, with an inline SVG icon', () => {
    const { el, text } = render(TRIP, at(2027, 3, 5));
    expect(el.hidden).toBe(false);
    expect(el.querySelector('h2')?.textContent).toBe('Trip starts in 5 days');
    expect(text).toContain('First stop: Tokyo, 10–12 Mar');
    expect(el.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });

  it('says "tomorrow" the day before, even at 23:59', () => {
    expect(render(TRIP, at(2027, 3, 9, 23, 59)).el.querySelector('h2')?.textContent).toBe('Trip starts tomorrow');
    expect(render(TRIP, at(2027, 3, 9, 0, 0)).el.querySelector('h2')?.textContent).toBe('Trip starts tomorrow');
  });

  it('names the earliest stop even when the API lists them out of order', () => {
    const shuffled = trip([...TRIP.destinations].reverse());
    expect(render(shuffled, at(2027, 3, 1)).text).toContain('First stop: Tokyo');
  });

  it('works with no stops (trip dates only): countdown without a city line', () => {
    const bare = trip([], { start_date: '2027-03-10', end_date: '2027-03-15' });
    const { el, text } = render(bare, at(2027, 3, 1));
    expect(el.hidden).toBe(false);
    expect(text).toBe('Trip starts in 9 days');
  });

  it('escapes the city name', () => {
    const t = trip([dest({ city_name: '<img src=x onerror=alert(1)>' })]);
    const { el } = render(t, at(2027, 3, 1));
    expect(el.querySelector('img')).toBeNull();
  });

  it('is static: no timer region and no aria-live, so a screen reader is not interrupted', () => {
    const { el } = render(TRIP, at(2027, 3, 5));
    expect(el.querySelector('[aria-live],[role="timer"],[role="status"],[role="alert"]')).toBeNull();
  });
});

describe('F7 today card: active (the existing card still renders)', () => {
  it('shows "Today in <city>" with the activities of today', () => {
    const { el, text } = render(TRIP, at(2027, 3, 11));
    expect(el.hidden).toBe(false);
    expect(el.querySelector('h2')?.textContent).toBe('Today in Tokyo');
    expect([...el.querySelectorAll('.today-activities li')].map((li) => li.textContent)).toEqual(['Senso-ji', 'Ueno Park']);
    expect(text).not.toContain('Trip starts');
  });

  it('says so when the day has nothing planned', () => {
    const { el } = render(TRIP, at(2027, 3, 10));
    expect(el.querySelector('.today-activities')?.textContent).toBe('No activities planned yet.');
  });

  it('follows the stop: last day of Tokyo, first day of Kyoto', () => {
    expect(render(TRIP, at(2027, 3, 12, 23, 59)).el.querySelector('h2')?.textContent).toBe('Today in Tokyo');
    expect(render(TRIP, at(2027, 3, 13, 0, 0)).el.querySelector('h2')?.textContent).toBe('Today in Kyoto');
  });

  it('uses the n-th saved day when day dates are not the calendar key', () => {
    const t = trip([
      dest({
        days: [
          { id: 'a', date: '', label: null, color_hex: null, order_index: 0, activities: [activity('Day one')] },
          { id: 'b', date: '', label: null, color_hex: null, order_index: 1, activities: [activity('Day two')] },
        ],
      }),
    ]);
    expect(render(t, at(2027, 3, 11)).el.querySelector('.today-activities li')?.textContent).toBe('Day two');
  });
});

describe('F7 today card: finished', () => {
  it('shows no countdown and hides (and empties) a card that was there', () => {
    const el = document.createElement('div');
    renderTodayCard(el, TRIP, at(2027, 3, 11));
    expect(el.hidden).toBe(false);
    renderTodayCard(el, TRIP, at(2027, 3, 16));
    expect(el.hidden).toBe(true);
    expect(el.innerHTML).toBe('');
  });
});
