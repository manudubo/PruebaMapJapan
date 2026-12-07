/**
 * Travel estimate between two places, pure and offline (V4-07). No routing service, no key, no request:
 * the straight line between the two points, stretched by a detour factor, at a walking or a transit speed.
 *
 * It is an ESTIMATE and every surface that shows it says so. Constants are explicit and documented so a
 * threshold is never a magic number inside a view (the owner's rule: proposes in context, shows why).
 */

import { haversineKm, type LatLng } from '../placeScope';

export const TRAVEL = {
  /** Streets are not straight: the walked or ridden path is about 30 % longer than the straight line (common planning figure). */
  DETOUR: 1.3,
  /** Easy walking pace with a bag and photo stops: 4.5 km/h (the usual 5 km/h, a little slower). */
  WALK_KMH: 4.5,
  /** Up to this path length (1.5 km, about 20 min) the estimate is on foot; beyond it, transit. */
  WALK_MAX_KM: 1.5,
  /** City transit (metro, bus, tram) while the path is within CITY_LEG_KM: 20 km/h door to door. */
  CITY_KMH: 20,
  /** Walk to the stop, wait, walk from the stop: 15 min on top of the ride, so a 1.5 km ride is no quicker than the 20 min walk (no jump at the walk limit). */
  CITY_OVERHEAD_MIN: 15,
  /** The first 10 km of the path are ridden at the city speed (45 min door to door) ... */
  CITY_LEG_KM: 10,
  /** ... and what is beyond it at regional-rail speed, 80 km/h (a day trip to the next town). Continuous at 10 km. */
  RAIL_KMH: 80,
} as const;

export type TravelMode = 'walk' | 'transit';

export interface TravelEstimate {
  /** Straight-line distance, km. */
  km: number;
  /** Whole minutes, at least 1. */
  minutes: number;
  mode: TravelMode;
}

export type MaybePoint = { lat?: number | null; lng?: number | null } | null | undefined;

/** A usable point: both halves finite and inside the globe; a (0, 0) pair is a missing location, not the Atlantic. */
export function toPoint(p: MaybePoint): LatLng | null {
  if (!p) return null;
  const { lat, lng } = p;
  if (typeof lat !== 'number' || typeof lng !== 'number') return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (lat === 0 && lng === 0) return null;
  return { lat, lng };
}

/** Straight-line km, or null when either place has no location. */
export function distanceKm(a: MaybePoint, b: MaybePoint): number | null {
  const pa = toPoint(a);
  const pb = toPoint(b);
  return pa && pb ? haversineKm(pa, pb) : null;
}

/** Minutes for a path of `pathKm` km (already stretched by the detour) in the given mode; continuous and increasing. */
function minutesFor(pathKm: number, mode: TravelMode): number {
  if (mode === 'walk') return (pathKm / TRAVEL.WALK_KMH) * 60;
  const city = Math.min(pathKm, TRAVEL.CITY_LEG_KM);
  const rail = Math.max(0, pathKm - TRAVEL.CITY_LEG_KM);
  return TRAVEL.CITY_OVERHEAD_MIN + (city / TRAVEL.CITY_KMH) * 60 + (rail / TRAVEL.RAIL_KMH) * 60;
}

/**
 * The estimate from `a` to `b`, or null when a place has no location. Equal points give 1 minute on foot
 * (never "0 min": the place exists, the move is just short).
 */
export function estimateTravel(a: MaybePoint, b: MaybePoint): TravelEstimate | null {
  const km = distanceKm(a, b);
  if (km === null) return null;
  const pathKm = km * TRAVEL.DETOUR;
  const mode: TravelMode = pathKm <= TRAVEL.WALK_MAX_KM ? 'walk' : 'transit';
  return { km, minutes: Math.max(1, Math.round(minutesFor(pathKm, mode))), mode };
}

/** "850 m" under 1 km (rounded to 10 m), "1.2 km" under 10 km, "15 km" beyond; number and unit are the locale's own (Intl). */
export function formatKm(km: number, intlTag: string): string {
  if (km < 1) {
    const metres = Math.max(10, Math.round(km * 100) * 10);
    return new Intl.NumberFormat(intlTag, { style: 'unit', unit: 'meter', unitDisplay: 'short', maximumFractionDigits: 0 }).format(metres);
  }
  return new Intl.NumberFormat(intlTag, { style: 'unit', unit: 'kilometer', unitDisplay: 'short', maximumFractionDigits: km < 10 ? 1 : 0 }).format(km);
}

/** Hours and minutes of a duration, for the words the caller picks from its catalog. */
export function splitMinutes(minutes: number): { h: number; m: number } {
  const total = Math.max(0, Math.round(minutes));
  return { h: Math.floor(total / 60), m: total % 60 };
}
