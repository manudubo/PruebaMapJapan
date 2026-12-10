/**
 * One-line weather for the stop shown on the Today card (V4-07). It reuses the trip weather card's own pieces
 * (modules/tripWeather.ts: forecast window, request URL, cache key, parser) and the same localStorage cache, so a
 * trip page that already drew the weather costs this line nothing, and a reload does not ask twice.
 *
 * Offline rule: with no network (`navigator.onLine === false`) only the cache is read; no request is made, and a
 * miss is "no line", never an error. Free Open-Meteo, no key.
 */

import { toCoords } from '../tripAdapter';
import { toIsoDate } from '../dates';
import { clearCache, getCache, setCache } from '../utils';
import { buildForecastUrl, cacheKeyFor, parseForecast, pickForecastWindow, requestForecast, type WeatherView } from '../tripWeather';
import { getWeatherCondition } from '../weatherIcons';
import { rememberZoneFromPayload } from '../stopZone';
import { t } from '@/i18n';

export interface StopWeatherInput {
  lat: number | string | null | undefined;
  lng: number | string | null | undefined;
  start: string | null | undefined;
  end: string | null | undefined;
}

export interface StopWeatherDeps {
  online?: () => boolean;
  request?: typeof requestForecast;
}

export interface StopWeather {
  temp: number;
  code: number;
  /** 'now' is the current temperature, 'high' the day's high. */
  kind: 'now' | 'high';
}

/** The headline of the view for today, or null. Pure. */
export function headlineOf(view: WeatherView | null): StopWeather | null {
  if (!view) return null;
  const { temp, code, kind } = view.headline;
  return Number.isFinite(temp) && Number.isFinite(code) ? { temp, code, kind } : null;
}

/** The weather for the stop (cache first, then one request when online), or null. Never throws. */
export async function loadStopWeather(input: StopWeatherInput, now: Date, deps: StopWeatherDeps = {}): Promise<StopWeather | null> {
  const coords = toCoords(input.lat ?? undefined, input.lng ?? undefined);
  if (!coords) return null;
  const today = toIsoDate(now);
  const period = pickForecastWindow(input.start, input.end, today);
  const key = cacheKeyFor(coords[0], coords[1], period);
  const cached = getCache<unknown>(key);
  if (cached !== null) {
    const view = parseForecast(cached, period, today);
    if (view) return headlineOf(view);
    clearCache(key); // corrupted entry: drop it
  }
  const online = deps.online ?? (() => typeof navigator === 'undefined' || navigator.onLine !== false);
  if (!online()) return null;
  const outcome = await (deps.request ?? requestForecast)(buildForecastUrl(coords[0], coords[1], period));
  if (!outcome.ok) return null;
  const view = parseForecast(outcome.payload, period, today);
  if (!view) return null;
  setCache(key, outcome.payload);
  rememberZoneFromPayload(coords[0], coords[1], outcome.payload); // the response names the stop's time zone: the destination clock reuses it
  return headlineOf(view);
}

/** "Partly cloudy, 14° now" / "Rain, high 9°". The temperature is rounded; the condition word is the card's own. */
export function weatherLineText(w: StopWeather): string {
  return t(w.kind === 'now' ? 'todayIntel.weatherNow' : 'todayIntel.weatherHigh', { condition: getWeatherCondition(w.code), temp: Math.round(w.temp) });
}
