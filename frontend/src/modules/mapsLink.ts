/**
 * "View on Google Maps" links without the Places API.
 *
 * What this is: the official Maps URLs (https://developers.google.com/maps/documentation/urls/get-started)
 * with a TEXT query, `…/maps/search/?api=1&query=Kinkaku-ji%2C%20Kyoto`. Google resolves the text to the
 * place itself, so the button opens the place and not a bare coordinate. It needs no API key, no billing
 * account and no quota.
 *
 * What it is not: a place page. The exact page of a place (`query_place_id=…`), ratings, photos and the
 * "Powered by Google" autocomplete need Google's place_id, which only the Places API returns, and that API
 * requires a billing account. Until the owner decides to pay for it this is the free alternative, and a
 * link the user pastes into the editor (`maps_url`) always wins over the one built here.
 *
 * The coordinate form (`query=lat,lng`) is kept only for a place with no usable name.
 */

/** Longest text query we put in a link, in characters (code points). A place name and city never need more. */
export const MAPS_QUERY_MAX_CHARS = 200;
/** The city part is cut first so a huge city can never push the place name out of the query. */
const CITY_MAX_CHARS = 60;

const SEARCH_BASE = 'https://www.google.com/maps/search/?api=1&query=';

/**
 * The editor names a dropped pin this until the owner renames it; it says nothing a search could find. One name per
 * language (the catalog's `editor.place.pinned`, lower case); tests/trip-edit-es.test.ts fails if one drifts.
 */
const PLACEHOLDER_NAMES = new Set(['pinned place', 'lugar marcado']);

export interface MapsPlace {
  name: string;
  city?: string | null;
  country?: string | null;
  lat?: number | string | null;
  lng?: number | string | null;
}

/** Invisible formatting characters (bidi overrides, zero-width) removed, control characters (NUL, tabs) turned into spaces, whitespace collapsed. */
function clean(s: string | null | undefined): string {
  return (typeof s === 'string' ? s : '')
    .normalize('NFC')
    .replace(/\p{Cf}/gu, '')
    .replace(/\p{Cc}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** At most `max` code points, never splitting a surrogate pair. */
function truncate(s: string, max: number): string {
  const chars = Array.from(s);
  return chars.length <= max ? s : chars.slice(0, max).join('').trim();
}

/** True when `name` is something a map search can find (not blank, not the editor's placeholder). */
export function isUsablePlaceName(name: string | null | undefined): boolean {
  const n = clean(name);
  return n !== '' && !PLACEHOLDER_NAMES.has(n.toLowerCase());
}

function coordinate(v: number | string | null | undefined, limit: number): number | null {
  if (v === null || v === undefined || (typeof v === 'string' && v.trim() === '')) return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && Math.abs(n) <= limit ? Math.round(n * 1e6) / 1e6 : null;
}

/** encodeURIComponent leaves ! ' ( ) * unescaped; an apostrophe has no business in a URL we put in an attribute. */
function encode(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** Final guard: whatever was built must still be an https://www.google.com/maps/search/ URL. */
function checked(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname === 'www.google.com' && u.pathname === '/maps/search/' && !u.username && !u.password
      ? url
      : null;
  } catch {
    return null;
  }
}

/**
 * Link that opens the place in Google Maps: a text search for "name, city" (or "name, country" when only
 * that is known). With no usable name it falls back to the coordinates, and to null when there are none.
 */
export function googleMapsPlaceUrl(place: MapsPlace): string | null {
  const rawName = clean(place.name);
  if (isUsablePlaceName(rawName)) {
    const where = truncate(clean(place.city) || clean(place.country), CITY_MAX_CHARS);
    const showWhere = where !== '' && !rawName.toLowerCase().includes(where.toLowerCase());
    const name = truncate(rawName, MAPS_QUERY_MAX_CHARS - (showWhere ? Array.from(where).length + 2 : 0));
    return checked(SEARCH_BASE + encode(showWhere ? `${name}, ${where}` : name));
  }
  const lat = coordinate(place.lat, 90);
  const lng = coordinate(place.lng, 180);
  return lat !== null && lng !== null ? checked(`${SEARCH_BASE}${lat}%2C${lng}`) : null;
}

const APPLE_BASE = 'https://maps.apple.com/';

/**
 * Link that opens the place in Apple Maps (iOS and macOS Safari open the Maps app for it): the same text query as
 * `googleMapsPlaceUrl`, plus the coordinates (`ll`) when both are known so the pin lands on the right spot even for
 * a common name. Null when there is neither a usable name nor coordinates. Free, no key.
 */
export function appleMapsPlaceUrl(place: MapsPlace): string | null {
  const rawName = clean(place.name);
  const lat = coordinate(place.lat, 90);
  const lng = coordinate(place.lng, 180);
  const params: string[] = [];
  if (isUsablePlaceName(rawName)) {
    const where = truncate(clean(place.city) || clean(place.country), CITY_MAX_CHARS);
    const showWhere = where !== '' && !rawName.toLowerCase().includes(where.toLowerCase());
    const name = truncate(rawName, MAPS_QUERY_MAX_CHARS - (showWhere ? Array.from(where).length + 2 : 0));
    params.push(`q=${encode(showWhere ? `${name}, ${where}` : name)}`);
  }
  if (lat !== null && lng !== null) params.push(`ll=${lat}%2C${lng}`);
  if (params.length === 0) return null;
  const url = `${APPLE_BASE}?${params.join('&')}`;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname === 'maps.apple.com' && !u.username && !u.password ? url : null;
  } catch {
    return null;
  }
}

/**
 * Should the "Open in Apple Maps" link be offered next to the Google one? On iPhone and iPad (every browser there
 * runs on WebKit and hands maps.apple.com to the Maps app; iPadOS 13+ reports itself as a Mac with touch) and in
 * Safari on macOS. Chrome, Firefox, Edge and Android never get it: there it would open a web page. Detection is by
 * user agent and platform because no feature test says "Maps is installed"; the Google link is always there too.
 */
export function prefersAppleMaps(
  nav: { userAgent?: string; platform?: string; maxTouchPoints?: number } | undefined = typeof navigator === 'undefined' ? undefined : navigator,
): boolean {
  if (!nav) return false;
  const ua = nav.userAgent ?? '';
  if (/\b(iPhone|iPad|iPod)\b/.test(ua)) return true;
  if ((nav.platform ?? '') === 'MacIntel' && (nav.maxTouchPoints ?? 0) > 1) return true;
  return /\bMacintosh\b/.test(ua) && /\bSafari\//.test(ua) && !/(Chrome|Chromium|CriOS|FxiOS|Edg|OPR|Android)/.test(ua);
}
