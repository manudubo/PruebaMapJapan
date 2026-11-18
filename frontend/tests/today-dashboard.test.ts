// WP-09: the dashboard's Today card links to today's city and day, the "Hoy" shortcut brings it into view,
// and with the build switch off both behave exactly as before.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/auth/keycloak', () => ({
  keycloak: { login: vi.fn() },
  loginRedirectUri: vi.fn(() => 'https://app.test/dashboard.html'),
  hasSessionHint: vi.fn(() => false),
  initKeycloak: vi.fn(() => new Promise(() => {})),
  retryAuth: vi.fn(),
  getAuthStatus: vi.fn().mockReturnValue('pending'),
  getAuthUnavailableReason: vi.fn().mockReturnValue(null),
  onAuthStatusChange: vi.fn().mockReturnValue(() => {}),
  getUserInfo: vi.fn().mockReturnValue(null),
  getTokenParsed: vi.fn(),
  getToken: vi.fn(),
  login: vi.fn(),
}));
vi.mock('@/components/Navbar', () => ({}));
vi.mock('@/components/SearchBar', () => ({}));
vi.mock('@/modules/passkeyCampaign', () => ({ checkPasskeyCampaign: vi.fn(), createPrefsStore: vi.fn(), runNewUserOnboarding: vi.fn() }));
vi.mock('@/api/client', () => ({
  getMe: vi.fn(),
  getMyTrips: vi.fn(),
  createTrip: vi.fn(),
  updateMe: vi.fn(),
  EMAIL_NOT_VERIFIED_EVENT: 'travelmap:email-not-verified',
  ApiError: class ApiError extends Error {},
  apiUrl: (p: string) => `http://localhost/api${p}`,
}));

import { focusTodayFromShortcut, renderTodayWidget, todayHref } from '@/pages/dashboard';
import { setLocale } from '@/i18n/locale';
import type { ApiTrip } from '@/types';

const stop = (city: string, start: string | null, end: string | null, order: number) => ({
  city_name: city, lat: 35, lng: 135, order_index: order, start_date: start, end_date: end,
});

// Listed out of order on purpose: the trip page sorts by date, and destIndex is a position in that order.
function trip(over: Partial<ApiTrip> = {}): ApiTrip {
  return {
    id: '5', user_id: 'u', name: 'Japan', description: null, start_date: '2027-03-01', end_date: '2027-03-08',
    cover_image_url: null, is_public: false, public_slug: null, destinations: [],
    route: [stop('Kyoto', '2027-03-04', '2027-03-08', 0), stop('Tokyo', '2027-03-01', '2027-03-03', 1)],
    ...over,
  };
}

const widget = (): HTMLElement => document.getElementById('today-widget')!;
const cta = (): HTMLAnchorElement => widget().querySelector<HTMLAnchorElement>('.today-widget-cta')!;

function at(y: number, m: number, d: number): void {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(y, m - 1, d, 12));
}

beforeEach(() => {
  setLocale('en');
  document.body.innerHTML = '<div id="today-widget" hidden></div>';
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('dashboard Today card link', () => {
  it('opens today\'s city and day: destIndex follows the date order, not the order of the list', () => {
    at(2027, 3, 5);
    renderTodayWidget([trip()]);
    expect(cta().getAttribute('href')).toBe('trip.html?tripId=5&destIndex=1&day=2027-03-05');
    at(2027, 3, 2);
    renderTodayWidget([trip()]);
    expect(cta().getAttribute('href')).toBe('trip.html?tripId=5&destIndex=0&day=2027-03-02');
  });

  it('the last day of the trip still opens the last stop', () => {
    at(2027, 3, 8);
    renderTodayWidget([trip()]);
    expect(cta().getAttribute('href')).toBe('trip.html?tripId=5&destIndex=1&day=2027-03-08');
  });

  it('falls back to the overview when today is in the trip but in no stop (a gap, or a trip with no stops)', () => {
    at(2027, 3, 5);
    renderTodayWidget([trip({ route: [stop('Tokyo', '2027-03-01', '2027-03-03', 0)] })]);
    expect(cta().getAttribute('href')).toBe('trip.html?tripId=5');
    renderTodayWidget([trip({ route: undefined })]);
    expect(cta().getAttribute('href')).toBe('trip.html?tripId=5');
  });

  it('a trip with no dates, a past trip and today outside every trip show no Today card', () => {
    at(2027, 3, 5);
    renderTodayWidget([trip({ start_date: null, end_date: null })]);
    expect(widget().hidden).toBe(true);
    renderTodayWidget([trip({ start_date: '2020-01-01', end_date: '2020-01-09' })]);
    expect(widget().hidden).toBe(true);
    expect(widget().childElementCount).toBe(0);
  });

  it('an upcoming trip keeps its plain link to the overview', () => {
    at(2027, 2, 20);
    renderTodayWidget([trip()]);
    expect(cta().getAttribute('href')).toBe('trip.html?tripId=5');
  });

  it('with VITE_FEATURE_TODAY=false the link is the old one, to the overview', () => {
    vi.stubEnv('VITE_FEATURE_TODAY', 'false');
    at(2027, 3, 5);
    renderTodayWidget([trip()]);
    expect(cta().getAttribute('href')).toBe('trip.html?tripId=5');
    expect(cta().textContent).toBe('Open itinerary');
  });

  it('builds the URL the trip page reads (destIndex and day, encoded)', () => {
    expect(todayHref('a b', 3, '2027-03-05')).toBe('trip.html?tripId=a%20b&destIndex=3&day=2027-03-05');
  });
});

describe('the "Hoy" shortcut (dashboard.html?today=1)', () => {
  it('brings the Today card into view and puts the focus on its link', () => {
    at(2027, 3, 5);
    renderTodayWidget([trip()]);
    const scroll = vi.fn();
    widget().scrollIntoView = scroll;
    focusTodayFromShortcut('?today=1');
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(cta());
  });

  it('does nothing without the parameter, without a Today card, or with the feature off', () => {
    at(2027, 3, 5);
    renderTodayWidget([trip()]);
    const scroll = vi.fn();
    widget().scrollIntoView = scroll;
    focusTodayFromShortcut('');
    focusTodayFromShortcut('?today=0');
    vi.stubEnv('VITE_FEATURE_TODAY', 'false');
    focusTodayFromShortcut('?today=1');
    expect(scroll).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
    at(2030, 1, 1); // the trip is over: no Today card
    renderTodayWidget([trip()]);
    expect(widget().hidden).toBe(true);
    expect(() => focusTodayFromShortcut('?today=1')).not.toThrow();
    expect(document.activeElement).toBe(document.body);
  });
});
