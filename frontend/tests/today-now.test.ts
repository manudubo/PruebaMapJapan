// WP-09: the in-trip Today view. Which place is next, the "done" marks that stay on the device, the Now / Next
// card, the Apple Maps link, the build switch and the manifest shortcut.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiActivity, ApiDestination, ApiTrip } from '@/types';
import { appleMapsPlaceUrl, prefersAppleMaps } from '@/modules/mapsLink';
import { destinationPlaceName, destinationTimeZone, findTodayDay, loadDone, nextPlace, placeKey, saveDone, DONE_KEY_PREFIX } from '@/modules/todayNow';
import { renderTodayNow } from '@/modules/todayNowCard';
import type { StopZoneDeps } from '@/modules/stopZone';
import { isTodayEnabled } from '@/modules/todayFlag';
import { manifestForToday, TODAY_SHORTCUT_URL } from '../build/todayManifestPlugin';
import { USER_STORAGE_PREFIXES, clearUserStorage } from '@/auth/clientState';
import { setLocale } from '@/i18n/locale';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const NOW = new Date(2027, 2, 11, 12, 0, 0); // 11 Mar 2027, local noon

const act = (id: string, name: string, over: Partial<ApiActivity> = {}): ApiActivity => ({
  id, day_id: 'x', name, lat: 35.0394, lng: 135.7292, notes: null, is_optional: false, is_generic: false,
  maps_url: null, order_index: 0, time: null, ...over,
} as ApiActivity);

function dest(over: Partial<ApiDestination> = {}): ApiDestination {
  return {
    id: 'd1', trip_id: 't1', city_name: 'Kyoto', country: 'Japan', start_date: '2027-03-10', end_date: '2027-03-13',
    lat: 35, lng: 135.7, zoom_level: 12, order_index: 0, days: [], ...over,
  };
}

function day(date: string, activities: ApiActivity[], id = `day-${date}`) {
  return { id, date, label: null, color_hex: null, order_index: 0, activities };
}

function trip(destinations: ApiDestination[]): ApiTrip {
  return {
    id: 'trip-7', user_id: 'u', name: 'Japan', description: null, start_date: '2027-03-10', end_date: '2027-03-13',
    cover_image_url: null, is_public: false, public_slug: null, destinations,
  };
}

const KINKAKU = act('a1', 'Kinkaku-ji', { time: '09:30', notes: 'Go early, the gardens open at nine.', order_index: 0 });
const LUNCH = act('a2', 'Lunch near the station', { lat: null, lng: null, order_index: 1 } as Partial<ApiActivity>);
const NIGHT = act('a3', 'Gion walk', { order_index: 2, is_optional: true });
const KYOTO = dest({ days: [day('2027-03-11', [KINKAKU, LUNCH, NIGHT]), day('2027-03-12', [act('b1', 'Fushimi Inari')])] });

let host: HTMLElement;
let stopCard: (() => void) | undefined;

// No test reaches the network: an unknown zone is looked up through this fake, which fails unless a test says otherwise.
const OFFLINE_LOOKUP: StopZoneDeps = { request: () => Promise.resolve({ ok: false, kind: 'unreachable' }) };

function render(d: ApiDestination = KYOTO, appleMaps = false, onNewDay?: () => void, zoneDeps: StopZoneDeps = OFFLINE_LOOKUP): HTMLElement {
  stopCard?.();
  stopCard = renderTodayNow(host, { trip: trip([d]), stop: d, now: () => NOW, appleMaps, onNewDay, zoneDeps });
  return host;
}
const heading = (): string | undefined => host.querySelector('.today-now h3')?.textContent ?? undefined;
const actionLabels = (): string[] => [...host.querySelectorAll('.today-now-actions > *')].map((n) => n.textContent ?? '');
const click = (selector: string): void => host.querySelector<HTMLElement>(selector)!.click();

beforeEach(() => {
  setLocale('en');
  localStorage.clear();
  host = document.createElement('div');
  document.body.appendChild(host);
});
afterEach(() => {
  stopCard?.();
  stopCard = undefined;
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('findTodayDay / nextPlace / done marks', () => {
  it('finds the day of today by its date, and the n-th undated day otherwise', () => {
    expect(findTodayDay(KYOTO, '2027-03-11')?.dayKey).toBe('2027-03-11');
    expect(findTodayDay(KYOTO, '2027-03-10')).toBeNull();
    const undated = dest({ days: [day('', [act('u1', 'One')], 'id-1'), day('', [act('u2', 'Two')], 'id-2')] });
    expect(findTodayDay(undated, '2027-03-11')?.activities.map((a) => a.name)).toEqual(['Two']);
  });

  it('next is the first place not done, in the day order, and null when all are done or there are none', () => {
    const { dayKey, activities } = findTodayDay(KYOTO, '2027-03-11')!;
    expect(nextPlace(dayKey, activities, new Set())?.activity.name).toBe('Kinkaku-ji');
    const done = new Set([placeKey(dayKey, 0, activities[0]!)]);
    expect(nextPlace(dayKey, activities, done)?.activity.name).toBe('Lunch near the station');
    activities.forEach((a, i) => done.add(placeKey(dayKey, i, a)));
    expect(nextPlace(dayKey, activities, done)).toBeNull();
    expect(nextPlace(dayKey, [], new Set())).toBeNull();
  });

  it('keeps the marks per trip in localStorage, and survives corrupt or blocked storage', () => {
    saveDone('t1', new Set(['a:x', 'd:2027-03-11:1']));
    expect([...loadDone('t1')].sort()).toEqual(['a:x', 'd:2027-03-11:1']);
    expect(loadDone('t2').size).toBe(0);
    localStorage.setItem(`${DONE_KEY_PREFIX}t3`, '{not json');
    expect(loadDone('t3').size).toBe(0);
    localStorage.setItem(`${DONE_KEY_PREFIX}t3`, '[1,"ok",null]');
    expect([...loadDone('t3')]).toEqual(['ok']);
    saveDone('t1', new Set());
    expect(localStorage.getItem(`${DONE_KEY_PREFIX}t1`)).toBeNull();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    saveDone('t9', new Set(['a:m']));
    expect([...loadDone('t9')]).toEqual(['a:m']); // lasts for the page
  });

  it('the marks are forgotten at sign-out with the other per-account keys', () => {
    expect(USER_STORAGE_PREFIXES).toContain(DONE_KEY_PREFIX);
    saveDone('t1', new Set(['a:x']));
    expect(clearUserStorage()).toBeGreaterThanOrEqual(1);
    expect(localStorage.getItem(`${DONE_KEY_PREFIX}t1`)).toBeNull();
  });

  it('knows Japan Standard Time from the country alone, and no other zone without a weather response', () => {
    expect(destinationTimeZone({ country: 'Japan' })).toBe('Asia/Tokyo');
    expect(destinationTimeZone({ country: 'Japón' })).toBe('Asia/Tokyo');
    expect(destinationTimeZone({ country: 'France' })).toBeNull();
    expect(destinationTimeZone({ country: '' })).toBeNull();
    expect(destinationTimeZone({ country: 'Portugal', lat: 38.72, lng: -9.14 })).toBeNull();
  });

  it('names the place for the clock: the country in the interface language, else as written, else the city', () => {
    expect(destinationPlaceName({ country: 'Japan', city_name: 'Kyoto' })).toBe('Japan');
    expect(destinationPlaceName({ country: 'Portugal', city_name: 'Lisbon' })).toBe('Portugal');
    setLocale('es');
    expect(destinationPlaceName({ country: 'Japan', city_name: 'Kioto' })).toBe('Japón');
    expect(destinationPlaceName({ country: 'Atlantis', city_name: 'Poseidonis' })).toBe('Atlantis');
    expect(destinationPlaceName({ country: '', city_name: 'Poseidonis' })).toBe('Poseidonis');
  });
});

describe('the Now / Next card', () => {
  it('names the next place with its time and notes, and offers Directions, Maps and Done', () => {
    render();
    expect(host.querySelector('h2')?.textContent).toBe('Today in Kyoto');
    expect(heading()).toBe('Kinkaku-ji');
    expect(host.querySelector('.today-now-meta')?.textContent).toContain('09:30');
    expect(host.querySelector('.today-now-notes')?.textContent).toBe('Go early, the gardens open at nine.');
    expect(actionLabels()).toEqual(['Directions', 'Open in Maps', 'Done']);
    const [directions, maps] = [...host.querySelectorAll<HTMLAnchorElement>('.today-now-actions a')];
    expect(directions!.href).toBe('https://www.google.com/maps/dir/?api=1&destination=35.0394,135.7292&travelmode=transit');
    expect(maps!.href).toMatch(/^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=Kinkaku-ji/);
    expect(directions!.target).toBe('_blank');
    expect(directions!.rel).toContain('noopener');
    expect(host.querySelector('.today-now-actions')?.getAttribute('role')).toBe('group');
  });

  it('says the position when the place has no time', () => {
    render(dest({ days: [day('2027-03-11', [act('p1', 'Nishiki Market'), act('p2', 'Teramachi')])] }));
    expect(host.querySelector('.today-now-meta')?.textContent).toBe('Stop 1 of 2');
  });

  it('adds Apple Maps only when asked (iOS and macOS Safari), after the Google link', () => {
    render(KYOTO, true);
    expect(actionLabels()).toEqual(['Directions', 'Open in Maps', 'Open in Apple Maps', 'Done']);
    const apple = host.querySelector<HTMLAnchorElement>('.today-now-actions a:nth-of-type(3)')!;
    expect(apple.href).toMatch(/^https:\/\/maps\.apple\.com\/\?q=Kinkaku-ji.*&ll=35\.0394%2C135\.7292$/);
  });

  it('Done moves to the next place, marks the row with the word Done, keeps the mark on this device and can be undone', () => {
    render();
    click('.today-done');
    expect(heading()).toBe('Lunch near the station');
    expect(localStorage.getItem(`${DONE_KEY_PREFIX}trip-7`)).toBe('["a:a1"]');
    // The next place has no coordinates and no saved link: no Directions or Maps, only Done.
    expect(actionLabels()).toEqual(['Done']);
    const rows = [...host.querySelectorAll('.today-place')].map((li) => li.textContent);
    expect(rows[0]).toContain('Done');
    expect(rows[1]).toContain('Next');
    expect(document.activeElement?.classList.contains('today-done')).toBe(true);
    expect(host.querySelector('.today-now-meta')?.textContent).toContain('1 of 3 done');
    // With a time, the time is the large figure and progress sits in its own span with no leading separator.
    expect(host.querySelector('.today-now-time')).toBeNull();
    expect(host.querySelector('.today-now-meta')?.textContent?.startsWith(' ·')).toBe(false);

    click('.today-undo');
    expect(heading()).toBe('Kinkaku-ji');
    expect(localStorage.getItem(`${DONE_KEY_PREFIX}trip-7`)).toBeNull();
  });

  it('says so, in words, when everything is done, and the Undo buttons are named after their place', () => {
    render();
    click('.today-done');
    click('.today-done');
    click('.today-done');
    expect(heading()).toBe('Everything planned for today is done');
    expect(host.querySelector('.today-done')).toBeNull();
    const undo = [...host.querySelectorAll<HTMLElement>('.today-undo')];
    expect(undo.map((b) => b.getAttribute('aria-label'))).toEqual(['Undo: Kinkaku-ji', 'Undo: Lunch near the station', 'Undo: Gion walk']);
    expect(document.activeElement).toBe(host.querySelector('.today-now'));
  });

  it('restores the marks on a new visit and links the places of the list to Maps', () => {
    saveDone('trip-7', new Set(['a:a1']));
    render();
    expect(heading()).toBe('Lunch near the station');
    const link = host.querySelector<HTMLAnchorElement>('.today-places li a.today-place-link');
    expect(link?.textContent).toBe('Kinkaku-ji');
    expect(link?.href).toMatch(/^https:\/\/www\.google\.com\/maps\/search\//);
    // A place with no location is plain text, never a dead link.
    expect(host.querySelectorAll('.today-places li')[1]!.querySelector('a')).toBeNull();
  });

  it('shows the Japan clock for a stop in Japan, none elsewhere, and no live region anywhere', () => {
    render();
    expect(host.querySelector('.today-clock time')?.textContent).toMatch(/^Japan \d{2}:\d{2}/);
    expect(host.querySelector('[aria-live],[role="timer"],[role="status"],[role="alert"]')).toBeNull();
    render(dest({ country: 'France', days: KYOTO.days }));
    expect(host.querySelector('.today-clock')).toBeNull();
  });

  it('shows the clock of a stop outside Japan once the zone is known (Portugal: Europe/Lisbon)', async () => {
    const request = vi.fn((_url: string) => Promise.resolve({ ok: true as const, payload: { timezone: 'Europe/Lisbon', current: {} } }));
    const lisbon = dest({ city_name: 'Lisbon', country: 'Portugal', lat: 38.72, lng: -9.14, days: KYOTO.days });
    render(lisbon, false, undefined, { request });
    expect(host.querySelector('.today-clock')).toBeNull(); // lazy: nothing until the answer
    await vi.waitFor(() => expect(host.querySelector('.today-clock time')?.textContent).toMatch(/^Portugal \d{2}:\d{2}/));
    expect(request).toHaveBeenCalledTimes(1);
    expect(String(request.mock.calls[0]?.[0])).toContain('timezone=auto');
    expect(host.textContent).not.toContain('Japan ');
    // Remembered on the device: the next card needs no request.
    const again = vi.fn((_url: string) => Promise.resolve({ ok: false as const, kind: 'unreachable' as const }));
    render(lisbon, false, undefined, { request: again });
    expect(host.querySelector('.today-clock time')).not.toBeNull();
    expect(again).not.toHaveBeenCalled();
  });

  it('shows no clock, and no error, when the zone lookup fails or answers with something that is not a zone', async () => {
    const lisbon = dest({ country: 'Portugal', lat: 38.72, lng: -9.14, days: KYOTO.days });
    const bad = vi.fn((_url: string) => Promise.resolve({ ok: true as const, payload: { timezone: 'Not/AZone' } }));
    render(lisbon, false, undefined, { request: bad });
    await vi.waitFor(() => expect(bad).toHaveBeenCalled());
    await Promise.resolve();
    expect(host.querySelector('.today-clock')).toBeNull();
    const boom = vi.fn((_url: string): Promise<never> => Promise.reject(new Error('network down')));
    render(lisbon, false, undefined, { request: boom });
    await vi.waitFor(() => expect(boom).toHaveBeenCalled());
    await Promise.resolve();
    expect(host.querySelector('.today-clock')).toBeNull();
    expect(host.querySelector('.today-now')).not.toBeNull();
  });

  it('a day with no places says so and has no card', () => {
    render(dest({ days: [] }));
    expect(host.querySelector('.today-now')).toBeNull();
    expect(host.textContent).toContain('No activities planned yet.');
  });

  it('uses no location and sends nothing: no geolocation, no network', () => {
    const geo = { getCurrentPosition: vi.fn(), watchPosition: vi.fn() };
    Object.defineProperty(navigator, 'geolocation', { value: geo, configurable: true });
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const beacon = vi.fn();
    Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true });
    render();
    click('.today-done');
    click('.today-undo');
    expect(geo.getCurrentPosition).not.toHaveBeenCalled();
    expect(geo.watchPosition).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(beacon).not.toHaveBeenCalled();
  });

  it('is in Spanish for a Spanish page', () => {
    setLocale('es');
    render();
    expect(host.querySelector('h2')?.textContent).toBe('Hoy en Kyoto');
    expect(actionLabels()).toEqual(['Cómo llegar', 'Abrir en Maps', 'Hecho']);
    expect(host.querySelector('.today-widget-eyebrow')?.textContent).toBe('Siguiente');
  });

  it('uses text nodes only: a hostile name is shown as text', () => {
    render(dest({ days: [day('2027-03-11', [act('x', '<img src=x onerror=alert(1)>', { notes: '<b>bold</b>' })])] }));
    expect(host.querySelector('img')).toBeNull();
    expect(host.querySelector('b')).toBeNull();
    expect(heading()).toBe('<img src=x onerror=alert(1)>');
  });
});

describe('Apple Maps link and detection', () => {
  it('builds an https://maps.apple.com link from the name, the city and the coordinates', () => {
    expect(appleMapsPlaceUrl({ name: "Ichiran Ramen", city: 'Kyoto', lat: 35.01, lng: 135.77 })).toBe(
      'https://maps.apple.com/?q=Ichiran%20Ramen%2C%20Kyoto&ll=35.01%2C135.77',
    );
    expect(appleMapsPlaceUrl({ name: 'Pinned place', lat: 35.01, lng: 135.77 })).toBe('https://maps.apple.com/?ll=35.01%2C135.77');
    expect(appleMapsPlaceUrl({ name: 'Somewhere' })).toBe('https://maps.apple.com/?q=Somewhere');
    expect(appleMapsPlaceUrl({ name: 'Pinned place' })).toBeNull();
    expect(appleMapsPlaceUrl({ name: 'Bad', lat: 91, lng: 0 })).toBe('https://maps.apple.com/?q=Bad');
  });

  it.each([
    ['iPhone Safari', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Version/17.4 Mobile/15E148 Safari/604.1' }, true],
    ['iPhone Chrome', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 CriOS/124.0 Mobile/15E148 Safari/604.1' }, true],
    ['iPadOS as a Mac with touch', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.4 Safari/605.1.15', platform: 'MacIntel', maxTouchPoints: 5 }, true],
    ['macOS Safari', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.4 Safari/605.1.15', platform: 'MacIntel', maxTouchPoints: 0 }, true],
    ['macOS Chrome', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/124.0 Safari/537.36', platform: 'MacIntel', maxTouchPoints: 0 }, false],
    ['macOS Firefox', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:125.0) Gecko/20100101 Firefox/125.0', platform: 'MacIntel', maxTouchPoints: 0 }, false],
    ['Android Chrome', { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36', platform: 'Linux armv81' }, false],
    ['Windows Edge', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36 Edg/124.0', platform: 'Win32' }, false],
    ['no navigator', undefined, false],
  ])('%s', (_label, nav, expected) => {
    expect(prefersAppleMaps(nav)).toBe(expected);
  });
});

describe('the build switch VITE_FEATURE_TODAY', () => {
  it.each([
    [undefined, true], ['', true], ['true', true], ['1', true], ['on', true], ['anything', true],
    ['false', false], ['FALSE', false], [' 0 ', false], ['off', false], ['no', false],
  ])('%j -> %s', (flag, expected) => {
    expect(isTodayEnabled(flag)).toBe(expected);
  });

  it('is read from the build environment (on by default)', () => {
    vi.stubEnv('VITE_FEATURE_TODAY', '');
    expect(isTodayEnabled()).toBe(true);
    vi.stubEnv('VITE_FEATURE_TODAY', 'false');
    expect(isTodayEnabled()).toBe(false);
  });

  it('removes only the "Hoy" shortcut from the built manifest, and only when off', () => {
    const source = readFileSync(resolve(__dirname, '../public/manifest.json'), 'utf8');
    const urls = (json: string): string[] => (JSON.parse(json) as { shortcuts: Array<{ url: string }> }).shortcuts.map((s) => s.url);
    expect(urls(source)).toContain(TODAY_SHORTCUT_URL);
    expect(manifestForToday(source, true)).toBe(source);
    const off = urls(manifestForToday(source, false));
    expect(off).not.toContain(TODAY_SHORTCUT_URL);
    expect(off).toEqual(urls(source).filter((u) => u !== TODAY_SHORTCUT_URL));
    expect(off).toEqual(['./dashboard.html', './tokyo.html', './kyoto.html', './osaka.html']);
    // No manifest without shortcuts is touched.
    expect(manifestForToday('{"name":"x"}', false)).toBe('{"name":"x"}');
  });

  it('the shortcut opens a page that already exists', () => {
    const manifest = JSON.parse(readFileSync(resolve(__dirname, '../public/manifest.json'), 'utf8')) as { shortcuts: Array<{ name: string; url: string }> };
    const hoy = manifest.shortcuts.find((s) => s.name === 'Hoy')!;
    expect(hoy.url).toBe('./dashboard.html?today=1');
    expect(() => readFileSync(resolve(__dirname, '../dashboard.html'), 'utf8')).not.toThrow();
  });
});
