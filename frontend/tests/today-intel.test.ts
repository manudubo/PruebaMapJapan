// V4-07: the intelligence lines of the in-trip Today card: "Scheduled in 25 minutes", the offline travel estimate from the
// previous place, and the one-line weather read from the trip weather cache (no request offline).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiActivity, ApiDestination, ApiTrip } from '@/types';
import { renderTodayNow } from '@/modules/todayNowCard';
import { setLocale } from '@/i18n/locale';
import { cacheKeyFor, pickForecastWindow } from '@/modules/tripWeather';
import { setCache } from '@/modules/utils';
import { headlineOf, loadStopWeather, weatherLineText } from '@/modules/intel/stopWeather';
import { travelText } from '@/modules/intel/todayIntel';

// 11 Mar 2027 03:00 UTC is 12:00 in Tokyo; the stop is in Japan so "now" is read on the Tokyo clock.
const NOW = new Date(Date.UTC(2027, 2, 11, 3, 0, 0));

const act = (id: string, name: string, over: Partial<ApiActivity> = {}): ApiActivity => ({
  id, day_id: 'x', name, lat: 35.0394, lng: 135.7292, notes: null, is_optional: false, is_generic: false,
  maps_url: null, order_index: 0, time: null, ...over,
} as ApiActivity);

const day = (date: string, activities: ApiActivity[]) => ({ id: `day-${date}`, date, label: null, color_hex: null, order_index: 0, activities });
const dest = (activities: ApiActivity[], over: Partial<ApiDestination> = {}): ApiDestination => ({
  id: 'd1', trip_id: 't1', city_name: 'Kyoto', country: 'Japan', start_date: '2027-03-10', end_date: '2027-03-13',
  lat: 35.01, lng: 135.76, zoom_level: 12, order_index: 0, days: [day('2027-03-11', activities)], ...over,
});
const trip = (d: ApiDestination): ApiTrip => ({
  id: 'trip-7', user_id: 'u', name: 'Japan', description: null, start_date: '2027-03-10', end_date: '2027-03-13',
  cover_image_url: null, is_public: false, public_slug: null, destinations: [d],
});

const payload = {
  current: { temperature_2m: 14.4, weather_code: 2 },
  daily: { time: ['2027-03-11', '2027-03-12'], weather_code: [2, 61], temperature_2m_max: [16.2, 12], temperature_2m_min: [7, 6] },
};
function warmWeather(d: ApiDestination): void {
  const period = pickForecastWindow(d.start_date, d.end_date, '2027-03-11');
  setCache(cacheKeyFor(Number(d.lat), Number(d.lng), period), payload);
}

let host: HTMLElement;
let stop: (() => void) | undefined;
const flush = async (): Promise<void> => { for (let i = 0; i < 6; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); };

async function show(d: ApiDestination): Promise<HTMLElement> {
  stop?.();
  stop = renderTodayNow(host, { trip: trip(d), stop: d, now: () => NOW, appleMaps: false });
  await flush();
  return host;
}
const line = (cls: string): HTMLElement | null => host.querySelector<HTMLElement>(`.${cls}`);

beforeEach(() => {
  setLocale('en');
  localStorage.clear();
  host = document.createElement('div');
  document.body.appendChild(host);
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('no network in this test'); }));
});
afterEach(() => {
  stop?.();
  stop = undefined;
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('relative time of the next place', () => {
  it('says "in 25 minutes" for a place at 12:25 Tokyo time, next to its scheduled time', async () => {
    await show(dest([act('a1', 'Nishiki Market', { time: '12:25' })]));
    expect(line('today-now-rel')?.textContent).toBe('Scheduled in 25 minutes');
    expect(host.querySelector('.today-now-time')?.textContent).toBe('12:25');
  });
  it('says it was earlier for a time that has passed', async () => {
    await show(dest([act('a1', 'Nishiki Market', { time: '11:55' })]));
    expect(line('today-now-rel')?.textContent).toBe('Scheduled 5 minutes ago');
  });
  it('is absent for a place without a time, and the card still has its name and actions', async () => {
    await show(dest([act('a1', 'Nishiki Market')]));
    expect(line('today-now-rel')).toBeNull();
    expect(host.querySelector('.today-now-title')?.textContent).toBe('Nishiki Market');
    expect(host.querySelector('.today-done')).not.toBeNull();
  });
  it('is Spanish with the locale', async () => {
    setLocale('es');
    await show(dest([act('a1', 'Mercado Nishiki', { time: '12:25' })]));
    expect(line('today-now-rel')?.textContent).toBe('Programado dentro de 25 minutos');
  });
  it('does not announce itself: no live region on the lines', async () => {
    await show(dest([act('a1', 'Nishiki Market', { time: '12:25' })]));
    expect(host.querySelector('.today-now-intel [aria-live]')).toBeNull();
  });
  it('stops its minute timer when the card is stopped', async () => {
    await show(dest([act('a1', 'Nishiki Market', { time: '12:25' })]));
    const clear = vi.spyOn(globalThis, 'clearTimeout');
    stop?.();
    stop = undefined;
    expect(clear).toHaveBeenCalled();
  });
});

describe('travel estimate from the previous place', () => {
  const FIRST = act('a1', 'Nishiki Market', { lat: 35.005, lng: 135.7648 });
  const SECOND = act('a2', 'Kiyomizu-dera', { lat: 34.9949, lng: 135.785, order_index: 1 });
  it('is shown on the second stop and labelled as an estimate', async () => {
    localStorage.setItem('travelmap.today.done.trip-7', JSON.stringify(['a:a1']));
    await show(dest([FIRST, SECOND]));
    const text = line('today-now-travel')?.textContent ?? '';
    expect(text).toMatch(/^From Nishiki Market: about 2\.\d km, around \d+ min by transit\. Estimate in a straight line/);
  });
  it('is absent on the first stop (nothing before it) and when a place has no location', async () => {
    await show(dest([FIRST, SECOND]));
    expect(line('today-now-travel')).toBeNull();
    localStorage.setItem('travelmap.today.done.trip-7', JSON.stringify(['a:a1']));
    await show(dest([act('a1', 'Nishiki Market', { lat: null, lng: null }), SECOND]));
    expect(line('today-now-travel')).toBeNull();
  });
  it('travelText names a short leg on foot', () => {
    const text = travelText({ name: 'A', coords: [35.005, 135.7648], notes: null }, { name: 'B', coords: [35.0052, 135.7655], notes: null }, 'en');
    expect(text).toBe('From A: about 70 m, around 1 min on foot. Estimate in a straight line.');
  });
  it('travelText is null without coordinates', () => {
    expect(travelText({ name: 'A', notes: null }, { name: 'B', coords: [1, 2], notes: null }, 'en')).toBeNull();
  });
});

describe('weather line', () => {
  it('reads the trip weather cache and draws one line, with no request', async () => {
    const d = dest([act('a1', 'Nishiki Market')]);
    warmWeather(d);
    await show(d);
    expect(line('today-now-weather')?.textContent).toBe('Partly cloudy, 14° now');
    expect(fetch).not.toHaveBeenCalled();
  });
  it('removes its placeholder when there is nothing to show (offline, empty cache): no request, no error line', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await show(dest([act('a1', 'Nishiki Market')]));
    expect(line('today-now-weather')).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
  it('is not drawn for a stop without coordinates', async () => {
    await show(dest([act('a1', 'Nishiki Market')], { lat: null, lng: null }));
    expect(line('today-now-weather')).toBeNull();
  });
});

describe('loadStopWeather', () => {
  const input = { lat: 35.01, lng: 135.76, start: '2027-03-10', end: '2027-03-13' };
  it('requests once when online and the cache is empty, then caches it', async () => {
    const request = vi.fn(async () => ({ ok: true as const, payload }));
    const first = await loadStopWeather(input, NOW, { online: () => true, request });
    expect(first).toMatchObject({ code: 2 });
    expect(request).toHaveBeenCalledTimes(1);
    await loadStopWeather(input, NOW, { online: () => true, request });
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('never requests offline and answers null on a cache miss', async () => {
    const request = vi.fn();
    expect(await loadStopWeather(input, NOW, { online: () => false, request })).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });
  it('answers null for a failed request, a bad payload, and no coordinates', async () => {
    expect(await loadStopWeather(input, NOW, { online: () => true, request: async () => ({ ok: false, kind: 'unreachable' }) })).toBeNull();
    expect(await loadStopWeather(input, NOW, { online: () => true, request: async () => ({ ok: true, payload: { nope: 1 } }) })).toBeNull();
    expect(await loadStopWeather({ ...input, lat: null }, NOW, { online: () => true, request: vi.fn() })).toBeNull();
  });
  it('drops a corrupted cache entry and asks again when online', async () => {
    const period = pickForecastWindow(input.start, input.end, '2027-03-11');
    setCache(cacheKeyFor(input.lat, input.lng, period), { broken: true });
    const request = vi.fn(async () => ({ ok: true as const, payload }));
    expect(await loadStopWeather(input, NOW, { online: () => true, request })).not.toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('headlineOf is null for no view; weatherLineText names the condition and rounds the temperature', () => {
    expect(headlineOf(null)).toBeNull();
    expect(weatherLineText({ temp: 8.6, code: 61, kind: 'high' })).toBe('Rain, high 9°');
    expect(weatherLineText({ temp: 14.4, code: 0, kind: 'now' })).toBe('Clear, 14° now');
  });
});
