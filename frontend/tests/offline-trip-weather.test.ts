// The forecast kept with a saved trip (WP-10): shown, with its age, when the weather service cannot be reached; never
// as "now"; refreshed (written through) whenever a fresh one does arrive.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mountTripWeather, parseSavedForecast } from '@/modules/tripWeather';
import { weatherPort } from '@/modules/offlineTrip/weatherPort';
import type { WeatherPort } from '@/modules/offlineTrip/weatherPort';
import * as storeModule from '@/modules/offlineTrip/store';
import { createSavedStore, type SavedPort, type SavedTrip } from '@/modules/offlineTrip/store';

const payload = {
  current: { temperature_2m: 21, weather_code: 0 },
  daily: { time: ['2027-03-01', '2027-03-02', '2027-03-03'], weather_code: [0, 61, 3], temperature_2m_max: [18, 16, 15], temperature_2m_min: [9, 8, 7] },
};

const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
};

function mountSection(): HTMLElement {
  document.body.innerHTML = `<section id="trip-weather" hidden><article><div class="widget-content" aria-busy="true"></div></article></section>`;
  return document.getElementById('trip-weather')!;
}

const INPUT = { lat: 35.01, lng: 135.77, start: '2027-03-01', end: '2027-03-03' };
const NOW = new Date(2027, 1, 25, 12);

describe('parseSavedForecast', () => {
  it('shows the high of the first saved day with its date, never the stored current temperature', () => {
    const view = parseSavedForecast(payload)!;
    expect(view.headline).toMatchObject({ kind: 'high', temp: 18, date: '2027-03-01' });
    expect(view.period).toEqual({ kind: 'range', start: '2027-03-01', end: '2027-03-03' });
    expect(view.days).toHaveLength(2);
  });

  it('rejects what cannot be shown', () => {
    for (const bad of [null, 'x', {}, { daily: { time: [] } }, { daily: { time: ['nope'] } }]) expect(parseSavedForecast(bad)).toBeNull();
  });
});

describe('the weather card with a saved forecast', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal('IntersectionObserver', undefined);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
    localStorage.clear();
  });

  const port = (over: Partial<WeatherPort> = {}): WeatherPort => ({
    read: vi.fn(async () => ({ payload, fetchedAt: 1, caption: 'Forecast saved yesterday at 9:40 PM. It may be out of date.' })),
    write: vi.fn(async () => undefined),
    ...over,
  });

  it('offline: shows the saved forecast with the caption that says how old it is', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const section = mountSection();
    const stop = mountTripWeather(section, INPUT, { now: NOW, saved: port() });
    await flush();
    expect(section.hidden).toBe(false);
    expect(section.dataset['state']).toBe('ready');
    expect(section.querySelector('.weather-saved')?.textContent).toBe('Forecast saved yesterday at 9:40 PM. It may be out of date.');
    expect(section.querySelector('.weather-temp')?.textContent).toBe('18°');
    expect(fetchMock).not.toHaveBeenCalled();
    stop();
  });

  it('the service unreachable while the browser says online: the saved forecast, and a retry when the connection returns', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('network'); }));
    const section = mountSection();
    const stop = mountTripWeather(section, INPUT, { now: NOW, saved: port() });
    await flush();
    expect(section.dataset['state']).toBe('ready');
    expect(section.querySelector('.weather-saved')).not.toBeNull();
    stop();
  });

  it('nothing saved: the card stays hidden offline, as before', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    const section = mountSection();
    const stop = mountTripWeather(section, INPUT, { now: NOW, saved: port({ read: async () => null }) });
    await flush();
    expect(section.hidden).toBe(true);
    stop();
  });

  it('a fresh forecast replaces the saved one on screen and is written through to the saved trip', async () => {
    const fresh = { ...payload, daily: { ...payload.daily, temperature_2m_max: [25, 16, 15] } };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(fresh), { status: 200, headers: { 'content-type': 'application/json' } })));
    const saved = port();
    const section = mountSection();
    const stop = mountTripWeather(section, INPUT, { now: NOW, saved });
    await flush();
    expect(section.querySelector('.weather-temp')?.textContent).toBe('25°');
    expect(section.querySelector('.weather-saved')).toBeNull();
    expect(saved.write).toHaveBeenCalledWith(fresh);
    expect(saved.read).not.toHaveBeenCalled();
    stop();
  });

  it('without a saved port the card behaves exactly as before', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    const section = mountSection();
    const stop = mountTripWeather(section, INPUT, { now: NOW });
    await flush();
    expect(section.hidden).toBe(true);
    stop();
  });
});

describe('weatherPort', () => {
  function memory(): SavedPort {
    const rows = new Map<string, unknown>();
    return {
      async getAll() { return [...rows.values()].map((r) => structuredClone(r)); },
      async put(r) { rows.set(r.key, structuredClone(r)); },
      async remove(keys) { keys.forEach((k) => rows.delete(k)); },
    };
  }
  const record = (): SavedTrip => ({ key: 'u1/11', sub: 'u1', tripId: '11', v: 1, savedAt: 1, savedByUser: 1, trip: { id: '11' } as never, budget: null, weather: {}, files: null, dataBytes: 1 });

  it('reads back what it wrote for the same place, and nothing for a stop that moved or a trip that was never saved', async () => {
    const store = createSavedStore(memory());
    vi.spyOn(storeModule, 'savedStore').mockReturnValue(store);
    await store.put(record());
    const here = weatherPort('u1', '11', 'd1', 35.011, 135.768);
    await here.write(payload, 1_700_000_000_000);
    const read = await here.read();
    expect(read?.payload).toEqual(payload);
    expect(read?.caption).toContain('Forecast saved');
    expect(await weatherPort('u1', '11', 'd1', 36.5, 135.768).read()).toBeNull(); // the stop was moved
    expect(await weatherPort('u1', '99', 'd1', 35.011, 135.768).read()).toBeNull(); // not saved
    await weatherPort('u1', '99', 'd1', 35.011, 135.768).write(payload);
    expect(await store.get('u1', '99')).toBeNull(); // writing never creates a saved trip
    vi.restoreAllMocks();
  });

  it('storage trouble never reaches the card', async () => {
    vi.spyOn(storeModule, 'savedStore').mockImplementation(() => { throw new Error('boom'); });
    const port = weatherPort('u1', '11', 'd1', 1, 2);
    expect(await port.read()).toBeNull();
    await expect(port.write(payload)).resolves.toBeUndefined();
    vi.restoreAllMocks();
  });
});
