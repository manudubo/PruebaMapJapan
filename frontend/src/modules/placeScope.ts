/**
 * How far a place search may reach. Pure geometry plus one orchestration function, shared by the
 * editor's destination search (restricted to the trip's countries) and the "add a place" search
 * (restricted to a radius around the stop's city). No DOM; the geocoder is injected
 * (tests/placeScope.test.ts).
 */

import { t } from '@/i18n';
import { describeCountries } from './countries';
import { searchNominatim, type NominatimResult } from './geocoder';

/**
 * An activity can be at most this far from the city of its stop.
 *
 * Why 400 km and not the 30 km the map zoom suggests: a day trip is the point of listing a place under
 * a city. Madrid -> Toledo (about 70 km), Takayama -> Shirakawa-go (about 50 km), Kyoto -> Himeji
 * (about 100 km), Tokyo -> Nikko (about 130 km) are all well inside it, and so is a long
 * out-and-back by high-speed train. Beyond it a hit is a homonym in another region or country (the
 * "Retiro" of Lima, not the park of Madrid), which is the mistake the owner saw.
 */
export const MAX_PLACE_DISTANCE_KM = 400;

/** From this distance a result carries a "N km from <city>" label, so a far hit is not picked by accident. */
export const FAR_PLACE_LABEL_KM = 30;

const EARTH_RADIUS_KM = 6371;
const KM_PER_DEGREE = (Math.PI * EARTH_RADIUS_KM) / 180;

export interface LatLng {
  lat: number;
  lng: number;
}

/** Great-circle distance in km. Longitudes wrap, so the antimeridian needs no special case. */
export function haversineKm(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/**
 * Nominatim viewbox "minLng,minLat,maxLng,maxLat" that contains the circle of `km` around a point, or
 * null when no such box can be drawn: bad input, a circle that touches a pole (longitude degrees shrink
 * to nothing there) or one that crosses the antimeridian (the box would need west > east). The caller
 * then sends no box and relies on the distance filter.
 */
export function boundingViewbox(lat: number, lng: number, km: number): string | null {
  if (![lat, lng, km].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || km <= 0) return null;
  const dLat = km / KM_PER_DEGREE;
  if (Math.abs(lat) + dLat >= 90) return null;
  // The widest part of the circle is at the latitude closest to the pole.
  const widest = Math.cos(((Math.abs(lat) + dLat) * Math.PI) / 180);
  const dLng = km / (KM_PER_DEGREE * widest);
  if (dLng >= 180 || lng - dLng < -180 || lng + dLng > 180) return null;
  const round = (n: number): number => Math.round(n * 1e4) / 1e4;
  return [round(lng - dLng), round(lat - dLat), round(lng + dLng), round(lat + dLat)].join(',');
}

/** The inline hint shown when the distance filter removed results. */
export function distanceNotice(cityName: string, km: number = MAX_PLACE_DISTANCE_KM): string {
  return t('editor.scope.distance', { km, city: cityName.trim() || t('editor.scope.thisCity') });
}

/**
 * Results within the cap, nearest context labelled. Rows without usable coordinates are dropped
 * silently (they cannot be placed anyway); `removed` counts only the rows dropped for being too far.
 */
export function scopeResults(
  results: readonly NominatimResult[],
  center: LatLng,
  cityName: string,
  maxKm: number = MAX_PLACE_DISTANCE_KM,
): { results: NominatimResult[]; removed: number } {
  const kept: NominatimResult[] = [];
  let removed = 0;
  const city = cityName.trim() || t('editor.scope.theCity');
  for (const r of results) {
    const lat = Number(r.lat);
    const lng = Number(r.lon);
    if (r.lat === '' || r.lon === '' || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
    const km = haversineKm(center, { lat, lng });
    if (km > maxKm) { removed += 1; continue; }
    kept.push(km > FAR_PLACE_LABEL_KM ? { ...r, display_name: t('editor.scope.kmFrom', { name: r.display_name, km: Math.round(km), city }) } : r);
  }
  return { results: kept, removed };
}

/** What a place search is allowed to return. */
export interface SearchScope {
  /** The stop's city centre; null when the stop has no coordinates. */
  center: LatLng | null;
  cityName: string;
  /** Upper-case ISO codes to restrict to; [] = no restriction. Used only when there is no centre. */
  countrycodes: readonly string[];
}

/** A search answer: the rows plus an optional inline explanation of how they were limited. */
export interface SearchOutcome {
  results: NominatimResult[];
  notice?: string;
}

type Fetcher = (q: string, options?: { countrycodes?: string; viewbox?: string; bounded?: boolean }) => Promise<NominatimResult[]>;

/**
 * Run one search inside a scope.
 *  - With a centre: a bounded viewbox of MAX_PLACE_DISTANCE_KM (when one can be drawn), and the same limit
 *    applied again to the answer, because Nominatim may ignore a bound. No country restriction: a day trip
 *    may cross a border (Geneva -> Chamonix), the distance is the rule. `notice` says so when rows were cut.
 *  - Without a centre: the trip's countries as `countrycodes`; no distance rule.
 *  - Neither: unrestricted, nothing to explain.
 */
export async function scopedSearch(q: string, scope: SearchScope, fetcher: Fetcher = searchNominatim): Promise<SearchOutcome> {
  if (scope.center) {
    const viewbox = boundingViewbox(scope.center.lat, scope.center.lng, MAX_PLACE_DISTANCE_KM);
    const raw = await fetcher(q, viewbox ? { viewbox, bounded: true } : {});
    const { results, removed } = scopeResults(raw, scope.center, scope.cityName);
    return removed > 0 ? { results, notice: distanceNotice(scope.cityName) } : { results };
  }
  if (scope.countrycodes.length > 0) {
    const raw = await fetcher(q, { countrycodes: scope.countrycodes.map((c) => c.toLowerCase()).join(',') });
    return raw.length === 0
      ? { results: raw, notice: t('editor.scope.onlyIn', { countries: describeCountries(scope.countrycodes) }) }
      : { results: raw };
  }
  return { results: await fetcher(q, {}) };
}
