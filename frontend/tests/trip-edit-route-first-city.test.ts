import { accessOf } from '@/modules/collaboration';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorStore, type EditorApi } from '@/pages/trip-edit/store';
import { SaveQueue } from '@/pages/trip-edit/saveQueue';
import { PlaceSearch } from '@/pages/trip-edit/placeSearch';
import { mountRouteView } from '@/pages/trip-edit/views/routeView';
import type { ViewCtx } from '@/pages/trip-edit/views/types';
import type { ApiTrip } from '@/types';
import { t } from '@/i18n';

const mocks = vi.hoisted(() => ({ onPlace: null as null | ((p: { name: string; country: string; lat: number; lng: number }) => void) }));
vi.mock('@/pages/trip-edit/ui/placeBox', () => ({
  createPlaceBox: (o: { onPlace: typeof mocks.onPlace }) => {
    mocks.onPlace = o.onPlace;
    return { el: document.createElement('div'), focus: vi.fn() };
  },
}));

const LISBON = { name: 'Lisbon', country: 'Portugal', lat: 38.7, lng: -9.1 };
const trip = (over: Partial<ApiTrip> = {}): ApiTrip => ({
  id: '1', user_id: '1', name: 'Portugal', description: null, start_date: '2026-05-01', end_date: '2026-05-10',
  cover_image_url: null, is_public: false, public_slug: null, destinations: [], ...over,
});

function setup(tr: ApiTrip) {
  let n = 100;
  const api = new Proxy({}, { get: () => vi.fn(async () => ({ id: n++ })) }) as unknown as EditorApi;
  const store = new EditorStore(tr, api, new SaveQueue({ retryDelaysMs: [] }), { debounceMs: 5 });
  const go = vi.fn();
  const ctx: ViewCtx = {
    store, go, access: accessOf(null),
    createSearch: () => new PlaceSearch({ search: async () => [], mode: 'direct' }),
    pickOnMap: vi.fn(), isPicking: () => false, focusOnMap: vi.fn(), isNew: false, createTrip: vi.fn(async () => {}),
    tripPageUrl: (id) => `https://x/trip.html?tripId=${id}`, publicPageUrl: (s) => `https://x/trip.html?slug=${s}`,
    copyText: vi.fn(async () => true), highlight: vi.fn(), confirmDeleteTrip: vi.fn(),
  };
  const view = mountRouteView(ctx);
  document.body.append(view.el);
  return { store, go, view };
}
const q = <T extends Element>(s: string) => document.querySelector<T>(s)!;
const changeDates = () => { q<HTMLButtonElement>('[data-role="more"]').click(); q<HTMLButtonElement>('[data-role="change-dates"]').click(); };
const formShown = () => !q('.te-add-dates').hasAttribute('hidden');

beforeEach(() => { document.body.innerHTML = ''; });
afterEach(() => { vi.restoreAllMocks(); });

describe('route step: the first city', () => {
  it('goes on the route at once with the trip dates; the card shows them and its menu offers Change dates', () => {
    const { store, view } = setup(trip());
    mocks.onPlace!(LISBON);
    view.update({ kind: 'structure' });
    expect(formShown()).toBe(false);
    const d = store.trip.destinations[0]!;
    expect([d.city_name, d.start_date, d.end_date]).toEqual(['Lisbon', '2026-05-01', '2026-05-10']);
    expect(document.querySelector('#dest-added-note')).toBeNull(); // nothing repeated under the search box
    expect(q('.te-dest-meta').textContent).toContain('May'); // the card carries the dates
    expect(q('[data-role="change-dates"]').textContent).toBe('Change dates');
  });

  it('Change dates opens the same form on that stop and saves the new dates', () => {
    const { store, view } = setup(trip());
    mocks.onPlace!(LISBON);
    view.update({ kind: 'structure' });
    changeDates();
    expect(formShown()).toBe(true);
    expect(q('.te-pending-city').textContent).toBe('Lisbon');
    expect(q('.te-add-dates .btn-primary').textContent).toBe(t('editor.route.saveDates'));
    expect(q<HTMLInputElement>('#dest-add-start').value).toBe('2026-05-01');
    q<HTMLInputElement>('#dest-add-end').value = '2026-05-04';
    q<HTMLInputElement>('#dest-add-end').dispatchEvent(new Event('input'));
    q<HTMLButtonElement>('.te-add-dates .btn-primary').click();
    expect(store.trip.destinations).toHaveLength(1);
    expect(store.trip.destinations[0]!.end_date).toBe('2026-05-04');
    expect(formShown()).toBe(false);
  });

  it('Cancel on Change dates leaves the dates as they were', () => {
    const { store, view } = setup(trip());
    mocks.onPlace!(LISBON);
    view.update({ kind: 'structure' });
    changeDates();
    q<HTMLButtonElement>('.te-date-actions .btn-secondary').click();
    expect(store.trip.destinations[0]!.end_date).toBe('2026-05-10');
  });

  it('a trip without dates still asks for them', () => {
    const { store } = setup(trip({ start_date: null, end_date: null }));
    mocks.onPlace!(LISBON);
    expect(formShown()).toBe(true);
    expect(store.trip.destinations).toHaveLength(0);
  });

  it('a later stop that would overlap the first asks for dates instead of adding', () => {
    const { store, view } = setup(trip());
    mocks.onPlace!(LISBON);
    view.update({ kind: 'structure' });
    mocks.onPlace!({ name: 'Porto', country: 'Portugal', lat: 41.1, lng: -8.6 });
    expect(formShown()).toBe(true);
    expect(store.trip.destinations).toHaveLength(1);
  });

  it('says the "numbered stop" sentence once, not under the search and in the empty card', () => {
    setup(trip());
    const sentence = /numbered stop/i;
    const hits = [...document.querySelectorAll('.te-route p, .te-route small')].filter((e) => sentence.test(e.textContent ?? ''));
    expect(hits).toHaveLength(1);
  });
});

describe('route step: the city card', () => {
  it('names the next step, hides Delete in a menu and keeps accessible names', () => {
    const { store, go, view } = setup(trip());
    mocks.onPlace!(LISBON);
    view.update({ kind: 'structure' });
    const days = q<HTMLButtonElement>('[data-role="edit-days"]');
    expect(days.textContent).toBe('Add places');
    expect(days.getAttribute('aria-label')).toBe('Add places to Lisbon');
    const more = q<HTMLButtonElement>('[data-role="more"]');
    expect(more.getAttribute('aria-label')).toBe('More actions for Lisbon');
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(q('.te-dest-menu').hasAttribute('hidden')).toBe(true);
    more.click();
    expect(more.getAttribute('aria-expanded')).toBe('true');
    expect(q('.te-dest-menu').hasAttribute('hidden')).toBe(false);
    expect(q('[data-role="delete"]').textContent).toContain('Delete');
    days.click();
    expect(go).toHaveBeenCalledWith({ step: 'city', destKey: store.trip.destinations[0]!._key, date: null });
  });

  it('says Plan days once the stop has places', () => {
    const { store, view } = setup(trip());
    mocks.onPlace!(LISBON);
    const dest = store.trip.destinations[0]!;
    store.addActivity(dest._key, '2026-05-01', { name: 'Alfama', lat: null, lng: null });
    view.update({ kind: 'structure' });
    expect(q('[data-role="edit-days"]').textContent).toBe('Plan days');
    expect(q('[data-role="edit-days"]').getAttribute('aria-label')).toBe('Plan the days of Lisbon');
  });
});
