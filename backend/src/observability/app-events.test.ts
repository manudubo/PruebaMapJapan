import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';
import { Hono } from 'hono';

// APPEV-01: real routes + real Postgres; only JWT verification and the outbound mail call are faked.
vi.mock('../middleware/auth', () => import('../test-utils/fake-auth'));

import { closeDbPools } from '../db';
import { call } from '../test-utils/app';
import { closeTestPool, resetDb, testEnv, testPool } from '../test-utils/db';
import { POLICIES, __resetRateLimitsForTests, __setRateLimitingEnabledForTests, rateLimit } from '../middleware/rate-limit';
import { __flushAppEventsForTests, __resetAppEventsForTests, actorHash, recordEvent } from './app-events';
import { APP_EVENT_TYPES } from '../db/schema';

const SECRET = 's'.repeat(40);
const env = () => testEnv({ EVENTS_HMAC_SECRET: SECRET });

async function events() {
  await __flushAppEventsForTests();
  const { rows } = await testPool().query('SELECT * FROM app_events ORDER BY id');
  return rows as { id: number; created_at: Date; event_type: string; actor: string | null }[];
}
const types = async () => (await events()).map((e) => e.event_type);

const send = (method: string, path: string, opts: { sub?: string; body?: unknown; headers?: Record<string, string> } = {}) =>
  call(method, path, { env: env(), sub: 'kc-a', ...opts });

let mails: string[];
beforeEach(async () => {
  await resetDb();
  __resetAppEventsForTests();
  mails = [];
  vi.spyOn(global, 'fetch').mockImplementation(async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as { Text: string };
    mails.push(body.Text);
    return new Response('{}', { status: 200 });
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  __setRateLimitingEnabledForTests(false);
});
afterAll(async () => {
  await closeDbPools();
  await closeTestPool();
});

describe('actorHash', () => {
  it('is a stable 64-char hex HMAC that does not contain the subject', async () => {
    const a = await actorHash(SECRET, 'kc-subject-1');
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).toBe(await actorHash(SECRET, 'kc-subject-1'));
    expect(a).not.toContain('kc-subject-1');
    expect(a).not.toBe(await actorHash(SECRET, 'kc-subject-2'));
    expect(a).not.toBe(await actorHash('t'.repeat(40), 'kc-subject-1'));
  });

  it('is null without a usable secret or subject', async () => {
    expect(await actorHash(undefined, 'kc-1')).toBeNull();
    expect(await actorHash('', 'kc-1')).toBeNull();
    expect(await actorHash('too-short', 'kc-1')).toBeNull();
    expect(await actorHash(SECRET, null)).toBeNull();
    expect(await actorHash(SECRET, '')).toBeNull();
  });
});

describe('events emitted by the routes', () => {
  it('trip_created, trip_shared (only on the private -> public change) and trip_deleted', async () => {
    const created = await send('POST', '/api/trips', { body: { name: 'Secret holiday for Alice' } });
    expect(created.status).toBe(201);
    const id = (created.body['data'] as { id: number }).id;

    await send('PATCH', `/api/trips/${id}`, { body: { name: 'Renamed' } });
    expect(await types()).toEqual(['trip_created']);

    await send('PATCH', `/api/trips/${id}`, { body: { is_public: true } });
    await send('PATCH', `/api/trips/${id}`, { body: { is_public: true } }); // already shared: no second event
    await send('PATCH', `/api/trips/${id}`, { body: { is_public: false } });
    expect(await types()).toEqual(['trip_created', 'trip_shared']);

    await send('DELETE', `/api/trips/${id}`);
    expect(await types()).toEqual(['trip_created', 'trip_shared', 'trip_deleted']);
  });

  it('a trip created already public counts as created and shared', async () => {
    await send('POST', '/api/trips', { body: { name: 'T', is_public: true } });
    // Two independent background writes: their order in the table is not part of the contract.
    expect((await types()).sort()).toEqual(['trip_created', 'trip_shared']);
  });

  it('no event for a request that fails (404 on a foreign trip, 422 on bad input)', async () => {
    await send('DELETE', '/api/trips/9999');
    await send('POST', '/api/trips', { body: { name: '' } });
    await send('PATCH', '/api/trips/9999', { body: { is_public: true } });
    expect(await events()).toEqual([]);
  });

  it('signup_verified once, otp_failed on a wrong code', async () => {
    const unverified = { 'x-test-email-verified': 'false' };
    await send('POST', '/api/auth/email-verify/request', { headers: unverified });
    const code = /\b(\d{6})\b/.exec(mails.at(-1)!)![1]!;
    const wrong = code === '000000' ? '111111' : '000000';

    const bad = await send('POST', '/api/auth/email-verify/confirm', { body: { code: wrong }, headers: unverified });
    expect(bad.status).toBe(400);
    expect(await types()).toEqual(['otp_failed']);

    const good = await send('POST', '/api/auth/email-verify/confirm', { body: { code }, headers: unverified });
    expect(good.status).toBe(200);
    expect(await types()).toEqual(['otp_failed', 'signup_verified']);
  });

  it('ratelimit: one event per window per key, with no actor', async () => {
    __setRateLimitingEnabledForTests(true);
    __resetRateLimitsForTests();
    const app = new Hono();
    app.use('*', rateLimit({ ...POLICIES.healthPerIp, limit: 1 }));
    app.get('/x', (c) => c.text('ok'));
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await app.request('/x', {}, env())).status);
    expect(statuses).toEqual([200, 429, 429, 429]);
    const rows = await events();
    expect(rows.map((r) => r.event_type)).toEqual(['ratelimit']);
    expect(rows[0]!.actor).toBeNull();
  });
});

describe('privacy: what reaches the table', () => {
  it('only the four columns, a closed type and a hex HMAC; no sub, e-mail, trip name or address', async () => {
    const created = await send('POST', '/api/trips', {
      body: { name: 'Honeymoon with Bob' },
      headers: { 'x-forwarded-for': '203.0.113.77', 'x-test-email': 'alice.private@example.com' },
    });
    const id = (created.body['data'] as { id: number }).id;
    await send('PATCH', `/api/trips/${id}`, { body: { is_public: true } });
    await send('DELETE', `/api/trips/${id}`);

    const rows = await events();
    expect(rows).toHaveLength(3);
    const { rows: cols } = await testPool().query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'app_events' ORDER BY ordinal_position`,
    );
    expect(cols.map((c) => c.column_name)).toEqual(['id', 'created_at', 'event_type', 'actor']);

    const expected = await actorHash(SECRET, 'kc-a');
    for (const r of rows) {
      expect((APP_EVENT_TYPES as readonly string[]).includes(r.event_type)).toBe(true);
      expect(r.actor).toBe(expected);
    }
    const dump = JSON.stringify(rows);
    for (const secret of ['kc-a', 'alice.private', 'example.com', 'Honeymoon', 'Bob', '203.0.113.77', SECRET]) {
      expect(dump, secret).not.toContain(secret);
    }
  });

  it('without a secret the actor is NULL', async () => {
    await call('POST', '/api/trips', { env: testEnv(), sub: 'kc-a', body: { name: 'T' } });
    const rows = await events();
    expect(rows.map((r) => r.actor)).toEqual([null]);
  });

  it('the database itself refuses an unknown type or a non-HMAC actor', async () => {
    const pool = testPool();
    await expect(pool.query(`INSERT INTO app_events (event_type) VALUES ('page_view')`)).rejects.toThrow(/event_type_check/);
    await expect(pool.query(`INSERT INTO app_events (event_type, actor) VALUES ('trip_created', 'alice@example.com')`)).rejects.toThrow(/actor_check/);
    await expect(pool.query(`INSERT INTO app_events (event_type, actor) VALUES ('trip_created', $1)`, ['A'.repeat(64)])).rejects.toThrow(/actor_check/);
    await pool.query(`INSERT INTO app_events (event_type, actor) VALUES ('trip_created', $1)`, ['a'.repeat(64)]);
  });
});

describe('recordEvent never breaks or blocks the request', () => {
  it('a broken database is logged and dropped; the request still succeeds', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const app = new Hono();
    app.post('/go', (c) => {
      recordEvent(c, 'trip_created', { sub: 'kc-1' });
      return c.json({ ok: true }, 201);
    });
    // A closed port: the insert rejects (asynchronously), the response does not wait for it.
    const bad = testEnv({ DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:1/none', EVENTS_HMAC_SECRET: SECRET });
    const res = await app.request('/go', { method: 'POST' }, bad);
    expect(res.status).toBe(201);
    await __flushAppEventsForTests();
    const logged = errors.mock.calls.map((c) => String(c[0])).join('\n');
    expect(logged).toContain('appevents.write_failed');
    expect(logged).not.toContain('kc-1');
    expect(logged).not.toContain(SECRET);
  });

  it('the response is not delayed by a slow write', async () => {
    const app = new Hono();
    app.post('/go', (c) => {
      recordEvent(c, 'trip_created');
      return c.text('done');
    });
    const t0 = Date.now();
    const res = await app.request('/go', { method: 'POST' }, env());
    expect(res.status).toBe(200);
    // recordEvent returned before the insert finished: the row is not necessarily there yet, and the
    // flush hook is what makes it observable. Either way the call itself was synchronous and cheap.
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(await types()).toEqual(['trip_created']);
  });

  it('throws nothing when the context is unusable', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => recordEvent({} as never, 'ratelimit')).not.toThrow();
    expect(errors).toHaveBeenCalled();
  });

  it('caps writes per type and minute (a flood is not a write flood)', async () => {
    let now = 1_000_000;
    __resetAppEventsForTests(() => now);
    const app = new Hono();
    app.get('/x', (c) => {
      recordEvent(c, 'ratelimit');
      return c.text('ok');
    });
    for (let i = 0; i < 50; i++) await app.request('/x', {}, env());
    expect((await events()).length).toBe(30);
    now += 61_000;
    await app.request('/x', {}, env());
    expect((await events()).length).toBe(31);
  });
});
