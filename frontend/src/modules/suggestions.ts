/**
 * Suggested places in the city view (Wikidata through GET /api/suggestions).
 *
 * The owner's rules, all pure and unit-tested (tests/suggestions.test.ts):
 *  - always exactly SUGGESTIONS_SHOWN (3) cards while at least that many candidates remain;
 *  - a place that is added is replaced by the next candidate: the view keeps the whole candidate list and
 *    re-picks from it, it does not ask the server again;
 *  - never a place that is already in the city's itinerary, on ANY of its days: same name once normalised,
 *    or within SAME_PLACE_KM of an existing one;
 *  - a failed request yields null and the panel stays hidden.
 */

import { haversineKm } from './placeScope';

export interface SuggestionCandidate {
  name: string;
  description?: string;
  lat?: number;
  lng?: number;
  imageUrl?: string | null;
}

export interface KnownPlace {
  name: string;
  lat?: number | null;
  lng?: number | null;
}

/** Cards shown at once. */
export const SUGGESTIONS_SHOWN = 3;

/** Two places closer than this (150 m) are the same place, whatever they are called. */
export const SAME_PLACE_KM = 0.15;

/** Lower case, no accents, punctuation as single spaces: "Tōdai-ji" and "todai ji" are one name. */
export function normalizePlaceName(name: string): string {
  return String(name ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function point(p: KnownPlace): { lat: number; lng: number } | null {
  const lat = typeof p.lat === 'number' ? p.lat : NaN;
  const lng = typeof p.lng === 'number' ? p.lng : NaN;
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
}

/** Same normalised name, or both located within SAME_PLACE_KM. A blank name never matches by name. */
export function isSamePlace(a: KnownPlace, b: KnownPlace): boolean {
  const na = normalizePlaceName(a.name);
  if (na !== '' && na === normalizePlaceName(b.name)) return true;
  const pa = point(a);
  const pb = point(b);
  return pa !== null && pb !== null && haversineKm(pa, pb) <= SAME_PLACE_KM;
}

/**
 * The candidates to show: in the upstream's order, without anything already in the itinerary and without
 * repeats among themselves, at most `count`.
 */
export function pickSuggestions(
  candidates: readonly SuggestionCandidate[],
  existing: readonly KnownPlace[],
  count: number = SUGGESTIONS_SHOWN,
): SuggestionCandidate[] {
  const out: SuggestionCandidate[] = [];
  for (const c of candidates) {
    if (out.length >= count) break;
    if (normalizePlaceName(c.name) === '') continue;
    if (existing.some((e) => isSamePlace(c, e))) continue;
    if (out.some((o) => isSamePlace(c, o))) continue;
    out.push(c);
  }
  return out;
}

function toCandidate(row: unknown): SuggestionCandidate | null {
  if (typeof row !== 'object' || row === null) return null;
  const r = row as Record<string, unknown>;
  if (typeof r['name'] !== 'string') return null;
  const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  // A point needs both halves: one coordinate alone says nothing, so it counts as no location.
  const lat = num(r['lat']);
  const lng = num(r['lng']);
  const located = lat !== undefined && lng !== undefined;
  return {
    name: r['name'],
    description: typeof r['description'] === 'string' ? r['description'] : undefined,
    lat: located ? lat : undefined,
    lng: located ? lng : undefined,
    imageUrl: typeof r['imageUrl'] === 'string' ? r['imageUrl'] : null,
  };
}

/**
 * Candidates around a stop, or null when none could be had (no coordinates, offline, an error status, a
 * body that is not a list). null hides the panel; an empty list is a real answer and hides it too.
 */
export async function fetchSuggestionCandidates(dest: { lat: number | null; lng: number | null; city: string }): Promise<SuggestionCandidate[] | null> {
  if (dest.lat === null || dest.lng === null || !Number.isFinite(dest.lat) || !Number.isFinite(dest.lng)) return null;
  try {
    const [{ apiUrl }, { getToken }] = await Promise.all([import('@/api/client'), import('@/auth/keycloak')]);
    const token = await getToken();
    const res = await fetch(apiUrl(`/suggestions?lat=${dest.lat}&lng=${dest.lng}&city=${encodeURIComponent(dest.city)}`), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const data: unknown = await res.json();
    if (!Array.isArray(data)) return null;
    return data.map(toCandidate).filter((c): c is SuggestionCandidate => c !== null);
  } catch {
    return null;
  }
}
