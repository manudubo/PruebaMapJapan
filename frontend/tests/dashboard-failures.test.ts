// WP-03: the dashboard trip list says each kind of failure with the shared piece (same words as the create-trip form,
// the news and events cards and the trip page), and the focus comes back to the button that was pressed.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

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
  getToken: vi.fn(),
  login: vi.fn(),
}));
vi.mock('@/components/Navbar', () => ({}));
vi.mock('@/components/SearchBar', () => ({}));
vi.mock('@/modules/passkeyCampaign', () => ({ checkPasskeyCampaign: vi.fn(), createPrefsStore: vi.fn(), runNewUserOnboarding: vi.fn() }));

const api = vi.hoisted(() => ({
  getMe: vi.fn(),
  getMyTrips: vi.fn(),
  createTrip: vi.fn(),
  updateMe: vi.fn(),
  EMAIL_NOT_VERIFIED_EVENT: 'travelmap:email-not-verified',
  ApiError: class ApiError extends Error {
    constructor(public status: number, public code: string, message?: string, public issues: unknown[] = [], public retryAfterSec: number | null = null) { super(message ?? code); }
  },
  apiUrl: (p: string) => `http://localhost/api${p}`,
}));
vi.mock('@/api/client', () => api);

import { loadTrips } from '@/pages/dashboard';
import type { ApiTrip } from '@/types';

const grid = (): HTMLElement => document.getElementById('trips-grid')!;
const body = (): string => grid().querySelector('.failure-body')?.textContent ?? '';
const trip = (id: string): ApiTrip => ({
  id, user_id: 'u', name: `Trip ${id}`, description: null, start_date: null, end_date: null,
  cover_image_url: null, is_public: false, public_slug: null, destinations: [],
});

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<div id="trips-grid" hidden></div>';
  api.getMyTrips.mockReset();
});
afterEach(() => vi.useRealTimers());

describe('dashboard list: one failure piece per type (D-06, D-07)', () => {
  it.each([
    ['network', new TypeError('Failed to fetch'), "Couldn't reach the server. Check your connection and try again."],
    ['server (500)', new api.ApiError(500, 'internal'), 'The server had a problem. Try again in a moment.'],
    ['server (503)', new api.ApiError(503, 'unknown'), 'The server had a problem. Try again in a moment.'],
    ['rate limit with Retry-After', new api.ApiError(429, 'rate_limited', undefined, [], 30), 'Too many requests. Wait 30 seconds and try again.'],
    ['rate limit without Retry-After', new api.ApiError(429, 'rate_limited'), 'Too many requests. Wait a moment and try again.'],
  ])('%s: heading of this screen, the shared sentence, a Try again button', async (_name, err, sentence) => {
    api.getMyTrips.mockRejectedValue(err);
    await loadTrips();
    const box = grid().querySelector('#trips-error')!;
    expect(box.getAttribute('role')).toBe('alert');
    expect(box.querySelector('.failure-title')!.textContent).toBe("We couldn't load your trips");
    expect(body()).toBe(sentence);
    expect(box.querySelector('.failure-note')!.textContent).toBe('Your trips are safe.');
    expect(box.querySelector('#trips-retry-btn')!.tagName).toBe('BUTTON');
  });

  it('a 429 and a 500 no longer read the same (D-07), and neither blames the connection', async () => {
    api.getMyTrips.mockRejectedValueOnce(new api.ApiError(429, 'rate_limited', undefined, [], 10));
    await loadTrips();
    const rate = body();
    api.getMyTrips.mockRejectedValueOnce(new api.ApiError(500, 'internal'));
    await loadTrips(true);
    const server = body();
    expect(rate).not.toBe(server);
    expect(rate + server).not.toMatch(/connection/i);
  });

  it('the rate limit holds Try again for the wait, then it works', async () => {
    api.getMyTrips.mockRejectedValueOnce(new api.ApiError(429, 'rate_limited', undefined, [], 2)).mockResolvedValueOnce([trip('1')]);
    await loadTrips();
    const retry = grid().querySelector<HTMLButtonElement>('#trips-retry-btn')!;
    expect(retry.disabled).toBe(true);
    expect(retry.textContent).toBe('Try again in 2 s');
    await vi.advanceTimersByTimeAsync(2000);
    expect(retry.disabled).toBe(false);
    retry.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(grid().querySelector('.trip-card-title')?.textContent).toBe('Trip 1');
  });

  it('an expired session draws no list error at all: the one notice (Sign in inside) is the message (D-06)', async () => {
    api.getMyTrips.mockRejectedValue(new api.ApiError(401, 'unauthorized'));
    await loadTrips();
    expect(grid().querySelector('#trips-error')).toBeNull();
    expect(grid().textContent).not.toMatch(/connection/i);
  });

  it('Try again that fails again puts the focus on the new Try again button, not on the page (D-03)', async () => {
    api.getMyTrips.mockRejectedValue(new TypeError('Failed to fetch'));
    await loadTrips();
    const first = grid().querySelector<HTMLButtonElement>('#trips-retry-btn')!;
    first.focus();
    first.click();
    await vi.advanceTimersByTimeAsync(0);
    const again = grid().querySelector<HTMLButtonElement>('#trips-retry-btn')!;
    expect(again).not.toBe(first);
    expect(document.activeElement).toBe(again);
  });

  it('the first failure of a page load does not steal the focus (nobody pressed anything)', async () => {
    const field = document.createElement('input');
    document.body.append(field);
    field.focus();
    api.getMyTrips.mockRejectedValue(new TypeError('Failed to fetch'));
    await loadTrips();
    expect(document.activeElement).toBe(field);
  });
});
