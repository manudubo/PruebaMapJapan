/**
 * The saved forecast of one stop, for the weather card (modules/tripWeather.ts): read when the weather service cannot be
 * reached, written whenever a fresh forecast does arrive (so a saved trip keeps its forecast current without a second
 * request). Only a trip the person saved has anything to read or write; for any other trip both calls do nothing.
 */
import '@/i18n/areas/savedTrip';
import { t } from '@/i18n';
import { whenText } from './age';
import { savedStore, type SavedForecast } from './store';

export interface SavedWeather {
  payload: unknown;
  fetchedAt: number;
  /** "Forecast saved today at 21:40. It may be out of date." */
  caption: string;
}

export interface WeatherPort {
  /** The stored forecast for these coordinates, or null (no saved trip, no forecast for this stop, moved stop). */
  read(): Promise<SavedWeather | null>;
  /** Replace the stored forecast with a fresh one. Never throws. */
  write(payload: unknown, fetchedAt?: number): Promise<void>;
}

const ROUND = (n: number): number => Math.round(n * 100) / 100;

export function weatherPort(sub: string, tripId: string, destinationId: string, lat: number, lng: number): WeatherPort {
  return {
    async read() {
      try {
        const record = await savedStore().get(sub, tripId);
        const saved = record?.weather[destinationId];
        // A stop whose location was edited since the save is not the place this forecast is about.
        if (!saved || saved.lat !== ROUND(lat) || saved.lng !== ROUND(lng)) return null;
        return { payload: saved.payload, fetchedAt: saved.fetchedAt, caption: t('savedTrip.weather.caption', { when: whenText(saved.fetchedAt) }) };
      } catch {
        return null;
      }
    },
    async write(payload, fetchedAt = Date.now()) {
      try {
        const forecast: SavedForecast = { fetchedAt, lat: ROUND(lat), lng: ROUND(lng), payload };
        await savedStore().update(sub, tripId, (current) => ({ ...current, weather: { ...current.weather, [destinationId]: forecast } }));
      } catch {
        // Storage trouble must never reach the weather card.
      }
    },
  };
}
