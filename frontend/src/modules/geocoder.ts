import { fetchBounded, FetchStatusError } from './boundedFetch';

/** One time budget for a geocoder request (headers + body). */
export const GEOCODER_TIMEOUT_MS = 10000;

function keepStatusMessage(label: string) {
  return (err: unknown): never => {
    throw err instanceof FetchStatusError ? new Error(`${label} ${err.status}`) : err;
  };
}

export interface NominatimResult {
  lat: string;
  lon: string;
  display_name: string;
}

/**
 * SEC-18: with a backend (VITE_API_URL set, absolute or a same-origin path)
 * the editor geocodes through GET /api/geocode, which sends the OSM-required
 * identifying User-Agent, holds the upstream to 1 request/second and caches.
 * Only a demo-only build (no backend) calls Nominatim from the browser, and
 * only that build's CSP allows nominatim.openstreetmap.org (cspPlugin.ts).
 */
export function geocoderMode(raw: unknown = import.meta.env['VITE_API_URL']): 'proxy' | 'direct' {
  return typeof raw === 'string' && raw.trim() !== '' ? 'proxy' : 'direct';
}

// ---------------------------------------------------------------------------
// Country code lookup (F3)
// ---------------------------------------------------------------------------

const COUNTRY_CODES: Record<string, string> = {
  'Argentina': 'ar', 'Chile': 'cl', 'Brazil': 'br', 'Uruguay': 'uy', 'Peru': 'pe',
  'Colombia': 'co', 'Mexico': 'mx', 'Spain': 'es', 'France': 'fr', 'Italy': 'it',
  'Germany': 'de', 'Portugal': 'pt', 'Japan': 'jp', 'China': 'cn', 'Thailand': 'th',
  'Vietnam': 'vn', 'Indonesia': 'id', 'India': 'in', 'Australia': 'au', 'USA': 'us',
  'United States': 'us', 'UK': 'gb', 'United Kingdom': 'gb', 'Canada': 'ca',
  'Morocco': 'ma', 'Egypt': 'eg', 'South Africa': 'za', 'Kenya': 'ke',
  'Greece': 'gr', 'Turkey': 'tr', 'Netherlands': 'nl', 'Belgium': 'be',
  'Switzerland': 'ch', 'Austria': 'at', 'Poland': 'pl', 'Czech Republic': 'cz',
  'Croatia': 'hr', 'Hungary': 'hu', 'Romania': 'ro', 'Sweden': 'se', 'Norway': 'no',
  'Denmark': 'dk', 'Finland': 'fi', 'Ireland': 'ie', 'New Zealand': 'nz',
  'South Korea': 'kr', 'Taiwan': 'tw', 'Singapore': 'sg', 'Malaysia': 'my',
};

export function countriesToCodes(countryNames: string[]): string {
  return countryNames.map((n) => COUNTRY_CODES[n]).filter(Boolean).join(',');
}

// ---------------------------------------------------------------------------
// Nominatim search
// ---------------------------------------------------------------------------

/**
 * Search places by name.
 * IMPORTANT: Only call on explicit button click — never on keypress (OSM rate limit: 1 req/s).
 * No custom User-Agent from the browser: it is a forbidden header in fetch and
 * is silently replaced by the browser's own; the proxy sets the real one.
 *
 * @param options.countrycodes  Comma-separated ISO 3166-1 alpha-2 codes to bias results.
 * @param options.viewbox       Bounding box "minLng,minLat,maxLng,maxLat" to bias results.
 */
export async function searchNominatim(
  query: string,
  options?: { countrycodes?: string; viewbox?: string },
): Promise<NominatimResult[]> {
  const countrycodes = options?.countrycodes ?? '';
  const viewbox = options?.viewbox ?? '';

  if (geocoderMode() === 'proxy') {
    // Loaded lazily so the demo-only path does not pull in the API client.
    const [{ apiUrl }, { getToken }] = await Promise.all([import('@/api/client'), import('@/auth/keycloak')]);
    const token = await getToken();
    let qs = `/geocode?q=${encodeURIComponent(query)}`;
    if (countrycodes) qs += `&countrycodes=${encodeURIComponent(countrycodes)}`;
    if (viewbox) qs += `&viewbox=${encodeURIComponent(viewbox)}`;
    const body = await fetchBounded(
      apiUrl(qs),
      r => r.json() as Promise<{ success?: boolean; data?: NominatimResult[] }>,
      GEOCODER_TIMEOUT_MS,
      { headers: { Authorization: `Bearer ${token}`, 'Accept-Language': 'es,en' } },
    ).catch(keepStatusMessage('Geocoder error'));
    if (!body.success || !Array.isArray(body.data)) throw new Error('Geocoder error');
    return body.data;
  }

  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('q', query);
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', '5');
  if (countrycodes) url.searchParams.set('countrycodes', countrycodes);
  if (viewbox) { url.searchParams.set('viewbox', viewbox); url.searchParams.set('bounded', '0'); }

  return fetchBounded(
    url.toString(),
    r => r.json() as Promise<NominatimResult[]>,
    GEOCODER_TIMEOUT_MS,
    { headers: { 'Accept-Language': 'es,en' } },
  ).catch(keepStatusMessage('Nominatim error'));
}

/**
 * Detect if input string is a Google Maps URL.
 */
export function isGoogleMapsUrl(input: string): boolean {
  return (
    input.includes('google.com/maps') ||
    input.includes('maps.google.com') ||
    input.includes('goo.gl/maps')
  );
}

/**
 * Extract lat/lng from a Google Maps URL.
 * Handles three patterns:
 *  1. /@lat,lng,zoom  (place URL)
 *  2. ?q=lat,lng       (query URL)
 *  3. !3d<lat>!4d<lng> (embedded data URL)
 * Returns null if no coordinate pattern is found.
 */
export function extractCoordsFromGoogleMapsUrl(
  url: string,
): { lat: string; lng: string } | null {
  const atMatch = url.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (atMatch) return { lat: atMatch[1], lng: atMatch[2] };

  const qMatch = url.match(/[?&]q=(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (qMatch) return { lat: qMatch[1], lng: qMatch[2] };

  const dataMatch = url.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
  if (dataMatch) return { lat: dataMatch[1], lng: dataMatch[2] };

  return null;
}
