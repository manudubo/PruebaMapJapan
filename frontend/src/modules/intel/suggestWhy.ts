/**
 * The "why" line of a suggestion card (V4-07): every proposal says what it was based on.
 *
 * Pure. Three reasons, tried in this order, and the first that holds is the one shown:
 *  - near     : the place is within walking distance (the estimate's own walk limit, see TRAVEL) of a place already in
 *               the shown day, so it adds almost no transfer. Names that place and the distance.
 *  - room     : the shown day has fewer than ROOM_BELOW places, so it has a free slot (the overload hint starts at 8).
 *  - city     : otherwise, how far it is from the stop's centre (it was chosen because it is around the city).
 * With no location of its own a candidate can only be "city" without a distance.
 */

import { distanceKm, estimateTravel, toPoint, type MaybePoint } from './travel';

/** A day with fewer places than this has room for one more (4 places is a light day; the overload hint starts at 8). */
export const ROOM_BELOW = 5;

export type SuggestionWhy =
  | { kind: 'near'; place: string; km: number; minutes: number }
  | { kind: 'room'; places: number }
  | { kind: 'city'; km: number | null };

export interface WhyPlace {
  name: string;
  lat?: number | null;
  lng?: number | null;
}

export function suggestionWhy(
  candidate: MaybePoint,
  shownDay: readonly WhyPlace[],
  cityCentre: MaybePoint,
): SuggestionWhy {
  if (toPoint(candidate)) {
    let best: { place: string; km: number; minutes: number } | null = null;
    for (const p of shownDay) {
      const est = estimateTravel(candidate, p);
      if (est && est.mode === 'walk' && (!best || est.km < best.km)) best = { place: p.name, km: est.km, minutes: est.minutes };
    }
    if (best) return { kind: 'near', ...best };
  }
  if (shownDay.length < ROOM_BELOW) return { kind: 'room', places: shownDay.length };
  return { kind: 'city', km: distanceKm(candidate, cityCentre) };
}
