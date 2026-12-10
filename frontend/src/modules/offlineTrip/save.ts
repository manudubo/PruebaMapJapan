/**
 * "Save for the trip" (WP-10): fetch everything the trip needs on the road, in the CLIENT, and write it to IndexedDB in
 * one go. Nothing is written unless the itinerary itself arrived: a save either leaves a complete copy or leaves the
 * previous one untouched.
 *
 * What is saved, and from where:
 *  - the itinerary with its notes: GET /trips/:id (the same call the page makes, with the session's own token);
 *  - the exchange rates and base currency: GET /trips/:id/budget. Owner only on the server; anyone else gets a refusal,
 *    which is not an error here (the copy simply has no rates);
 *  - the weather forecast of every stop that has a location: Open-Meteo, as the weather card does, rounded to ~1 km;
 *  - the trip page's own files, by asking the service worker (files.ts), so the saved trip opens on a cold start.
 * Nothing new goes to a server: the same three requests the page already makes, plus the forecast of the other cities.
 * No token is stored, none reaches the worker, and no geolocation is used.
 */
import { getTrip, ApiError } from '@/api/client';
import { realBudgetApi, type BudgetState } from '@/api/budgetApi';
import { requestPersistentStorage } from '@/modules/storagePersist';
import { toCoords } from '@/modules/tripAdapter';
import { toIsoDate } from '@/modules/dates';
import { buildForecastUrl, parseForecast, pickForecastWindow, requestForecast } from '@/modules/tripWeather';
import type { ApiDestination, ApiTrip } from '@/types';
import { askWorkerForTripFiles, type FilesResult } from './files';
import { SAVED_RECORD_VERSION, SavedStoreError, savedStore, type SavedForecast, type SavedStore, type SavedTrip } from './store';

export type SaveStep = 'trip' | 'rates' | 'weather' | 'files';
export const SAVE_STEPS: readonly SaveStep[] = ['trip', 'rates', 'weather', 'files'];

export type SaveErrorKind = 'offline' | 'server' | 'session' | 'quota' | 'unavailable' | 'failed';

/** Why a save did not happen, as a kind the panel turns into a sentence with what to do next. */
export class SaveError extends Error {
  constructor(readonly kind: SaveErrorKind, message?: string) {
    super(message ?? kind);
    this.name = 'SaveError';
  }
}

export interface SaveDeps {
  store: SavedStore;
  fetchTrip(tripId: string): Promise<ApiTrip>;
  fetchBudget(tripId: string): Promise<BudgetState>;
  fetchForecast(url: string): Promise<unknown | null>;
  /** Ask the worker for the app files; `onProgress` hears how many it has done. */
  askFiles(onProgress?: (done: number, total: number) => void): Promise<FilesResult | null>;
  now(): number;
  isOnline(): boolean;
}

export function defaultSaveDeps(): SaveDeps {
  return {
    store: savedStore(),
    fetchTrip: getTrip,
    fetchBudget: (id) => realBudgetApi.getBudget(id),
    fetchForecast: async (url) => {
      const outcome = await requestForecast(url);
      return outcome.ok ? outcome.payload : null;
    },
    askFiles: (onProgress) => askWorkerForTripFiles(undefined, onProgress),
    now: () => Date.now(),
    isOnline: () => navigator.onLine !== false,
  };
}

/** A failed request as a SaveError kind. */
export function classifySaveError(err: unknown, online: boolean): SaveError {
  if (err instanceof SaveError) return err;
  if (err instanceof SavedStoreError) return new SaveError(err.kind === 'failed' ? 'failed' : err.kind);
  if (err instanceof ApiError) {
    if (err.status === 401) return new SaveError('session');
    if (err.status >= 500 || err.status === 0 || err.status === 429) return new SaveError('server');
    return new SaveError('failed');
  }
  // A fetch TypeError, a token that could not be fetched, a timeout.
  return new SaveError(online ? 'server' : 'offline');
}

const ROUND = (n: number): number => Math.round(n * 100) / 100;

/** The forecast of one stop, or null when it has no location, the service did not answer, or the answer is unusable. */
async function forecastFor(dest: ApiDestination, today: string, deps: SaveDeps): Promise<SavedForecast | null> {
  const coords = toCoords(dest.lat, dest.lng);
  if (!coords) return null;
  const period = pickForecastWindow(dest.start_date, dest.end_date, today);
  const payload = await deps.fetchForecast(buildForecastUrl(coords[0], coords[1], period)).catch(() => null);
  if (payload === null || parseForecast(payload, period, today) === null) return null;
  return { fetchedAt: deps.now(), lat: ROUND(coords[0]), lng: ROUND(coords[1]), payload };
}

/** At most `limit` forecast requests at a time (a trip with a dozen stops must not open a dozen connections). */
async function forecasts(trip: ApiTrip, deps: SaveDeps, limit = 3): Promise<Record<string, SavedForecast>> {
  const today = toIsoDate(new Date(deps.now()));
  const out: Record<string, SavedForecast> = {};
  const queue = trip.destinations.slice();
  const worker = async (): Promise<void> => {
    for (let dest = queue.shift(); dest !== undefined; dest = queue.shift()) {
      const forecast = await forecastFor(dest, today, deps);
      if (forecast) out[String(dest.id)] = forecast;
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, worker));
  return out;
}

function dataBytes(parts: unknown): number {
  return new TextEncoder().encode(JSON.stringify(parts)).length;
}

export interface SaveInput {
  sub: string;
  tripId: string;
  /** Called as each step starts (n is 1-based). */
  onStep?: (step: SaveStep, n: number, total: number) => void;
  /** The app files are fetched by the worker while the rest is saved; called after each file (done of total). */
  onFilesProgress?: (done: number, total: number) => void;
}

/**
 * Save the trip. Resolves with the record that was written. Rejects with a SaveError and writes nothing when the
 * itinerary could not be fetched or stored.
 */
export async function saveForTrip(input: SaveInput, deps: SaveDeps = defaultSaveDeps()): Promise<SavedTrip> {
  if (!deps.isOnline()) throw new SaveError('offline');
  const { sub, tripId, onStep, onFilesProgress } = input;
  const total = SAVE_STEPS.length;
  try {
    // The app files are the slowest part (dozens of requests, measured >10 s in production when they ran last), and they
    // depend on nothing else: the worker starts at once and the itinerary, rates and weather are fetched meanwhile.
    const filesJob = deps.askFiles(onFilesProgress).catch(() => null);

    onStep?.('trip', 1, total);
    const trip = await deps.fetchTrip(tripId);

    // Rates do not depend on the weather: both run at the same time.
    onStep?.('rates', 2, total);
    onStep?.('weather', 3, total);
    const [budget, weather] = await Promise.all([
      deps
        .fetchBudget(tripId)
        .then((state): SavedTrip['budget'] => ({ baseCurrency: state.base_currency, rates: state.rates, fetchedAt: deps.now() }))
        .catch(() => null), // not the owner, or the call failed: the copy has no rates, which the panel says
      forecasts(trip, deps),
    ]);

    onStep?.('files', 4, total);
    const result = await filesJob;
    const files: SavedTrip['files'] = result?.ok ? { count: result.total, bytes: result.bytes, cachedAt: deps.now() } : null;

    const now = deps.now();
    const record: SavedTrip = {
      key: `${sub}/${tripId}`,
      sub,
      tripId,
      v: SAVED_RECORD_VERSION,
      savedAt: now,
      savedByUser: now,
      trip,
      budget,
      weather,
      files,
      dataBytes: dataBytes({ trip, budget, weather }),
    };
    await deps.store.put(record);
    // Ask the browser to keep this origin's storage; a one-shot, silent request that this tap makes legitimate.
    void requestPersistentStorage();
    return record;
  } catch (err) {
    throw classifySaveError(err, deps.isOnline());
  }
}

/**
 * After a load that came from the network: bring the saved copy of this trip up to date, if the person saved it. The
 * rates and forecasts keep their own age (they are refreshed by Save, and a forecast also when its card loads).
 * Resolves with the record, or null when there is no saved copy (nothing is created: only a tap on Save does that).
 */
export async function refreshSavedTrip(sub: string, trip: ApiTrip, deps: Pick<SaveDeps, 'store' | 'now'> = defaultSaveDeps()): Promise<SavedTrip | null> {
  return deps.store.update(sub, String(trip.id), (current) => ({
    ...current,
    trip,
    savedAt: deps.now(),
    dataBytes: dataBytes({ trip, budget: current.budget, weather: current.weather }),
  }));
}
