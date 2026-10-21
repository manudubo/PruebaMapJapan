import { Hono } from 'hono';
import { authMiddleware } from '../middleware/auth';
import { POLICIES, rateLimit } from '../middleware/rate-limit';
import { requireVerifiedEmail } from '../middleware/verified-email';
import { log } from '../observability/logger';
import type { ContextVariables, Env } from '../types';

/**
 * GET /api/suggestions?lat=…&lng=…&city=…
 *
 * F5: Returns up to 10 tourist attractions near the given coordinates using
 * Wikidata SPARQL. Results with images are sorted first. The response is
 * cached 24 h in the module-level Map (process-scoped on Workers; survives
 * for the lifetime of the isolate).
 *
 * Errors from Wikidata are silenced and return an empty array so the UI
 * degrades gracefully.
 */

export interface Suggestion {
  name: string;
  description: string;
  lat: number;
  lng: number;
  imageUrl: string | null;
  wikiUrl: string | null;
}

const SPARQL_ENDPOINT = 'https://query.wikidata.org/sparql';
const UPSTREAM_TIMEOUT_MS = 5000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_RESULTS = 10;

// TODO: replace with a KV namespace when one is configured on the Workers
//       environment (set SUGGESTIONS_KV binding).
const cache = new Map<string, { at: number; results: Suggestion[] }>();

function buildSparql(lat: number, lng: number): string {
  const latMin = lat - 0.5;
  const latMax = lat + 0.5;
  const lngMin = lng - 0.5;
  const lngMax = lng + 0.5;
  return `
SELECT DISTINCT ?place ?placeLabel ?description ?lat ?lng ?image ?article WHERE {
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
  VALUES ?type { wd:Q570116 wd:Q4989906 wd:Q33506 }
  ?place wdt:P31/wdt:P279* ?type .
  ?place wdt:P625 ?coord .
  BIND(geof:latitude(?coord) AS ?lat)
  BIND(geof:longitude(?coord) AS ?lng)
  FILTER(?lat > ${latMin} && ?lat < ${latMax} && ?lng > ${lngMin} && ?lng < ${lngMax})
  OPTIONAL { ?place schema:description ?description . FILTER(LANG(?description) = "en") }
  OPTIONAL { ?place wdt:P18 ?image }
  OPTIONAL { ?article schema:about ?place ; schema:inLanguage "en" ; schema:isPartOf <https://en.wikipedia.org/> }
}
LIMIT 20
`.trim();
}

interface SparqlBinding {
  value: string;
  type: string;
}
interface SparqlRow {
  placeLabel?: SparqlBinding;
  description?: SparqlBinding;
  lat?: SparqlBinding;
  lng?: SparqlBinding;
  image?: SparqlBinding;
  article?: SparqlBinding;
}
interface SparqlResponse {
  results?: {
    bindings?: SparqlRow[];
  };
}

function parseSparql(json: SparqlResponse): Suggestion[] {
  const bindings = json.results?.bindings ?? [];
  const seen = new Set<string>();
  const suggestions: Suggestion[] = [];

  for (const row of bindings) {
    const name = row.placeLabel?.value ?? '';
    if (!name || seen.has(name)) continue;
    seen.add(name);

    const latRaw = parseFloat(row.lat?.value ?? '');
    const lngRaw = parseFloat(row.lng?.value ?? '');
    if (!Number.isFinite(latRaw) || !Number.isFinite(lngRaw)) continue;

    suggestions.push({
      name,
      description: row.description?.value ?? '',
      lat: latRaw,
      lng: lngRaw,
      imageUrl: row.image?.value ?? null,
      wikiUrl: row.article?.value ?? null,
    });
  }

  // Sort: entries with images first.
  suggestions.sort((a, b) => (a.imageUrl ? 0 : 1) - (b.imageUrl ? 0 : 1));
  return suggestions.slice(0, MAX_RESULTS);
}

async function fetchSuggestions(lat: number, lng: number): Promise<Suggestion[]> {
  const sparql = buildSparql(lat, lng);
  const url = new URL(SPARQL_ENDPOINT);
  url.searchParams.set('query', sparql);
  url.searchParams.set('format', 'json');

  const res = await fetch(url.href, {
    headers: {
      Accept: 'application/sparql-results+json',
      'User-Agent': 'TravelMap-PruebaMapJapan/1.0 (https://github.com/mdubovis/PruebaMapJapan)',
    },
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });

  if (!res.ok) {
    log.warn('suggestions.upstream_status', { status: res.status });
    return [];
  }

  const json = (await res.json()) as SparqlResponse;
  return parseSparql(json);
}

const suggestions = new Hono<{ Bindings: Env; Variables: ContextVariables }>();

suggestions.use('*', rateLimit(POLICIES.placeLookupPerIp), authMiddleware, requireVerifiedEmail, rateLimit(POLICIES.placeLookupPerUser));

suggestions.get('/', async (c) => {
  const latParam = c.req.query('lat');
  const lngParam = c.req.query('lng');
  const city = c.req.query('city') ?? '';

  const lat = parseFloat(latParam ?? '');
  const lng = parseFloat(lngParam ?? '');

  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return c.json({ error: 'invalid_coordinates' }, 400);
  }

  // Cache key includes rounded coordinates (0.1° resolution) and city name.
  const cacheKey = `${city}|${lat.toFixed(1)}|${lng.toFixed(1)}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    c.header('Cache-Control', 'private, max-age=3600');
    return c.json(hit.results);
  }

  let results: Suggestion[];
  try {
    results = await fetchSuggestions(lat, lng);
  } catch (err) {
    log.warn('suggestions.fetch_error', { error: err });
    results = [];
  }

  cache.set(cacheKey, { at: Date.now(), results });
  c.header('Cache-Control', 'private, max-age=3600');
  return c.json(results);
});

export default suggestions;
