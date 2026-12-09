// The time zone of a stop in any country: Japan fast path, the zone from the Open-Meteo response, one lazy request, failure-silent.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { knownStopZone, rememberZoneFromPayload, resolveStopZone, zoneFromPayload, ZONE_KEY_PREFIX } from '@/modules/stopZone';
import { buildForecastUrl, cacheKeyFor, pickForecastWindow } from '@/modules/tripWeather';
import { loadStopWeather } from '@/modules/intel/stopWeather';
import { setCache } from '@/modules/utils';
import { USER_STORAGE_PREFIXES } from '@/auth/clientState';

const NOW = new Date('2027-03-11T12:00:00Z');
const LISBON = { country: 'Portugal', lat: 38.7223, lng: -9.1393, start_date: '2027-03-10', end_date: '2027-03-13' };
const ok = (payload: unknown) => vi.fn((_url: string) => Promise.resolve({ ok: true as const, payload }));

beforeEach(() => localStorage.clear());

describe('zoneFromPayload', () => {
  it('reads the IANA zone Open-Meteo names, and nothing else', () => {
    expect(zoneFromPayload({ timezone: 'Europe/Lisbon' })).toBe('Europe/Lisbon');
    expect(zoneFromPayload({ timezone: 'GMT' })).toBe('GMT');
    expect(zoneFromPayload({ timezone: 'Not/AZone' })).toBeNull();
    expect(zoneFromPayload({ timezone: 5 })).toBeNull();
    expect(zoneFromPayload({})).toBeNull();
    expect(zoneFromPayload(null)).toBeNull();
    expect(zoneFromPayload('Europe/Lisbon')).toBeNull();
  });
});

describe('knownStopZone', () => {
  it('is Asia/Tokyo for Japan with no data at all, in any language', () => {
    expect(knownStopZone({ country: 'Japan' })).toBe('Asia/Tokyo');
    expect(knownStopZone({ country: 'Japón' })).toBe('Asia/Tokyo');
    expect(knownStopZone({ country: 'JP' })).toBe('Asia/Tokyo');
  });

  it('is unknown for another country until a weather response names the zone', () => {
    expect(knownStopZone(LISBON, NOW)).toBeNull();
    expect(knownStopZone({ country: 'Portugal' }, NOW)).toBeNull(); // no coordinates
  });

  it('reads the zone from the weather card cache already on this device, and remembers it', () => {
    const period = pickForecastWindow(LISBON.start_date, LISBON.end_date, '2027-03-11');
    setCache(cacheKeyFor(LISBON.lat, LISBON.lng, period), { timezone: 'Europe/Lisbon', daily: {} });
    expect(knownStopZone(LISBON, NOW)).toBe('Europe/Lisbon');
    expect(localStorage.getItem(`${ZONE_KEY_PREFIX}38.72_-9.14`)).toBe('Europe/Lisbon');
  });

  it('ignores a remembered value that is not a zone, and survives blocked storage', () => {
    localStorage.setItem(`${ZONE_KEY_PREFIX}38.72_-9.14`, 'garbage');
    expect(knownStopZone(LISBON, NOW)).toBeNull();
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(knownStopZone(LISBON, NOW)).toBeNull();
    get.mockRestore();
  });

  it('the remembered zones are forgotten on sign-out', () => {
    expect(USER_STORAGE_PREFIXES).toContain(ZONE_KEY_PREFIX);
  });
});

describe('resolveStopZone', () => {
  it('asks once for a stop whose zone is unknown (Portugal -> Europe/Lisbon), then never again', async () => {
    const request = ok({ timezone: 'Europe/Lisbon', current: { temperature_2m: 14 } });
    expect(await resolveStopZone(LISBON, NOW, { request, online: () => true })).toBe('Europe/Lisbon');
    expect(request).toHaveBeenCalledTimes(1);
    const url = String(request.mock.calls[0]?.[0]);
    expect(url).toContain('api.open-meteo.com');
    expect(url).toContain('latitude=38.72');
    expect(url).toContain('timezone=auto');
    expect(await resolveStopZone(LISBON, NOW, { request, online: () => true })).toBe('Europe/Lisbon');
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('makes no request for Japan or when the zone is already remembered', async () => {
    const request = ok({ timezone: 'Europe/Lisbon' });
    expect(await resolveStopZone({ country: 'Japan', lat: 35, lng: 135 }, NOW, { request })).toBe('Asia/Tokyo');
    rememberZoneFromPayload(38.72, -9.14, { timezone: 'Europe/Lisbon' });
    expect(await resolveStopZone(LISBON, NOW, { request })).toBe('Europe/Lisbon');
    expect(request).not.toHaveBeenCalled();
  });

  it('learns the zone from the weather request the Today card already makes (no second call)', async () => {
    const request = ok({
      timezone: 'Europe/Lisbon',
      current: { temperature_2m: 12, weather_code: 1 },
      daily: { time: ['2027-03-11'], weather_code: [1], temperature_2m_max: [16], temperature_2m_min: [9] },
    });
    await loadStopWeather({ lat: LISBON.lat, lng: LISBON.lng, start: LISBON.start_date, end: LISBON.end_date }, NOW, { request, online: () => true });
    expect(request).toHaveBeenCalledTimes(1);
    expect(String(request.mock.calls[0]?.[0])).toBe(buildForecastUrl(LISBON.lat, LISBON.lng, pickForecastWindow(LISBON.start_date, LISBON.end_date, '2027-03-11')));
    const none = ok({});
    expect(await resolveStopZone(LISBON, NOW, { request: none })).toBe('Europe/Lisbon');
    expect(none).not.toHaveBeenCalled();
  });

  it('fails silently: offline, no coordinates, a failed or malformed response, a thrown error', async () => {
    const request = ok({ timezone: 'Europe/Lisbon' });
    expect(await resolveStopZone(LISBON, NOW, { request, online: () => false })).toBeNull();
    expect(await resolveStopZone({ country: 'Portugal' }, NOW, { request })).toBeNull();
    expect(request).not.toHaveBeenCalled();
    const failed = vi.fn((_url: string) => Promise.resolve({ ok: false as const, kind: 'bad-response' as const }));
    expect(await resolveStopZone(LISBON, NOW, { request: failed, online: () => true })).toBeNull();
    expect(await resolveStopZone(LISBON, NOW, { request: ok({ timezone: 'Nope' }), online: () => true })).toBeNull();
    expect(await resolveStopZone(LISBON, NOW, { request: ok('<html>'), online: () => true })).toBeNull();
    const boom = vi.fn((_url: string): ReturnType<typeof request> => Promise.reject(new Error('down')));
    expect(await resolveStopZone(LISBON, NOW, { request: boom as never, online: () => true })).toBeNull();
    expect(localStorage.length).toBe(0);
  });
});
