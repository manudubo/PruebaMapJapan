import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';

// Real routes + real Postgres; only JWT verification is faked (ARCH-03). The feed itself has no auth at all.
vi.mock('../middleware/auth', () => import('../test-utils/fake-auth'));

import app from '../index';
import { closeDbPools } from '../db';
import { newCalendarToken } from '../db/queries/calendar';
import { __resetRateLimitsForTests, __setRateLimitingEnabledForTests } from '../middleware/rate-limit';
import { call } from '../test-utils/app';
import {
  closeTestPool,
  insertActivity,
  insertDay,
  insertDestination,
  insertHotel,
  insertTrip,
  insertUser,
  resetDb,
  testEnv,
  testPool,
} from '../test-utils/db';

// EXPORT-02: the private calendar subscription feed and the owner's switch for it.

beforeEach(resetDb);
afterEach(() => {
  __setRateLimitingEnabledForTests(false);
  vi.restoreAllMocks();
});
afterAll(async () => {
  await closeDbPools();
  await closeTestPool();
});

async function user(sub: string) {
  return insertUser({ keycloak_id: sub, email: `${sub}@example.com`, name: sub, email_verified_at: new Date() });
}

/** owner + a private trip with a stay, a hotel, a timed activity, a leg with a booking reference, a budget, a collaborator. */
async function world() {
  const owner = await user('owner');
  const guest = await user('guest');
  const trip = await insertTrip(owner.id, { name: 'Japan 2026', is_public: false });
  const tokyo = await insertDestination(trip.id, { city_name: 'Tokyo', start_date: '2026-02-22', end_date: '2026-02-25' });
  const kyoto = await insertDestination(trip.id, { city_name: 'Kyoto', start_date: '2026-02-25', end_date: '2026-02-28', order_index: 1 });
  await insertHotel(tokyo.id, { name: 'Hotel Gracery', check_in_date: '2026-02-22', check_out_date: '2026-02-25' });
  const day = await insertDay(tokyo.id, { date: '2026-02-23' });
  const act = await insertActivity(day.id, { name: 'Senso-ji', time: '09:30' });
  await testPool().query(
    `INSERT INTO transits (trip_id, from_destination_id, to_destination_id, mode, carrier, depart_at, arrive_at, reference_code, price_minor, price_currency)
     VALUES ($1, $2, $3, 'train', 'JR', '2026-02-25 10:03:00', '2026-02-25 12:15:00', 'PNR-SECRET', 7654321, 'EUR')`,
    [trip.id, tokyo.id, kyoto.id],
  );
  await testPool().query(`INSERT INTO trip_budgets (trip_id, base_currency) VALUES ($1, 'EUR')`, [trip.id]);
  await testPool().query(
    `INSERT INTO trip_expenses (trip_id, kind, category, description, amount_minor, currency) VALUES ($1, 'planned', 'food', 'Ramen-budget-line', 1500, 'EUR')`,
    [trip.id],
  );
  await testPool().query(
    `INSERT INTO trip_collaborators (trip_id, user_id, role, status, invited_by, accepted_at) VALUES ($1, $2, 'viewer', 'accepted', $3, now())`,
    [trip.id, guest.id, owner.id],
  );
  return { owner, guest, trip, tokyo, kyoto, day, act };
}

const link = (tripId: number, method = 'POST', suffix = '', sub = 'owner') => call(method, `/api/trips/${tripId}/calendar${suffix}`, { sub });
const pathOf = (res: { body: Record<string, unknown> }) => (res.body['data'] as { path: string }).path;
const tokenOf = (path: string) => path.replace('/api/calendar/', '').replace('.ics', '');

function fetchFeed(path: string, init: RequestInit = {}) {
  return app.request(path, init, testEnv());
}

async function enable(tripId: number): Promise<string> {
  const res = await link(tripId);
  expect(res.status).toBe(201);
  return pathOf(res);
}

describe('owner switch: /api/trips/:id/calendar', () => {
  it('starts off, turns on with a 256-bit URL-safe path, and turning on twice returns the same link', async () => {
    const { trip } = await world();
    const off = await link(trip.id, 'GET');
    expect(off.status).toBe(200);
    expect(off.body['data']).toEqual({ enabled: false });

    const first = await link(trip.id);
    expect(first.status).toBe(201);
    const path = pathOf(first);
    expect(path).toMatch(/^\/api\/calendar\/[A-Za-z0-9_-]{43}\.ics$/);
    expect(first.body['data']).toMatchObject({ enabled: true });

    const second = await link(trip.id);
    expect(second.status).toBe(200);
    expect(pathOf(second)).toBe(path);
    expect(pathOf(await link(trip.id, 'GET'))).toBe(path);
  });

  it('answers no-store: the response carries the secret', async () => {
    const { trip } = await world();
    const res = await app.request(`/api/trips/${trip.id}/calendar`, { method: 'POST', headers: { 'x-test-sub': 'owner' } }, testEnv());
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('reset replaces the token at once: the old link is 404, the new one works', async () => {
    const { trip } = await world();
    const oldPath = await enable(trip.id);
    expect((await fetchFeed(oldPath)).status).toBe(200);

    const reset = await link(trip.id, 'POST', '/reset');
    expect(reset.status).toBe(200);
    const newPath = pathOf(reset);
    expect(newPath).not.toBe(oldPath);
    expect((await fetchFeed(oldPath)).status).toBe(404);
    expect((await fetchFeed(newPath)).status).toBe(200);
  });

  it('reset on a trip whose feed is off turns it on', async () => {
    const { trip } = await world();
    const reset = await link(trip.id, 'POST', '/reset');
    expect(reset.status).toBe(200);
    expect((await fetchFeed(pathOf(reset))).status).toBe(200);
  });

  it('turning off deletes the row: the link is 404, and turning on again issues a different one', async () => {
    const { trip } = await world();
    const path = await enable(trip.id);
    const off = await link(trip.id, 'DELETE');
    expect(off.status).toBe(200);
    expect(off.body['data']).toEqual({ enabled: false });
    expect((await fetchFeed(path)).status).toBe(404);
    const { rows } = await testPool().query('SELECT count(*)::int AS n FROM trip_calendar_feeds');
    expect(rows[0].n).toBe(0);
    expect(pathOf(await link(trip.id))).not.toBe(path);
    // Turning off twice is fine.
    expect((await link(trip.id, 'DELETE')).status).toBe(200);
    expect((await link(trip.id, 'DELETE')).status).toBe(200);
  });

  it('a collaborator is refused (403) and a stranger gets the same 404 as a missing trip; nothing changes', async () => {
    const { trip } = await world();
    await user('stranger');
    const before = (await testPool().query('SELECT count(*)::int AS n FROM trip_calendar_feeds')).rows[0].n;
    for (const [method, suffix] of [['GET', ''], ['POST', ''], ['POST', '/reset'], ['DELETE', '']] as const) {
      const viewer = await link(trip.id, method, suffix, 'guest');
      expect(viewer.status, `${method} ${suffix}`).toBe(403);
      expect(viewer.body).toMatchObject({ code: 'insufficient_role' });
      const stranger = await link(trip.id, method, suffix, 'stranger');
      const missing = await link(999_999, method, suffix, 'stranger');
      expect(stranger.status).toBe(404);
      expect(stranger.body).toEqual(missing.body);
    }
    expect((await testPool().query('SELECT count(*)::int AS n FROM trip_calendar_feeds')).rows[0].n).toBe(before);
  });

  it('a collaborator cannot see the owner link through the trip payload either', async () => {
    const { trip } = await world();
    const path = await enable(trip.id);
    const asViewer = JSON.stringify((await call('GET', `/api/trips/${trip.id}`, { sub: 'guest' })).body);
    const asOwner = JSON.stringify((await call('GET', `/api/trips/${trip.id}`, { sub: 'owner' })).body);
    for (const text of [asViewer, asOwner]) {
      expect(text).not.toContain(tokenOf(path));
      expect(text).not.toContain('trip_calendar_feeds');
    }
  });

  it('the feed goes with the trip', async () => {
    const { trip } = await world();
    const path = await enable(trip.id);
    expect((await call('DELETE', `/api/trips/${trip.id}`, { sub: 'owner' })).status).toBe(200);
    expect((await fetchFeed(path)).status).toBe(404);
  });
});

describe('GET /api/calendar/<token>.ics', () => {
  it('serves the plan as text/calendar with validators, and needs no credentials at all', async () => {
    const { trip } = await world();
    const path = await enable(trip.id);
    // No Authorization header, no cookie. A bogus bearer must not matter either: this route never reads one.
    const res = await fetchFeed(path, { headers: { Authorization: 'Bearer not-a-jwt' } });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/calendar; charset=utf-8');
    expect(res.headers.get('etag')).toMatch(/^"[0-9a-f]{32}"$/);
    expect(res.headers.get('last-modified')).toMatch(/GMT$/);
    expect(res.headers.get('cache-control')).toBe('private, no-cache');
    expect(res.headers.get('x-robots-tag')).toContain('noindex');
    expect(res.headers.get('set-cookie')).toBeNull();
    const body = await res.text();
    expect(Number(res.headers.get('content-length'))).toBe(new TextEncoder().encode(body).length);
    for (const want of [
      'BEGIN:VCALENDAR', 'METHOD:PUBLISH', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H',
      'X-WR-CALNAME:Japan 2026', 'SUMMARY:Tokyo', 'SUMMARY:Check-in: Hotel Gracery', 'SUMMARY:Senso-ji',
      'DTSTART:20260223T093000', 'SUMMARY:Train: Tokyo to Kyoto', 'DTSTART:20260225T100300', 'DTEND:20260225T121500',
    ]) {
      expect(body).toContain(want);
    }
    expect(body.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });

  it('works for a private trip, and carries no booking reference, budget, collaborator, owner or slug', async () => {
    const { trip } = await world();
    const body = await (await fetchFeed(await enable(trip.id))).text();
    const { rows } = await testPool().query('SELECT public_slug FROM trips WHERE id = $1', [trip.id]);
    expect(body).not.toContain('PNR-SECRET');
    expect(body).not.toContain('7654321');
    expect(body).not.toContain('Ramen-budget-line');
    expect(body).not.toMatch(/guest|owner|@example\.com|EUR|budget|reference/i);
    expect(body).not.toContain(rows[0].public_slug);
  });

  it('is stable: same plan, same bytes; a change moves ETag, Last-Modified and DTSTAMP together', async () => {
    const { trip, day } = await world();
    const path = await enable(trip.id);
    const a = await fetchFeed(path);
    const aBody = await a.text();
    const b = await fetchFeed(path);
    expect(b.headers.get('etag')).toBe(a.headers.get('etag'));
    expect(await b.text()).toBe(aBody);
    expect(aBody).toContain(`DTSTAMP:${new Date(a.headers.get('last-modified')!).toISOString().replace(/[-:]|\.\d{3}/g, '')}`);

    // A child row changed (trips.updated_at does not move) and the clock moved on: the feed notices.
    await testPool().query(`UPDATE trip_calendar_feeds SET modified_at = '2020-01-01T00:00:00Z'`);
    const before = await fetchFeed(path);
    expect(before.headers.get('last-modified')).toBe('Wed, 01 Jan 2020 00:00:00 GMT');
    await insertActivity(day.id, { name: 'Tea ceremony', time: '15:00' });
    const c = await fetchFeed(path);
    const cBody = await c.text();
    expect(c.headers.get('etag')).not.toBe(a.headers.get('etag'));
    expect(cBody).toContain('SUMMARY:Tea ceremony');
    expect(new Date(c.headers.get('last-modified')!).getTime()).toBeGreaterThan(new Date(before.headers.get('last-modified')!).getTime());
    expect(cBody).toContain(`DTSTAMP:${new Date(c.headers.get('last-modified')!).toISOString().replace(/[-:]|\.\d{3}/g, '')}`);
    // UIDs of the events that did not change are the same (calendars update in place, they do not duplicate).
    const uids = (s: string) => s.match(/^UID:.*$/gm) ?? [];
    expect(uids(cBody)).toEqual(expect.arrayContaining(uids(aBody)));
  });

  it('answers conditional requests with 304 and no body (If-None-Match, a list, weak, *, If-Modified-Since)', async () => {
    const { trip } = await world();
    const path = await enable(trip.id);
    const first = await fetchFeed(path);
    const etag = first.headers.get('etag')!;
    const lastModified = first.headers.get('last-modified')!;
    await first.text();

    for (const inm of [etag, `"nope", ${etag}`, `W/${etag}`, '*']) {
      const res = await fetchFeed(path, { headers: { 'If-None-Match': inm } });
      expect(res.status, inm).toBe(304);
      expect(await res.text()).toBe('');
      expect(res.headers.get('etag')).toBe(etag);
      expect(res.headers.get('cache-control')).toBe('private, no-cache');
    }
    expect((await fetchFeed(path, { headers: { 'If-Modified-Since': lastModified } })).status).toBe(304);
    expect((await fetchFeed(path, { headers: { 'If-None-Match': '"other"' } })).status).toBe(200);
    // If-None-Match wins over If-Modified-Since (RFC 9110 13.1.3).
    expect((await fetchFeed(path, { headers: { 'If-None-Match': '"other"', 'If-Modified-Since': lastModified } })).status).toBe(200);
    expect((await fetchFeed(path, { headers: { 'If-Modified-Since': 'garbage' } })).status).toBe(200);
  });

  it('supports HEAD: same status and validators as GET, no body', async () => {
    const { trip } = await world();
    const path = await enable(trip.id);
    const get = await fetchFeed(path);
    const head = await fetchFeed(path, { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
    for (const h of ['etag', 'last-modified', 'content-type', 'content-length', 'cache-control']) {
      expect(head.headers.get(h), h).toBe(get.headers.get(h));
    }
    expect((await fetchFeed(`/api/calendar/${newCalendarToken()}.ics`, { method: 'HEAD' })).status).toBe(404);
  });

  it('answers one identical 404 for an unknown, malformed, reset and turned-off link', async () => {
    const { trip } = await world();
    const reset = await enable(trip.id);
    await link(trip.id, 'POST', '/reset');
    const off = pathOf(await link(trip.id, 'POST', '/reset'));
    await link(trip.id, 'DELETE');
    const candidates = [
      reset,
      off,
      `/api/calendar/${newCalendarToken()}.ics`,
      '/api/calendar/short.ics',
      `/api/calendar/${newCalendarToken()}`,
      `/api/calendar/${newCalendarToken()}.ics.ics`,
      '/api/calendar/%00.ics',
    ];
    const seen = [];
    for (const p of candidates) {
      const res = await fetchFeed(p);
      const headers = Object.fromEntries([...res.headers].filter(([k]) => k !== 'x-request-id'));
      seen.push({ status: res.status, headers, body: await res.text() });
    }
    expect(seen[0]!.status).toBe(404);
    for (const s of seen) expect(s).toEqual(seen[0]);
    expect(seen[0]!.headers['cache-control']).toBe('no-store');
  });

  it('only GET and HEAD exist', async () => {
    const { trip } = await world();
    const path = await enable(trip.id);
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect((await fetchFeed(path, { method })).status, method).toBe(404);
    }
    const { rows } = await testPool().query('SELECT count(*)::int AS n FROM trip_calendar_feeds');
    expect(rows[0].n).toBe(1);
  });

  it('never writes the token to a log line', async () => {
    const { trip } = await world();
    const path = await enable(trip.id);
    const token = tokenOf(path);
    const seen: string[] = [];
    for (const m of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, m).mockImplementation((...args: unknown[]) => void seen.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')));
    }
    // Log everything, hit it three ways (200, 304, 404) and trip the limiter.
    const { setMinLogLevel } = await import('../observability/logger');
    setMinLogLevel('debug');
    try {
      __setRateLimitingEnabledForTests(true);
      __resetRateLimitsForTests();
      const first = await fetchFeed(path);
      await fetchFeed(path, { headers: { 'If-None-Match': first.headers.get('etag')! } });
      await fetchFeed(`/api/calendar/${newCalendarToken()}.ics`);
      for (let i = 0; i < 125; i++) await fetchFeed(path);
    } finally {
      setMinLogLevel('warn');
    }
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.filter((l) => l.includes('ratelimit.exceeded')).length).toBeGreaterThan(0);
    expect(seen.filter((l) => l.includes(token))).toEqual([]);
    expect(seen.filter((l) => l.includes('/api/calendar/'))).toEqual(
      seen.filter((l) => l.includes('/api/calendar/:file')),
    );
  });

  it('is rate limited per link (the 121st request in an hour is a 429) without touching another link', async () => {
    const { trip } = await world();
    const other = await insertTrip((await user('second')).id);
    const path = await enable(trip.id);
    const otherPath = pathOf(await call('POST', `/api/trips/${other.id}/calendar`, { sub: 'second' }));
    __setRateLimitingEnabledForTests(true);
    __resetRateLimitsForTests();
    const statuses: number[] = [];
    for (let i = 0; i < 122; i++) statuses.push((await fetchFeed(path)).status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(120);
    expect(statuses.slice(120)).toEqual([429, 429]);
    expect((await fetchFeed(otherPath)).status).toBe(200);
  });
});

describe('newCalendarToken', () => {
  it('is 43 URL-safe characters (256 bits) and never repeats', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const t = newCalendarToken();
      expect(t).toMatch(/^[A-Za-z0-9_-]{43}$/);
      seen.add(t);
    }
    expect(seen.size).toBe(200);
  });
});
