/**
 * The IANA time zone of a stop, for the Today card's destination clock, for any country.
 *
 * The trip model has no zone per stop, but the free Open-Meteo forecast the app already asks for (timezone=auto) answers
 * with the zone of the coordinates in its `timezone` field. The order of lookup, cheapest first, never throwing:
 *   1. Japan (one zone, no daylight saving): Asia/Tokyo, from the country alone, no data needed.
 *   2. The zone remembered for these coordinates (a few bytes in this browser's localStorage, nothing sent anywhere).
 *   3. The trip weather card's cached response for the stop, which carries the zone (no request).
 *   4. One small forecast request (modules/tripWeather.ts buildZoneUrl), only when online. Lazy: the card asks after it is
 *      on screen. Its failure is silent: no zone, so no clock, never a wrong one.
 */
import { toCoords } from './tripAdapter';
import { toIsoDate } from './dates';
import { codeForCountryName } from './countries';
import { getCache } from './utils';
import { buildZoneUrl, cacheKeyFor, pickForecastWindow, requestForecast } from './tripWeather';
import { isTimeZone } from './tripClock';

/** Japan Standard Time all year: one zone for the whole country, so a stop in Japan needs no lookup. */
export const JAPAN_TIME_ZONE = 'Asia/Tokyo';

/** localStorage key prefix of the remembered zones (listed in auth/clientState.ts so signing out forgets them). */
export const ZONE_KEY_PREFIX = 'travelmap.tz.';

export interface StopZoneInput {
  country?: string | null;
  lat?: number | string | null;
  lng?: number | string | null;
  start_date?: string | null;
  end_date?: string | null;
}

export interface StopZoneDeps {
  online?: () => boolean;
  request?: typeof requestForecast;
}

/** The IANA zone an Open-Meteo payload names, or null when absent or not a zone this browser knows. */
export function zoneFromPayload(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const zone = (payload as { timezone?: unknown }).timezone;
  return typeof zone === 'string' && isTimeZone(zone) ? zone : null;
}

function coordsOf(stop: StopZoneInput): [number, number] | undefined {
  return toCoords(stop.lat ?? undefined, stop.lng ?? undefined);
}

function zoneKey(coords: readonly [number, number]): string {
  return `${ZONE_KEY_PREFIX}${coords[0].toFixed(2)}_${coords[1].toFixed(2)}`;
}

/** Remember the zone of a place (rounded to ~1 km, like the weather cache). Storage blocked or full: forgotten, silently. */
export function rememberZone(lat: number, lng: number, zone: string): void {
  try {
    window.localStorage.setItem(zoneKey([lat, lng]), zone);
  } catch {
    /* storage blocked or full */
  }
}

/** Learn the zone from a forecast response that was fetched anyway. */
export function rememberZoneFromPayload(lat: number, lng: number, payload: unknown): void {
  const zone = zoneFromPayload(payload);
  if (zone) rememberZone(lat, lng, zone);
}

/** The zone of the stop when it is known without asking anyone (Japan, the remembered zone, the weather cache), else null. */
export function knownStopZone(stop: StopZoneInput, now: Date = new Date()): string | null {
  if (codeForCountryName(stop.country ?? '') === 'JP') return JAPAN_TIME_ZONE;
  const coords = coordsOf(stop);
  if (!coords) return null;
  try {
    const remembered = window.localStorage.getItem(zoneKey(coords));
    if (isTimeZone(remembered)) return remembered;
  } catch {
    /* storage blocked */
  }
  const period = pickForecastWindow(stop.start_date, stop.end_date, toIsoDate(now));
  const fromWeather = zoneFromPayload(getCache<unknown>(cacheKeyFor(coords[0], coords[1], period)));
  if (fromWeather) rememberZone(coords[0], coords[1], fromWeather);
  return fromWeather;
}

/** The zone of the stop, asking Open-Meteo once when nothing local knows it. Never throws; null when it cannot be known. */
export async function resolveStopZone(stop: StopZoneInput, now: Date = new Date(), deps: StopZoneDeps = {}): Promise<string | null> {
  try {
    const known = knownStopZone(stop, now);
    if (known) return known;
    const coords = coordsOf(stop);
    if (!coords) return null;
    const online = deps.online ?? (() => typeof navigator === 'undefined' || navigator.onLine !== false);
    if (!online()) return null;
    const outcome = await (deps.request ?? requestForecast)(buildZoneUrl(coords[0], coords[1]));
    if (!outcome.ok) return null;
    const zone = zoneFromPayload(outcome.payload);
    if (zone) rememberZone(coords[0], coords[1], zone);
    return zone;
  } catch {
    return null;
  }
}
