import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';

// Real routes + real Postgres; only JWT verification is faked (ARCH-03).
vi.mock('../middleware/auth', () => import('../test-utils/fake-auth'));

import app from '../index';
import { closeDbPools } from '../db';
import { call, snapshotDb } from '../test-utils/app';
import {
  closeTestPool,
  insertDestination,
  insertTrip,
  insertUser,
  resetDb,
  testEnv,
  testPool,
} from '../test-utils/db';

// TRANSIT-01: transit legs between two stops of a trip.

beforeEach(resetDb);
afterAll(async () => {
  await closeDbPools();
  await closeTestPool();
});

const REF = 'PNR-SECRET-7Q2';

/** owner: trip A (stops a1, a2, a3) and trip B (stop b1); intruder: trip X (stops x1, x2). */
async function world() {
  const owner = await insertUser({ keycloak_id: 'owner', email: 'owner@example.com', name: 'owner' });
  const intruder = await insertUser({ keycloak_id: 'intruder', email: 'intruder@example.com', name: 'intruder' });
  const tripA = await insertTrip(owner.id);
  const tripB = await insertTrip(owner.id);
  const tripX = await insertTrip(intruder.id);
  const [a1, a2, a3] = [
    await insertDestination(tripA.id, { order_index: 0 }),
    await insertDestination(tripA.id, { order_index: 1 }),
    await insertDestination(tripA.id, { order_index: 2 }),
  ];
  const b1 = await insertDestination(tripB.id);
  const x1 = await insertDestination(tripX.id, { order_index: 0 });
  const x2 = await insertDestination(tripX.id, { order_index: 1 });
  return { owner, intruder, tripA, tripB, tripX, a1: a1!, a2: a2!, a3: a3!, b1, x1, x2 };
}

type World = Awaited<ReturnType<typeof world>>;

const leg = (w: World, extra: Record<string, unknown> = {}) => ({
  from_destination_id: w.a1.id,
  to_destination_id: w.a2.id,
  mode: 'train',
  carrier: 'JR Central',
  number: 'Hikari 503',
  from_place: 'Tokyo Station',
  to_place: 'Kyoto Station',
  depart_at: '2026-03-01T09:30',
  arrive_at: '2026-03-01T11:45',
  reference_code: REF,
  notes: 'Seats 7A/7B',
  ...extra,
});

async function create(w: World, extra: Record<string, unknown> = {}, sub = 'owner', trip = w.tripA.id) {
  return call('POST', `/api/trips/${trip}/transits`, { sub, body: leg(w, extra) });
}

async function count(where = 'true'): Promise<number> {
  const { rows } = await testPool().query(`SELECT count(*)::int AS n FROM transits WHERE ${where}`);
  return rows[0].n;
}

describe('POST /api/trips/:tripId/transits', () => {
  it('creates a leg and returns it with normalised local times', async () => {
    const w = await world();
    const res = await create(w);
    expect(res.status).toBe(201);
    expect(res.body['data']).toMatchObject({
      trip_id: w.tripA.id,
      from_destination_id: w.a1.id,
      to_destination_id: w.a2.id,
      mode: 'train',
      carrier: 'JR Central',
      number: 'Hikari 503',
      from_place: 'Tokyo Station',
      to_place: 'Kyoto Station',
      reference_code: REF,
      order_index: 0,
    });
    // Wall-clock time, no zone shift whatever the server time zone is.
    expect((res.body['data'] as { depart_at: string }).depart_at).toBe('2026-03-01 09:30:00');
    expect((res.body['data'] as { arrive_at: string }).arrive_at).toBe('2026-03-01 11:45:00');
  });

  it('accepts a leg with only a mode and two stops (half-planned)', async () => {
    const w = await world();
    const res = await call('POST', `/api/trips/${w.tripA.id}/transits`, {
      sub: 'owner',
      body: { from_destination_id: w.a1.id, to_destination_id: w.a2.id, mode: 'other' },
    });
    expect(res.status).toBe(201);
    expect(res.body['data']).toMatchObject({ carrier: null, depart_at: null, arrive_at: null, reference_code: null });
  });

  it.each(['flight', 'train', 'bus', 'car', 'ferry', 'other'])('accepts mode %s', async (mode) => {
    const w = await world();
    expect((await create(w, { mode })).status).toBe(201);
  });

  describe('validation (422 with issues, nothing written)', () => {
    const cases: [string, Record<string, unknown>, string][] = [
      ['unknown mode', { mode: 'teleport' }, 'mode'],
      ['missing mode', { mode: undefined }, 'mode'],
      ['same stop twice', { to_destination_id: 'SAME' }, 'to_destination_id'],
      ['arrival before departure', { depart_at: '2026-03-01T12:00', arrive_at: '2026-03-01T11:59' }, 'arrive_at'],
      ['impossible date', { depart_at: '2026-02-30T09:00' }, 'depart_at'],
      ['time with offset', { depart_at: '2026-03-01T09:00:00+09:00' }, 'depart_at'],
      ['time with Z', { arrive_at: '2026-03-01T09:00Z' }, 'arrive_at'],
      ['date only', { depart_at: '2026-03-01' }, 'depart_at'],
      ['hour 24', { depart_at: '2026-03-01T24:00' }, 'depart_at'],
      ['carrier too long', { carrier: 'x'.repeat(101) }, 'carrier'],
      ['number too long', { number: 'x'.repeat(41) }, 'number'],
      ['place too long', { from_place: 'x'.repeat(256) }, 'from_place'],
      ['reference too long', { reference_code: 'x'.repeat(65) }, 'reference_code'],
      ['notes too long', { notes: 'x'.repeat(2001) }, 'notes'],
      ['NUL in notes', { notes: 'a\u0000b' }, 'notes'],
      ['non-integer stop id', { from_destination_id: 1.5 }, 'from_destination_id'],
    ];
    it.each(cases)('%s', async (_name, extra, path) => {
      const w = await world();
      const body = leg(w, extra.to_destination_id === 'SAME' ? { to_destination_id: w.a1.id } : extra);
      const res = await call('POST', `/api/trips/${w.tripA.id}/transits`, { sub: 'owner', body });
      expect(res.status).toBe(422);
      expect(res.body['code']).toBe('validation_error');
      expect((res.body['issues'] as { path: string }[]).map((i) => i.path)).toContain(path);
      expect(await count()).toBe(0);
    });

    it('does not echo the booking reference back in an error', async () => {
      const w = await world();
      const res = await create(w, { mode: 'nope' });
      expect(JSON.stringify(res.body)).not.toContain(REF);
    });
  });

  it('boundary lengths are accepted', async () => {
    const w = await world();
    const res = await create(w, {
      carrier: 'c'.repeat(100),
      number: 'n'.repeat(40),
      from_place: 'f'.repeat(255),
      to_place: 't'.repeat(255),
      reference_code: 'r'.repeat(64),
      notes: 'x'.repeat(2000),
    });
    expect(res.status).toBe(201);
  });

  it('allows equal departure and arrival', async () => {
    const w = await world();
    expect((await create(w, { arrive_at: '2026-03-01T09:30' })).status).toBe(201);
  });

  it('422 when a stop belongs to another trip of the same owner', async () => {
    const w = await world();
    const res = await create(w, { to_destination_id: w.b1.id });
    expect(res.status).toBe(422);
    expect(await count()).toBe(0);
  });

  it("422 when a stop belongs to another user's trip (no leak of the other trip)", async () => {
    const w = await world();
    const res = await create(w, { to_destination_id: w.x1.id });
    expect(res.status).toBe(422);
    expect(await count()).toBe(0);
  });

  it('422 for a stop that does not exist', async () => {
    const w = await world();
    expect((await create(w, { to_destination_id: 999_999 })).status).toBe(422);
  });
});

describe('GET /api/trips/:tripId/transits and inclusion in GET /api/trips/:id', () => {
  it('lists legs in order_index order, and GET /api/trips/:id carries them', async () => {
    const w = await world();
    await create(w, { from_destination_id: w.a2.id, to_destination_id: w.a3.id, order_index: 1, number: 'second' });
    await create(w, { order_index: 0, number: 'first' });

    const list = await call('GET', `/api/trips/${w.tripA.id}/transits`, { sub: 'owner' });
    expect(list.status).toBe(200);
    expect((list.body['data'] as { number: string }[]).map((t) => t.number)).toEqual(['first', 'second']);

    const trip = await call('GET', `/api/trips/${w.tripA.id}`, { sub: 'owner' });
    expect(trip.status).toBe(200);
    const data = trip.body['data'] as { transits: { number: string; reference_code: string }[] };
    expect(data.transits.map((t) => t.number)).toEqual(['first', 'second']);
    expect(data.transits[0]!.reference_code).toBe(REF);
  });

  it('a trip without legs has transits: []', async () => {
    const w = await world();
    const trip = await call('GET', `/api/trips/${w.tripB.id}`, { sub: 'owner' });
    expect((trip.body['data'] as { transits: unknown[] }).transits).toEqual([]);
  });
});

describe('PATCH /api/trips/:tripId/transits/:id', () => {
  it('updates fields and clears optional ones with null', async () => {
    const w = await world();
    const created = (await create(w)).body['data'] as { id: number };
    const res = await call('PATCH', `/api/trips/${w.tripA.id}/transits/${created.id}`, {
      sub: 'owner',
      body: { mode: 'flight', number: null, reference_code: null },
    });
    expect(res.status).toBe(200);
    expect(res.body['data']).toMatchObject({ mode: 'flight', number: null, reference_code: null, carrier: 'JR Central' });
  });

  it('an empty body is a 422', async () => {
    const w = await world();
    const created = (await create(w)).body['data'] as { id: number };
    const res = await call('PATCH', `/api/trips/${w.tripA.id}/transits/${created.id}`, { sub: 'owner', body: {} });
    expect(res.status).toBe(422);
  });

  it('moving only arrive_at before the stored departure is a 422 and changes nothing', async () => {
    const w = await world();
    const created = (await create(w)).body['data'] as { id: number };
    const before = await snapshotDb();
    const res = await call('PATCH', `/api/trips/${w.tripA.id}/transits/${created.id}`, {
      sub: 'owner',
      body: { arrive_at: '2026-03-01T08:00' },
    });
    expect(res.status).toBe(422);
    expect((res.body['issues'] as { path: string }[])[0]!.path).toBe('arrive_at');
    expect(await snapshotDb()).toBe(before);
  });

  it('moving only depart_at after the stored arrival is a 422', async () => {
    const w = await world();
    const created = (await create(w)).body['data'] as { id: number };
    const res = await call('PATCH', `/api/trips/${w.tripA.id}/transits/${created.id}`, {
      sub: 'owner',
      body: { depart_at: '2026-03-01T23:00' },
    });
    expect(res.status).toBe(422);
  });

  it('a valid single-time patch succeeds against the stored other time', async () => {
    const w = await world();
    const created = (await create(w)).body['data'] as { id: number };
    const res = await call('PATCH', `/api/trips/${w.tripA.id}/transits/${created.id}`, {
      sub: 'owner',
      body: { arrive_at: '2026-03-02T01:00' },
    });
    expect(res.status).toBe(200);
  });

  it('patching a stop to equal the other stop is a 422; to a foreign stop is a 422', async () => {
    const w = await world();
    const created = (await create(w)).body['data'] as { id: number };
    const url = `/api/trips/${w.tripA.id}/transits/${created.id}`;
    expect((await call('PATCH', url, { sub: 'owner', body: { to_destination_id: w.a1.id } })).status).toBe(422);
    expect((await call('PATCH', url, { sub: 'owner', body: { to_destination_id: w.x1.id } })).status).toBe(422);
    expect((await call('PATCH', url, { sub: 'owner', body: { to_destination_id: w.a3.id } })).status).toBe(200);
  });
});

describe('leg price (BUDGET-01: the owner\'s private data)', () => {
  const PRICE = { price_minor: 1450000, price_currency: 'jpy' };

  it('stores an amount in minor units and an upper-cased currency, and reads them back', async () => {
    const w = await world();
    const res = await create(w, PRICE);
    expect(res.status).toBe(201);
    expect(res.body['data']).toMatchObject({ price_minor: 1450000, price_currency: 'JPY' });
    expect(typeof (res.body['data'] as { price_minor: number }).price_minor).toBe('number');
    const list = await call('GET', `/api/trips/${w.tripA.id}/transits`, { sub: 'owner' });
    expect((list.body['data'] as Record<string, unknown>[])[0]).toMatchObject({ price_minor: 1450000, price_currency: 'JPY' });
  });

  it('is optional, and a PATCH sets, changes and clears it (both null clears)', async () => {
    const w = await world();
    const id = (await create(w)).body['data'] as { id: number; version: number };
    expect(id).toMatchObject({ price_minor: null, price_currency: null });
    const url = `/api/trips/${w.tripA.id}/transits/${id.id}`;
    const set = await call('PATCH', url, { sub: 'owner', body: PRICE });
    expect(set.body['data']).toMatchObject({ price_minor: 1450000, price_currency: 'JPY' });
    const other = await call('PATCH', url, { sub: 'owner', body: { price_minor: 0, price_currency: 'EUR' } });
    expect(other.body['data']).toMatchObject({ price_minor: 0, price_currency: 'EUR' });
    const cleared = await call('PATCH', url, { sub: 'owner', body: { price_minor: null, price_currency: null } });
    expect(cleared.status).toBe(200);
    expect(cleared.body['data']).toMatchObject({ price_minor: null, price_currency: null });
  });

  it('the price changes bump the row version like any other field', async () => {
    const w = await world();
    const made = (await create(w)).body['data'] as { id: number; version: number };
    const url = `/api/trips/${w.tripA.id}/transits/${made.id}`;
    const ok = await call('PATCH', url, { sub: 'owner', body: PRICE, headers: { 'If-Match': `"${made.version}"` } });
    expect(ok.status).toBe(200);
    const stale = await call('PATCH', url, {
      sub: 'owner',
      body: { price_minor: 5, price_currency: 'JPY' },
      headers: { 'If-Match': `"${made.version}"` },
    });
    expect(stale.status).toBe(409);
    expect(stale.body['code']).toBe('stale_trip');
  });

  it.each([
    ['negative amount', { price_minor: -1, price_currency: 'JPY' }, 'price_minor'],
    ['amount above the cap', { price_minor: 1_000_000_000_001, price_currency: 'JPY' }, 'price_minor'],
    ['fractional amount', { price_minor: 12.5, price_currency: 'JPY' }, 'price_minor'],
    ['amount as string', { price_minor: '1500', price_currency: 'JPY' }, 'price_minor'],
    ['unknown currency', { price_minor: 10, price_currency: 'XXX' }, 'price_currency'],
    ['malformed currency', { price_minor: 10, price_currency: 'yen' }, 'price_currency'],
    ['amount without currency', { price_minor: 10 }, 'price_currency'],
    ['currency without amount', { price_currency: 'JPY' }, 'price_minor'],
    ['amount with null currency', { price_minor: 10, price_currency: null }, 'price_currency'],
  ])('rejects %s with 422 and writes nothing', async (_n, extra, path) => {
    const w = await world();
    const res = await create(w, extra);
    expect(res.status).toBe(422);
    expect(JSON.stringify(res.body['issues'])).toContain(path);
    expect(await count()).toBe(0);
  });

  it('a PATCH with half a price is a 422 and keeps the stored price', async () => {
    const w = await world();
    const made = (await create(w, PRICE)).body['data'] as { id: number };
    const res = await call('PATCH', `/api/trips/${w.tripA.id}/transits/${made.id}`, { sub: 'owner', body: { price_minor: 7 } });
    expect(res.status).toBe(422);
    const { rows } = await testPool().query('SELECT price_minor::int AS p FROM transits WHERE id = $1', [made.id]);
    expect(rows[0].p).toBe(1450000);
  });
});

describe('DELETE /api/trips/:tripId/transits/:id', () => {
  it('deletes the leg', async () => {
    const w = await world();
    const created = (await create(w)).body['data'] as { id: number };
    const res = await call('DELETE', `/api/trips/${w.tripA.id}/transits/${created.id}`, { sub: 'owner' });
    expect(res.status).toBe(200);
    expect(await count()).toBe(0);
  });

  it('a second delete is a 404', async () => {
    const w = await world();
    const created = (await create(w)).body['data'] as { id: number };
    const url = `/api/trips/${w.tripA.id}/transits/${created.id}`;
    await call('DELETE', url, { sub: 'owner' });
    expect((await call('DELETE', url, { sub: 'owner' })).status).toBe(404);
  });
});

describe('authorization cascade (SEC-21/22)', () => {
  async function withLeg() {
    const w = await world();
    const owned = (await create(w)).body['data'] as { id: number };
    const foreign = (
      await call('POST', `/api/trips/${w.tripX.id}/transits`, {
        sub: 'intruder',
        body: { from_destination_id: w.x1.id, to_destination_id: w.x2.id, mode: 'bus' },
      })
    ).body['data'] as { id: number };
    return { w, owned, foreign };
  }

  const endpoints = [
    { name: 'list', method: 'GET', path: (t: number) => `/api/trips/${t}/transits` },
    { name: 'create', method: 'POST', path: (t: number) => `/api/trips/${t}/transits`, body: true },
    { name: 'update', method: 'PATCH', path: (t: number, l: number) => `/api/trips/${t}/transits/${l}`, body: true },
    { name: 'delete', method: 'DELETE', path: (t: number, l: number) => `/api/trips/${t}/transits/${l}` },
  ];

  describe.each(endpoints)('$name', (ep) => {
    const bodyFor = (w: World) => (ep.method === 'PATCH' ? { notes: 'hijack' } : leg(w));

    it('401 without authentication, nothing written', async () => {
      const { w, owned } = await withLeg();
      const before = await snapshotDb();
      const res = await call(ep.method, ep.path(w.tripA.id, owned.id), { body: ep.body ? bodyFor(w) : undefined });
      expect(res.status).toBe(401);
      expect(await snapshotDb()).toBe(before);
    });

    it("404 for another user's trip, identical to a missing trip, nothing written", async () => {
      const { w, owned } = await withLeg();
      const before = await snapshotDb();
      const res = await call(ep.method, ep.path(w.tripA.id, owned.id), {
        sub: 'intruder',
        body: ep.body ? bodyFor(w) : undefined,
      });
      const missing = await call(ep.method, ep.path(999_999, owned.id), {
        sub: 'intruder',
        body: ep.body ? bodyFor(w) : undefined,
      });
      expect(res.status).toBe(404);
      expect(res.body).toEqual(missing.body);
      expect(await snapshotDb()).toBe(before);
    });

    it('404 for a non-existent trip even for the owner', async () => {
      const { w, owned } = await withLeg();
      const res = await call(ep.method, ep.path(999_999, owned.id), { sub: 'owner', body: ep.body ? bodyFor(w) : undefined });
      expect(res.status).toBe(404);
    });

    it('400 for a non-numeric trip id', async () => {
      const { w, owned } = await withLeg();
      const res = await call(ep.method, ep.path('abc' as unknown as number, owned.id), {
        sub: 'owner',
        body: ep.body ? bodyFor(w) : undefined,
      });
      expect(res.status).toBe(400);
    });
  });

  it("IDOR: own trip id + someone else's leg id → 404, the leg is untouched", async () => {
    const { w, foreign } = await withLeg();
    const before = await snapshotDb();
    // Intruder uses their own trip but the owner's leg id, and the reverse.
    const { owned } = { owned: (await call('GET', `/api/trips/${w.tripA.id}/transits`, { sub: 'owner' })).body['data'] as { id: number }[] };
    const id = owned[0]!.id;
    for (const [method, body] of [['PATCH', { notes: 'x' }], ['DELETE', undefined]] as const) {
      const res = await call(method, `/api/trips/${w.tripX.id}/transits/${id}`, { sub: 'intruder', body });
      expect(res.status).toBe(404);
      const res2 = await call(method, `/api/trips/${w.tripA.id}/transits/${foreign.id}`, { sub: 'owner', body });
      expect(res2.status).toBe(404);
    }
    expect(await snapshotDb()).toBe(before);
  });

  it("a leg of the owner's other trip is not reachable through this trip", async () => {
    const { w, owned } = await withLeg();
    const res = await call('DELETE', `/api/trips/${w.tripB.id}/transits/${owned.id}`, { sub: 'owner' });
    expect(res.status).toBe(404);
    expect(await count(`id = ${owned.id}`)).toBe(1);
  });

  it("another user's leg never shows in my trip payload", async () => {
    const { w } = await withLeg();
    const trip = await call('GET', `/api/trips/${w.tripX.id}`, { sub: 'owner' });
    expect(trip.status).toBe(404);
  });
});

describe('cascade delete', () => {
  it('deleting a stop deletes the legs that touch it, and only those', async () => {
    const w = await world();
    await create(w); // a1 -> a2
    await create(w, { from_destination_id: w.a2.id, to_destination_id: w.a3.id });
    await create(w, { from_destination_id: w.a1.id, to_destination_id: w.a3.id });
    const res = await call('DELETE', `/api/trips/${w.tripA.id}/destinations/${w.a1.id}`, { sub: 'owner' });
    expect(res.status).toBe(200);
    expect(await count()).toBe(1);
    const left = await call('GET', `/api/trips/${w.tripA.id}/transits`, { sub: 'owner' });
    expect(left.body['data']).toMatchObject([{ from_destination_id: w.a2.id, to_destination_id: w.a3.id }]);
  });

  it('deleting the trip deletes its legs and no other trip legs', async () => {
    const w = await world();
    await create(w);
    await call('POST', `/api/trips/${w.tripX.id}/transits`, {
      sub: 'intruder',
      body: { from_destination_id: w.x1.id, to_destination_id: w.x2.id, mode: 'ferry' },
    });
    const res = await call('DELETE', `/api/trips/${w.tripA.id}`, { sub: 'owner' });
    expect(res.status).toBe(200);
    expect(await count(`trip_id = ${w.tripA.id}`)).toBe(0);
    expect(await count(`trip_id = ${w.tripX.id}`)).toBe(1);
  });

  it('deleting the account deletes the legs', async () => {
    const w = await world();
    await create(w);
    await testPool().query('DELETE FROM users WHERE id = $1', [w.owner.id]);
    expect(await count()).toBe(0);
  });
});

describe('database constraints (defence in depth)', () => {
  it('rejects a leg whose stop is in another trip even when inserted directly', async () => {
    const w = await world();
    await expect(
      testPool().query(
        `INSERT INTO transits (trip_id, from_destination_id, to_destination_id, mode) VALUES ($1, $2, $3, 'bus')`,
        [w.tripA.id, w.a1.id, w.x1.id],
      ),
    ).rejects.toMatchObject({ code: '23503' });
  });

  it.each([
    ['unknown mode', `mode = 'rocket'`, 'transits_mode_check'],
    ['arrival before departure', `depart_at = '2026-03-01 10:00', arrive_at = '2026-03-01 09:00'`, 'transits_times_order_check'],
    ['same stop', `to_destination_id = from_destination_id`, 'transits_distinct_stops_check'],
    ['notes over 2000', `notes = repeat('x', 2001)`, 'transits_notes_length_check'],
  ])('rejects %s', async (_n, set, constraint) => {
    const w = await world();
    const created = (await create(w)).body['data'] as { id: number };
    await expect(testPool().query(`UPDATE transits SET ${set} WHERE id = $1`, [created.id])).rejects.toMatchObject({
      code: '23514',
      constraint,
    });
  });
});

describe('public share payload', () => {
  async function share(w: World) {
    await testPool().query('UPDATE trips SET is_public = true WHERE id = $1', [w.tripA.id]);
    const slug = (await testPool().query('SELECT public_slug FROM trips WHERE id = $1', [w.tripA.id])).rows[0].public_slug;
    const res = await app.request(`/api/public/trips/${slug}`, {}, testEnv());
    return { status: res.status, body: (await res.json()) as { data: { transits: Record<string, unknown>[] } } };
  }

  it('includes the legs (like hotels) but never the booking reference', async () => {
    const w = await world();
    await create(w);
    const { status, body } = await share(w);
    expect(status).toBe(200);
    expect(body.data.transits).toHaveLength(1);
    expect(body.data.transits[0]).toMatchObject({ mode: 'train', number: 'Hikari 503', from_place: 'Tokyo Station' });
    expect(body.data.transits[0]).not.toHaveProperty('reference_code');
    expect(JSON.stringify(body)).not.toContain(REF);
  });

  it('never carries the leg price either', async () => {
    const w = await world();
    await create(w, { price_minor: 1450000, price_currency: 'JPY' });
    const { body } = await share(w);
    expect(body.data.transits[0]).not.toHaveProperty('price_minor');
    expect(body.data.transits[0]).not.toHaveProperty('price_currency');
    expect(JSON.stringify(body)).not.toContain('1450000');
  });

  it('a private trip still answers 404', async () => {
    const w = await world();
    await create(w);
    const slug = (await testPool().query('SELECT public_slug FROM trips WHERE id = $1', [w.tripA.id])).rows[0].public_slug;
    const res = await app.request(`/api/public/trips/${slug}`, {}, testEnv());
    expect(res.status).toBe(404);
  });
});
