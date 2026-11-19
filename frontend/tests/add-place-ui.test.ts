// WP-13 in the city view: the default day, the confirmation row (Change day, Undo), Paste a Google Maps link, Near me, the build switch.
import { accessOf } from '@/modules/collaboration';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EditorStore, type EditorApi } from '@/pages/trip-edit/store';
import { SaveQueue } from '@/pages/trip-edit/saveQueue';
import { PlaceSearch } from '@/pages/trip-edit/placeSearch';
import { mountCityView } from '@/pages/trip-edit/views/cityView';
import { LAST_DAY_KEY_PREFIX } from '@/pages/trip-edit/lastDay';
import { clearUserStorage } from '@/auth/clientState';
import type { ViewCtx } from '@/pages/trip-edit/views/types';
import type { ApiTrip } from '@/types';

const trip = (): ApiTrip => ({
  id: '1', user_id: '1', name: 'T', description: null, start_date: '2026-02-22', end_date: '2026-02-26',
  cover_image_url: null, is_public: false, public_slug: null,
  destinations: [
    { id: '5', trip_id: '1', city_name: 'Kyoto', country: 'Japan', start_date: '2026-02-22', end_date: '2026-02-24', lat: 35, lng: 135, zoom_level: 12, order_index: 0, days: [] },
    { id: '6', trip_id: '1', city_name: 'Osaka', country: 'Japan', start_date: '2026-02-25', end_date: '2026-02-26', lat: 34.7, lng: 135.5, zoom_level: 12, order_index: 1, days: [] },
  ],
} as unknown as ApiTrip);

function setup(online = true) {
  let n = 100;
  const api = new Proxy({}, { get: () => vi.fn(async () => ({ id: n++ })) }) as unknown as EditorApi;
  const queue = new SaveQueue({ retryDelaysMs: [], isOnline: () => online });
  const store = new EditorStore(trip(), api, queue, { debounceMs: 10 });
  const go = vi.fn();
  const ctx: ViewCtx = {
    store, go,
    createSearch: () => new PlaceSearch({ search: async () => [{ lat: '35.0394', lon: '135.7292', display_name: 'Kinkaku-ji, Kyoto, Japan' }], mode: 'direct' }),
    pickOnMap: vi.fn(), isPicking: () => false, focusOnMap: vi.fn(), isNew: false,
    createTrip: vi.fn(async () => {}),
    tripPageUrl: (id) => `https://x/trip.html?tripId=${id}`,
    publicPageUrl: (s) => `https://x/trip.html?slug=${s}`,
    copyText: vi.fn(async () => true),
    highlight: vi.fn(),
    access: accessOf(null),
    confirmDeleteTrip: vi.fn(),
  };
  return { store, ctx, go, queue };
}

const row = (): HTMLElement => document.getElementById('added-row')!;
const text = (): string => row().querySelector('.te-added-text')!.textContent ?? '';
const activeChip = (): string => document.querySelector<HTMLElement>('#day-chips .day-btn.active')!.dataset['date']!;
const click = (sel: string): void => (document.querySelector(sel) as HTMLElement).click();

async function mount(ctx: ViewCtx, destKey: string, date: string | null = null) {
  const view = mountCityView(ctx, destKey, date);
  document.body.append(view.el);
  await vi.waitFor(() => expect(document.getElementById('added-row')).not.toBeNull());
  return view;
}

/** Type into the add box, press Enter and take the first result, as a finger would. */
async function searchAndPick(query: string): Promise<void> {
  const input = document.getElementById('act-search') as HTMLInputElement;
  input.value = query;
  input.dispatchEvent(new Event('input'));
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await vi.waitFor(() => expect(document.querySelectorAll('#act-search-list [role="option"]').length).toBeGreaterThan(0));
  (document.querySelector('#act-search-list [role="option"]') as HTMLElement).click();
}

beforeEach(() => { document.body.innerHTML = ''; window.localStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe('the day a city opens on', () => {
  it('is the day last edited in this trip, when it is one of the city days', async () => {
    window.localStorage.setItem(`${LAST_DAY_KEY_PREFIX}1`, '2026-02-24');
    const { store, ctx } = setup();
    await mount(ctx, store.trip.destinations[0]!._key);
    expect(activeChip()).toBe('2026-02-24');
  });

  it('falls back to the first day when the remembered day belongs to another city or is junk', async () => {
    const { store, ctx } = setup();
    window.localStorage.setItem(`${LAST_DAY_KEY_PREFIX}1`, '2026-02-26');
    await mount(ctx, store.trip.destinations[0]!._key);
    expect(activeChip()).toBe('2026-02-22');
    document.body.innerHTML = '';
    window.localStorage.setItem(`${LAST_DAY_KEY_PREFIX}1`, 'not a date');
    await mount(ctx, store.trip.destinations[0]!._key);
    expect(activeChip()).toBe('2026-02-22');
  });

  it('an address that names a day wins over the remembered one', async () => {
    window.localStorage.setItem(`${LAST_DAY_KEY_PREFIX}1`, '2026-02-24');
    const { store, ctx } = setup();
    await mount(ctx, store.trip.destinations[0]!._key, '2026-02-23');
    expect(activeChip()).toBe('2026-02-23');
  });

  it('adding a place remembers its day for the next visit, on this device only', async () => {
    const { store, ctx } = setup();
    await mount(ctx, store.trip.destinations[0]!._key, '2026-02-23');
    await searchAndPick('kinkaku');
    expect(window.localStorage.getItem(`${LAST_DAY_KEY_PREFIX}1`)).toBe('2026-02-23');
    document.body.innerHTML = '';
    await mount(ctx, store.trip.destinations[0]!._key);
    expect(activeChip()).toBe('2026-02-23');
  });

  it('is forgotten at sign-out with the other per-account keys', () => {
    window.localStorage.setItem(`${LAST_DAY_KEY_PREFIX}1`, '2026-02-24');
    clearUserStorage();
    expect(window.localStorage.getItem(`${LAST_DAY_KEY_PREFIX}1`)).toBeNull();
  });

  it('a blocked storage changes nothing for the person', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    const { store, ctx } = setup();
    await mount(ctx, store.trip.destinations[0]!._key);
    expect(activeChip()).toBe('2026-02-22');
    await searchAndPick('kinkaku');
    expect(text()).toMatch(/Added Kinkaku-ji/);
  });
});

describe('the confirmation row', () => {
  it('after a result is chosen the place is on the day in view and the row says so in a status region', async () => {
    const { store, ctx } = setup();
    const dest = store.trip.destinations[0]!;
    await mount(ctx, dest._key);
    expect(row().querySelector('[role="status"]')).not.toBeNull();
    expect(text()).toBe('');
    await searchAndPick('kinkaku');
    expect(dest.days[0]!.activities.map((a) => a.name)).toEqual(['Kinkaku-ji']);
    expect(text()).toMatch(/^Added Kinkaku-ji to /);
    expect(row().classList.contains('is-on')).toBe(true);
    expect(document.getElementById('added-change')!.textContent).toBe('Change day');
    expect(document.getElementById('added-undo')!.textContent).toBe('Undo');
  });

  it('"Change day" lists the other days; choosing one moves the place, shows that day and keeps Undo', async () => {
    const { store, ctx, go } = setup();
    const dest = store.trip.destinations[0]!;
    await mount(ctx, dest._key);
    await searchAndPick('kinkaku');
    click('#added-change');
    expect(document.getElementById('added-change')!.getAttribute('aria-expanded')).toBe('true');
    const options = Array.from(document.querySelectorAll<HTMLElement>('.te-added-day'));
    expect(options.map((o) => o.dataset['date'])).toEqual(['2026-02-23', '2026-02-24']);
    expect(options[0]!.getAttribute('aria-label')).toMatch(/^Move Kinkaku-ji to /);
    options[1]!.click();
    expect(dest.days.find((d) => d.date === '2026-02-24')!.activities.map((a) => a.name)).toEqual(['Kinkaku-ji']);
    expect(dest.days.find((d) => d.date === '2026-02-22')!.activities).toEqual([]);
    expect(activeChip()).toBe('2026-02-24');
    expect(go).toHaveBeenCalledWith({ step: 'city', destKey: dest._key, date: '2026-02-24' });
    expect(text()).toMatch(/^Moved Kinkaku-ji to /);
    expect(document.getElementById('added-undo')).not.toBeNull();
    expect(document.querySelector('.te-added-days')!.hasAttribute('hidden')).toBe(true);
    expect(window.localStorage.getItem(`${LAST_DAY_KEY_PREFIX}1`)).toBe('2026-02-24');
  });

  it('Escape closes the day list and gives the focus back to "Change day"', async () => {
    const { store, ctx } = setup();
    await mount(ctx, store.trip.destinations[0]!._key);
    await searchAndPick('kinkaku');
    click('#added-change');
    document.querySelector('.te-added-day')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.querySelector('.te-added-days')!.hasAttribute('hidden')).toBe(true);
    expect(document.activeElement).toBe(document.getElementById('added-change'));
  });

  it('Undo removes the place, leaves nothing waiting offline and says it was removed', async () => {
    const { store, ctx, queue } = setup(false);
    const dest = store.trip.destinations[0]!;
    await mount(ctx, dest._key);
    await searchAndPick('kinkaku');
    expect(queue.snapshot().pending).toBeGreaterThan(0);
    click('#added-undo');
    expect(dest.days.flatMap((d) => d.activities)).toEqual([]);
    expect(queue.snapshot().pending).toBe(0);
    expect(text()).toBe('Removed Kinkaku-ji.');
    expect(document.getElementById('added-undo')).not.toBeNull();
    expect(document.querySelector('.te-added-actions')!.hasAttribute('hidden')).toBe(true);
  });

  it('is dropped when the new place is edited, so Undo never removes work the person has put in', async () => {
    const { store, ctx } = setup();
    const view = await mount(ctx, store.trip.destinations[0]!._key);
    await searchAndPick('kinkaku');
    const act = store.trip.destinations[0]!.days[0]!.activities[0]!;
    store.patchActivity(act._key, { name: 'Golden Pavilion' });
    view.update({ kind: 'field', key: act._key, fields: ['name'] });
    expect(text()).toBe('');
    expect(row().classList.contains('is-on')).toBe(false);
  });

  it('a second add replaces the row; a city of one day has no "Change day"', async () => {
    const { store, ctx } = setup();
    await mount(ctx, store.trip.destinations[1]!._key); // Osaka: two days
    await searchAndPick('kinkaku');
    expect(document.getElementById('added-change')!.hidden).toBe(false);
    store.patchDestination(store.trip.destinations[1]!._key, { start_date: '2026-02-25', end_date: '2026-02-25' }, true);
    document.body.innerHTML = '';
    await mount(ctx, store.trip.destinations[1]!._key);
    await searchAndPick('kinkaku');
    expect(document.getElementById('added-change')!.hidden).toBe(true);
    expect(document.getElementById('added-undo')!.hidden).toBe(false);
  });

  it('says it once: the shared announcer is not also used for an add', async () => {
    const { store, ctx } = setup();
    await mount(ctx, store.trip.destinations[0]!._key);
    await searchAndPick('kinkaku');
    expect(document.getElementById('te-announcer')?.textContent ?? '').toBe('');
  });
});

describe('Paste a Google Maps link', () => {
  const clipboard = (value: string | Error) => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { readText: vi.fn(() => (value instanceof Error ? Promise.reject(value) : Promise.resolve(value))) },
    });
  };
  const status = (): string => document.querySelector('.te-add-status')!.textContent ?? '';

  it('one tap adds a link with coordinates, named from the link, and offers Undo', async () => {
    clipboard('https://www.google.com/maps/place/Fushimi+Inari/@34.9671,135.7727,17z/data=!3d34.9671!4d135.7727');
    const { store, ctx } = setup();
    await mount(ctx, store.trip.destinations[0]!._key);
    click('#paste-link');
    await vi.waitFor(() => expect(text()).toMatch(/^Added Fushimi Inari to /));
    const act = store.trip.destinations[0]!.days[0]!.activities[0]!;
    expect([act.lat, act.lng]).toEqual([34.9671, 135.7727]);
    expect(act.maps_url).toBe('https://www.google.com/maps/place/Fushimi+Inari/@34.9671,135.7727,17z/data=!3d34.9671!4d135.7727');
  });

  it('a short link is not fetched and is explained', async () => {
    clipboard('https://maps.app.goo.gl/AbCdEf123');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { store, ctx } = setup();
    await mount(ctx, store.trip.destinations[0]!._key);
    click('#paste-link');
    await vi.waitFor(() => expect(status()).toMatch(/short link/));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(store.trip.destinations[0]!.days.flatMap((d) => d.activities)).toEqual([]);
  });

  it('a clipboard without a link, and a clipboard the browser refuses, each say what to do', async () => {
    clipboard('hello');
    const { store, ctx } = setup();
    await mount(ctx, store.trip.destinations[0]!._key);
    click('#paste-link');
    await vi.waitFor(() => expect(status()).toMatch(/no Google Maps link/));
    clipboard(new Error('denied'));
    click('#paste-link');
    await vi.waitFor(() => expect(status()).toMatch(/did not let the app read the clipboard/));
  });

  it('a link pasted into the search box is read by the same reader (short link says so, a long one is offered)', async () => {
    const { store, ctx } = setup();
    await mount(ctx, store.trip.destinations[0]!._key);
    const input = document.getElementById('act-search') as HTMLInputElement;
    input.value = 'https://maps.app.goo.gl/AbCdEf123';
    input.dispatchEvent(new Event('input'));
    expect(document.getElementById('act-search-status')!.textContent).toMatch(/short link/);
    input.value = 'https://www.google.com/maps/@35.6895,139.6917,15z';
    input.dispatchEvent(new Event('input'));
    (document.querySelector('#act-search-list [role="option"]') as HTMLElement).click();
    expect(store.trip.destinations[0]!.days[0]!.activities[0]).toMatchObject({ lat: 35.6895, lng: 139.6917, maps_url: 'https://www.google.com/maps/@35.6895,139.6917,15z' });
  });
});

describe('Near me', () => {
  const geolocation = (getCurrentPosition: Geolocation['getCurrentPosition']) =>
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });

  it('is offered only where the browser has geolocation', async () => {
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: undefined });
    const { store, ctx } = setup();
    await mount(ctx, store.trip.destinations[0]!._key);
    expect(document.getElementById('near-me')).toBeNull();
    expect(document.getElementById('paste-link')).not.toBeNull();
  });

  it('shows the reason first and asks the browser only after the second tap; the pin is added as a place', async () => {
    const getCurrentPosition = vi.fn((ok: PositionCallback) => ok({ coords: { latitude: 35.0116, longitude: 135.7681, accuracy: 12 } } as GeolocationPosition));
    geolocation(getCurrentPosition as unknown as Geolocation['getCurrentPosition']);
    const { store, ctx } = setup();
    await mount(ctx, store.trip.destinations[0]!._key);
    expect(getCurrentPosition).not.toHaveBeenCalled(); // never on load
    click('#near-me');
    expect(getCurrentPosition).not.toHaveBeenCalled(); // the first tap only opens the reason
    expect(document.getElementById('near-reason')!.textContent).toMatch(/Used once to put a pin where you are\. Not stored or sent\./);
    expect(document.getElementById('near-use')!.getAttribute('aria-describedby')).toBe('near-reason');
    click('#near-use');
    await vi.waitFor(() => expect(getCurrentPosition).toHaveBeenCalledTimes(1));
    expect((getCurrentPosition.mock.calls[0] as unknown[])[2]).toMatchObject({ maximumAge: 0 });
    await vi.waitFor(() => expect(text()).toMatch(/^Added a pin at your location to /));
    const act = store.trip.destinations[0]!.days[0]!.activities[0]!;
    expect([act.lat, act.lng]).toEqual([35.0116, 135.7681]);
    // Never stored: only the place's own coordinates, in the trip.
    expect(JSON.stringify(Object.entries(window.localStorage))).not.toMatch(/35\.0116/);
  });

  it('a refusal is a sentence, nothing is added, and the box still works', async () => {
    geolocation(((_ok: PositionCallback, fail: PositionErrorCallback) => fail({ code: 1, message: 'denied' } as GeolocationPositionError)) as unknown as Geolocation['getCurrentPosition']);
    const { store, ctx } = setup();
    await mount(ctx, store.trip.destinations[0]!._key);
    click('#near-me');
    click('#near-use');
    await vi.waitFor(() => expect(document.querySelector('#near-panel [role="status"]')!.textContent).toMatch(/blocked/));
    expect(store.trip.destinations[0]!.days.flatMap((d) => d.activities)).toEqual([]);
    await searchAndPick('kinkaku');
    expect(text()).toMatch(/^Added Kinkaku-ji/);
  });
});

describe('the build switch off', () => {
  it('the add box is as it was: no row, no extra buttons, no remembered day, the shared announcer speaks', async () => {
    vi.stubEnv('VITE_FEATURE_ADD_DEFAULT', 'false');
    window.localStorage.setItem(`${LAST_DAY_KEY_PREFIX}1`, '2026-02-24');
    const { store, ctx } = setup();
    const view = mountCityView(ctx, store.trip.destinations[0]!._key, null);
    document.body.append(view.el);
    await new Promise((r) => setTimeout(r, 50));
    expect(activeChip()).toBe('2026-02-22');
    expect(document.getElementById('added-row')).toBeNull();
    expect(document.getElementById('paste-link')).toBeNull();
    expect(document.getElementById('near-me')).toBeNull();
    expect(document.querySelector('.te-add-tools')).toBeNull();
    await searchAndPick('kinkaku');
    expect(store.trip.destinations[0]!.days[0]!.activities.map((a) => a.name)).toEqual(['Kinkaku-ji']);
    await vi.waitFor(() => expect(document.getElementById('te-announcer')!.textContent).toMatch(/Added Kinkaku-ji/));
    expect(window.localStorage.getItem(`${LAST_DAY_KEY_PREFIX}1`)).toBe('2026-02-24'); // untouched
  });
});
