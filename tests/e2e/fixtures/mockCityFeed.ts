import type { Route } from '@playwright/test';

/**
 * GET /api/city-feed?kind=news|events&city=&country=&lang= (backend/src/routes/city-feed.ts) for the fakes.
 *
 * Shapes follow the real route: `{ success: true, data: { kind, items: [{ title, url, source, publishedAt }] } }`,
 * 400 `{ success: false, error: 'invalid_kind' | 'invalid_city' | ... }` for a bad parameter, 502 `feed_unavailable`
 * when Google is unreachable, 429 from the rate limiter. The default behaviour is a small believable answer, so a spec
 * that does not care about the feed still gets a modelled endpoint (an unmodelled one answers 599 and fails the test).
 */
export type FeedBehaviour =
  | 'ok'
  | 'empty' // a search that finds nothing: 200, no items
  | 'down' // Google unreachable: 502 feed_unavailable
  | 'rate' // 429
  | 'unverified' // 403 email_not_verified
  | 'malformed' // 200 with a body of the wrong shape
  | 'hostile' // markup, javascript:, data:, http: and credentials in links and text, plus one valid item
  | 'hang'; // never answers

export interface CityFeedMock {
  mode: FeedBehaviour;
  /** Every request that reached the fake, parsed (path and query below /api). */
  requests: URL[];
  /** Behaviour per kind, when it must differ from `mode`. */
  perKind: Partial<Record<'news' | 'events', FeedBehaviour>>;
}

export function cityFeedMock(mode: FeedBehaviour = 'ok'): CityFeedMock {
  return { mode, requests: [], perKind: {} };
}

const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

const LANGS = ['en', 'es', 'fr', 'de', 'it', 'pt', 'ja'];

function item(i: number, kind: string, city: string) {
  return {
    title: `${kind === 'news' ? 'Headline' : 'Festival'} ${i} in ${city}`,
    url: `https://news.google.com/rss/articles/${kind}${i}?oc=5`,
    source: i % 2 ? 'Example Times' : 'Daily Fake',
    publishedAt: new Date(Date.UTC(2026, 9, 20 - i, 8, 30)).toISOString(),
  };
}

export const HOSTILE_ITEMS = [
  { title: '<img src=x onerror="window.__pwned=1"> markup title', url: 'https://news.google.com/rss/articles/hostile1', source: '<b>Bold</b> Source', publishedAt: '2026-10-20T08:30:00.000Z' },
  { title: 'javascript link', url: 'javascript:window.__pwned=1', source: 'Evil', publishedAt: null },
  { title: 'data link', url: 'data:text/html,<script>window.__pwned=1</script>', source: 'Evil', publishedAt: null },
  { title: 'plain http link', url: 'http://news.example/insecure', source: 'Evil', publishedAt: null },
  { title: 'credentials link', url: 'https://user:pass@news.example/x', source: 'Evil', publishedAt: null },
  { title: 'A very long headline without any spaces '.concat('Supercalifragilisticexpialidocious'.repeat(8)), url: 'https://news.google.com/rss/articles/hostile2', source: 'Long Source Name '.repeat(4), publishedAt: '2026-10-19T08:30:00.000Z' },
];

/** Answer one request; `route` is already known to be GET /api/city-feed. */
export async function answerCityFeed(route: Route, mock: CityFeedMock): Promise<void> {
  const url = new URL(route.request().url());
  mock.requests.push(url);
  const kind = url.searchParams.get('kind');
  const city = url.searchParams.get('city')?.trim() ?? '';
  const lang = url.searchParams.get('lang') ?? 'en';
  if (kind !== 'news' && kind !== 'events') return route.fulfill(json(400, { success: false, error: 'invalid_kind' }));
  if (!city || city.length > 80) return route.fulfill(json(400, { success: false, error: 'invalid_city' }));
  if (!LANGS.includes(lang)) return route.fulfill(json(400, { success: false, error: 'invalid_lang' }));

  const mode = mock.perKind[kind] ?? mock.mode;
  switch (mode) {
    case 'hang':
      return new Promise<void>(() => {});
    case 'down':
      return route.fulfill({ ...json(502, { success: false, error: 'feed_unavailable' }), headers: { 'cache-control': 'no-store' } });
    case 'rate':
      return route.fulfill({ ...json(429, { success: false, error: 'rate_limited' }), headers: { 'retry-after': '30' } });
    case 'unverified':
      return route.fulfill(json(403, { success: false, error: 'email_not_verified', code: 'email_not_verified' }));
    case 'malformed':
      return route.fulfill(json(200, { success: true, data: { kind, items: 'not a list' } }));
    case 'empty':
      return route.fulfill(json(200, { success: true, data: { kind, items: [] } }));
    case 'hostile':
      return route.fulfill(json(200, { success: true, data: { kind, items: HOSTILE_ITEMS } }));
    default:
      return route.fulfill(json(200, { success: true, data: { kind, items: [1, 2, 3, 4, 5].map((i) => item(i, kind, city)) } }));
  }
}
