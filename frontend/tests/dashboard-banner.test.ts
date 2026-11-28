// UX redesign v2: the banner ("happening now" or "next trip") stands in for its trip: the list leaves that card out and
// the banner keeps the card's quiet actions (Edit, More).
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

import { renderTodayWidget } from '@/pages/dashboard';
import { renderTripGroups } from '@/pages/tripCards';
import type { ApiTrip } from '@/types';

const NOW = new Date(2027, 2, 3, 12);

function trip(over: Partial<ApiTrip> = {}): ApiTrip {
  return {
    id: '5', user_id: 'u', name: 'Japan', description: null, start_date: '2027-03-01', end_date: '2027-03-08',
    cover_image_url: null, is_public: false, public_slug: null, destinations: [], ...over,
  };
}

describe('the banner and the list', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="today-widget" hidden></div>';
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it('returns the trip it shows, so the list can leave its card out', () => {
    const live = trip();
    expect(renderTodayWidget([trip({ id: '9', start_date: '2027-04-01', end_date: '2027-04-05' }), live])).toBe(live);
    expect(renderTodayWidget([])).toBeNull();
  });

  it('the next trip is also its banner\'s: returned, with Edit and More, and its card is left out of the list', () => {
    const next = trip({ start_date: '2027-04-01', end_date: '2027-04-05' });
    const shown = renderTodayWidget([next], () => {});
    expect(shown).toBe(next);
    const row = document.querySelector('.today-widget-actions')!;
    expect([...row.children].map((x) => x.textContent)).toEqual(['View itinerary', 'Edit', 'More']);
    const grid = document.createElement('div');
    renderTripGroups(grid, [next], NOW, { omitTripId: shown?.id ?? null });
    expect(grid.querySelectorAll('.trip-card')).toHaveLength(0);
  });

  it('keeps Open, Edit and More in one row, and no second card for the trip', () => {
    const calls: ApiTrip[] = [];
    const live = trip();
    const shown = renderTodayWidget([live], (tr) => calls.push(tr));
    const row = document.querySelector('.today-widget-actions')!;
    expect([...row.children].map((x) => x.textContent)).toEqual(['Open itinerary', 'Edit', 'More']);
    expect(row.querySelector('.trip-card-edit')?.getAttribute('href')).toBe('trip-edit.html?tripId=5');
    row.querySelector<HTMLButtonElement>('.trip-card-more')!.click();
    expect(calls).toEqual([live]);

    const grid = document.createElement('div');
    renderTripGroups(grid, [live], NOW, { omitTripId: shown?.id ?? null });
    expect(grid.querySelectorAll('.trip-card')).toHaveLength(0);
  });

  it('shows Open and Edit, and no More, when nothing manages the trip', () => {
    renderTodayWidget([trip()]);
    expect([...document.querySelectorAll('.today-widget-actions > *')].map((x) => x.textContent)).toEqual(['Open itinerary', 'Edit']);
  });
});
