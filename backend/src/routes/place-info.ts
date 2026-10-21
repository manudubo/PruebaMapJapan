import { Hono } from 'hono';
import { authMiddleware } from '../middleware/auth';
import { POLICIES, rateLimit } from '../middleware/rate-limit';
import { requireVerifiedEmail } from '../middleware/verified-email';
import { log } from '../observability/logger';
import type { ContextVariables, Env } from '../types';

/**
 * GET /api/place-info?name=…&lat=…&lng=…
 *
 * F6: Returns a brief summary for a named place using the Wikipedia REST API.
 * Tries the direct /page/summary/{name} endpoint first; falls back to a
 * full-text search via the MediaWiki action API when the direct lookup fails.
 *
 * Returns null (with status 200) on any upstream failure so the UI degrades
 * gracefully.
 */

export interface PlaceInfo {
  title: string;
  description: string;
  thumbnail: string | null;
  wikiUrl: string | null;
}

const WIKIPEDIA_SUMMARY_BASE = 'https://en.wikipedia.org/api/rest_v1/page/summary';
const WIKIPEDIA_SEARCH_BASE = 'https://en.wikipedia.org/w/api.php';
const UPSTREAM_TIMEOUT_MS = 5000;
const UPSTREAM_HEADERS = {
  Accept: 'application/json',
  // Wikimedia asks API clients to identify themselves.
  'User-Agent': 'TravelMap-PruebaMapJapan/1.0 (https://github.com/manudubo/PruebaMapJapan)',
};

interface WikiSummaryResponse {
  title?: string;
  extract?: string;
  thumbnail?: { source?: string };
  content_urls?: { desktop?: { page?: string } };
}

interface WikiSearchResponse {
  query?: {
    search?: Array<{ title?: string }>;
  };
}

function firstSentence(text: string): string {
  const idx = text.indexOf('. ');
  return idx !== -1 ? text.slice(0, idx + 1) : text;
}

async function fetchSummaryByTitle(name: string): Promise<PlaceInfo | null> {
  const url = `${WIKIPEDIA_SUMMARY_BASE}/${encodeURIComponent(name)}`;
  try {
    const res = await fetch(url, {
      headers: UPSTREAM_HEADERS,
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      redirect: 'follow',
    });
    if (!res.ok) return null;

    const json = (await res.json()) as WikiSummaryResponse;
    if (!json.extract) return null;

    return {
      title: json.title ?? name,
      description: firstSentence(json.extract),
      thumbnail: json.thumbnail?.source ?? null,
      wikiUrl: json.content_urls?.desktop?.page ?? null,
    };
  } catch (err) {
    log.warn('place-info.summary_error', { name, error: err });
    return null;
  }
}

async function fetchSummaryViaSearch(name: string): Promise<PlaceInfo | null> {
  const searchUrl = new URL(WIKIPEDIA_SEARCH_BASE);
  searchUrl.searchParams.set('action', 'query');
  searchUrl.searchParams.set('list', 'search');
  searchUrl.searchParams.set('srsearch', name);
  searchUrl.searchParams.set('format', 'json');
  searchUrl.searchParams.set('srlimit', '1');

  try {
    const res = await fetch(searchUrl.href, {
      headers: UPSTREAM_HEADERS,
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      redirect: 'follow',
    });
    if (!res.ok) return null;

    const json = (await res.json()) as WikiSearchResponse;
    const firstResult = json.query?.search?.[0]?.title;
    if (!firstResult) return null;

    // Fetch the summary for the first search result.
    return fetchSummaryByTitle(firstResult);
  } catch (err) {
    log.warn('place-info.search_error', { name, error: err });
    return null;
  }
}

const placeInfo = new Hono<{ Bindings: Env; Variables: ContextVariables }>();

placeInfo.use('*', rateLimit(POLICIES.placeLookupPerIp), authMiddleware, requireVerifiedEmail, rateLimit(POLICIES.placeLookupPerUser));

placeInfo.get('/', async (c) => {
  const name = c.req.query('name')?.trim();

  if (!name || name.length > 500) {
    return c.json({ error: 'invalid_name' }, 400);
  }

  // lat and lng are accepted but not used in this implementation
  // (reserved for future geo-disambiguation or caching).

  let result: PlaceInfo | null = null;
  try {
    result = await fetchSummaryByTitle(name);
    if (!result) {
      result = await fetchSummaryViaSearch(name);
    }
  } catch (err) {
    log.warn('place-info.fetch_error', { name, error: err });
  }

  return c.json(result);
});

export default placeInfo;
