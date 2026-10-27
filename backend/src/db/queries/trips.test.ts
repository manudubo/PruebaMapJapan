import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from '../schema';
import { deleteTrip, getTripById, getTripBySlug, getTripListByUser, getTripsByUser, updateTrip } from './trips';
import {
  closeTestPool,
  insertActivity,
  insertDay,
  insertDestination,
  insertTrip,
  insertTripTree,
  insertUser,
  resetDb,
  testDb,
  testPool,
} from '../../test-utils/db';

// Real Postgres (ARCH-06).

beforeEach(resetDb);
afterAll(closeTestPool);

/** Drizzle handle that records every SQL statement it sends. */
function countingDb() {
  const queries: string[] = [];
  const db = drizzle(testPool(), { schema, logger: { logQuery: (q) => queries.push(q) } });
  return { db, queries };
}

async function count(table: string): Promise<number> {
  const { rows } = await testPool().query(`SELECT count(*)::int AS n FROM ${table}`);
  return rows[0].n;
}

describe('getTripById (BUG-14)', () => {
  it('returns the owner the full nested tree in a single SQL statement', async () => {
    const { user, trip, dest, hotel, day, act } = await insertTripTree();
    const { db, queries } = countingDb();

    const result = await getTripById(db, trip.id, user.id);

    expect(queries).toHaveLength(1);
    expect(result).toMatchObject({
      id: trip.id,
      destinations: [
        { id: dest.id, hotel: { id: hotel.id }, days: [{ id: day.id, activities: [{ id: act.id }] }] },
      ],
    });
  });

  it('orders destinations, days and activities by order_index, not insertion order', async () => {
    const user = await insertUser();
    const trip = await insertTrip(user.id);
    const d2 = await insertDestination(trip.id, { order_index: 2 });
    const d1 = await insertDestination(trip.id, { order_index: 1 });
    const day2 = await insertDay(d1.id, { order_index: 5 });
    const day1 = await insertDay(d1.id, { order_index: 0 });
    const a2 = await insertActivity(day1.id, { order_index: 9 });
    const a1 = await insertActivity(day1.id, { order_index: 3 });

    const result = await getTripById(testDb(), trip.id, user.id);

    expect(result!.destinations.map((d: { id: number }) => d.id)).toEqual([d1.id, d2.id]);
    expect(result!.destinations[0]!.days.map((d: { id: number }) => d.id)).toEqual([day1.id, day2.id]);
    expect(result!.destinations[0]!.days[0]!.activities.map((a: { id: number }) => a.id)).toEqual([a1.id, a2.id]);
    expect(result!.destinations[1]!.hotel).toBeNull();
  });

  it("returns undefined for another user's trip", async () => {
    const { trip } = await insertTripTree();
    const intruder = await insertUser();
    expect(await getTripById(testDb(), trip.id, intruder.id)).toBeUndefined();
  });

  it('returns undefined for a missing trip', async () => {
    const user = await insertUser();
    expect(await getTripById(testDb(), 999_999, user.id)).toBeUndefined();
  });
});

describe('getTripsByUser', () => {
  it("returns only the caller's trips, newest first", async () => {
    const me = await insertUser();
    const other = await insertUser();
    const old = await insertTrip(me.id, { created_at: new Date('2026-01-01T00:00:00Z') });
    const recent = await insertTrip(me.id, { created_at: new Date('2026-06-01T00:00:00Z') });
    await insertTrip(other.id);

    const result = await getTripsByUser(testDb(), me.id);
    expect(result.map((t) => t.id)).toEqual([recent.id, old.id]);
  });

  it('returns [] for a user with no trips', async () => {
    const me = await insertUser();
    expect(await getTripsByUser(testDb(), me.id)).toEqual([]);
  });
});

describe('getTripListByUser (dashboard summary)', () => {
  it('a trip without destinations has zero counts and an empty route', async () => {
    const me = await insertUser();
    const trip = await insertTrip(me.id);
    const [item] = await getTripListByUser(testDb(), me.id);
    expect(item).toMatchObject({ id: trip.id, destination_count: 0, day_count: 0, activity_count: 0, route: [] });
  });

  it('one destination with no days still counts as a city', async () => {
    const me = await insertUser();
    const trip = await insertTrip(me.id);
    await insertDestination(trip.id, { city_name: 'Tokyo', lat: '35.6762000', lng: '139.6503000' });
    const [item] = await getTripListByUser(testDb(), me.id);
    expect(item).toMatchObject({
      destination_count: 1,
      day_count: 0,
      activity_count: 0,
      route: [{ city_name: 'Tokyo', lat: '35.6762000', lng: '139.6503000', order_index: 0 }],
    });
  });

  it('counts cities, days and activities across destinations, and orders the route by order_index', async () => {
    const me = await insertUser();
    const trip = await insertTrip(me.id);
    const kyoto = await insertDestination(trip.id, { city_name: 'Kyoto', order_index: 2, start_date: '2026-02-20', end_date: '2026-03-05' });
    const tokyo = await insertDestination(trip.id, { city_name: 'Tokyo', order_index: 1 });
    await insertDestination(trip.id, { city_name: 'Osaka', order_index: 3 });
    const tokyoDay = await insertDay(tokyo.id);
    const kyotoDay1 = await insertDay(kyoto.id);
    const kyotoDay2 = await insertDay(kyoto.id);
    await insertActivity(tokyoDay.id);
    await insertActivity(kyotoDay1.id);
    await insertActivity(kyotoDay1.id);
    await insertActivity(kyotoDay2.id);
    await insertActivity(kyotoDay2.id);

    const [item] = await getTripListByUser(testDb(), me.id);
    expect(item).toMatchObject({ destination_count: 3, day_count: 3, activity_count: 5 });
    expect(item!.route.map((s) => s.city_name)).toEqual(['Tokyo', 'Kyoto', 'Osaka']);
    expect(item!.route[1]).toMatchObject({ start_date: '2026-02-20', end_date: '2026-03-05' });
  });

  it('keeps the same city twice (a return visit) and null coordinates', async () => {
    const me = await insertUser();
    const trip = await insertTrip(me.id);
    await insertDestination(trip.id, { city_name: 'Tokyo', order_index: 0 });
    await insertDestination(trip.id, { city_name: 'Tokyo', order_index: 1, lat: null, lng: null });
    const [item] = await getTripListByUser(testDb(), me.id);
    expect(item!.destination_count).toBe(2);
    expect(item!.route.map((s) => [s.city_name, s.lat])).toEqual([['Tokyo', null], ['Tokyo', null]]);
  });

  it("never mixes in another user's trips, destinations or activities", async () => {
    const me = await insertUser();
    const other = await insertUser();
    const mine = await insertTrip(me.id);
    await insertDestination(mine.id, { city_name: 'Mine' });
    const theirs = await insertTrip(other.id);
    const theirDest = await insertDestination(theirs.id, { city_name: 'Secret' });
    await insertActivity((await insertDay(theirDest.id)).id);

    const list = await getTripListByUser(testDb(), me.id);
    expect(list.map((t) => t.id)).toEqual([mine.id]);
    expect(JSON.stringify(list)).not.toContain('Secret');
    expect(list[0]).toMatchObject({ destination_count: 1, activity_count: 0 });
    expect((await getTripListByUser(testDb(), other.id))[0]).toMatchObject({ destination_count: 1, activity_count: 1 });
  });

  it('keeps getTripsByUser order (newest first)', async () => {
    const me = await insertUser();
    const old = await insertTrip(me.id, { created_at: new Date('2026-01-01T00:00:00Z') });
    const recent = await insertTrip(me.id, { created_at: new Date('2026-06-01T00:00:00Z') });
    expect((await getTripListByUser(testDb(), me.id)).map((t) => t.id)).toEqual([recent.id, old.id]);
  });

  it('runs a constant number of statements whatever the number of trips (no N+1)', async () => {
    const me = await insertUser();
    const runWith = async (tripCount: number) => {
      for (let i = 0; i < tripCount; i++) {
        const dest = await insertDestination((await insertTrip(me.id)).id);
        await insertActivity((await insertDay(dest.id)).id);
      }
      const { db, queries } = countingDb();
      await getTripListByUser(db, me.id);
      return queries.length;
    };
    const few = await runWith(2);
    const many = await runWith(30);
    expect(few).toBe(3);
    expect(many).toBe(few);
  });

  it('summarises 100 trips with a multi-destination tree each in well under a second', async () => {
    const me = await insertUser();
    const pool = testPool();
    await pool.query('INSERT INTO trips (user_id, name) SELECT $1, \'T\' || g FROM generate_series(1, 100) g', [me.id]);
    await pool.query(`INSERT INTO destinations (trip_id, city_name, country, order_index)
      SELECT t.id, 'C' || o, 'Japan', o FROM trips t, generate_series(0, 3) o`);
    await pool.query('INSERT INTO days (destination_id, date) SELECT id, \'2026-03-01\' FROM destinations');
    await pool.query(`INSERT INTO activities (day_id, name) SELECT d.id, 'A' || g FROM days d, generate_series(1, 3) g`);

    const started = performance.now();
    const list = await getTripListByUser(testDb(), me.id);
    const elapsed = performance.now() - started;

    expect(list).toHaveLength(100);
    expect(list.every((t) => t.destination_count === 4 && t.day_count === 4 && t.activity_count === 12)).toBe(true);
    expect(list.every((t) => t.route.length === 4)).toBe(true);
    expect(elapsed).toBeLessThan(1000);
  });
});

describe('updateTrip / deleteTrip ownership', () => {
  it('updates an owned trip and bumps updated_at', async () => {
    const user = await insertUser();
    const trip = await insertTrip(user.id);
    const updated = await updateTrip(testDb(), trip.id, user.id, { name: 'Renamed' });
    expect(updated).toMatchObject({ id: trip.id, name: 'Renamed' });
    expect(updated!.updated_at.getTime()).toBeGreaterThan(trip.updated_at.getTime());
  });

  it("does not update another user's trip", async () => {
    const owner = await insertUser();
    const intruder = await insertUser();
    const trip = await insertTrip(owner.id, { name: 'Original' });

    await expect(updateTrip(testDb(), trip.id, intruder.id, { name: 'Hacked' })).resolves.toBeUndefined();
    const { rows } = await testPool().query('SELECT name FROM trips WHERE id = $1', [trip.id]);
    expect(rows[0].name).toBe('Original');
  });

  it('returns undefined for a missing trip', async () => {
    const user = await insertUser();
    await expect(updateTrip(testDb(), 999_999, user.id, { name: 'x' })).resolves.toBeUndefined();
  });

  it("deleteTrip by a non-owner is a no-op", async () => {
    const { trip } = await insertTripTree();
    const intruder = await insertUser();
    await deleteTrip(testDb(), trip.id, intruder.id);
    expect(await count('trips')).toBe(1);
  });

  it('deleteTrip by the owner cascades to destinations, hotel, days and activities', async () => {
    const { user, trip } = await insertTripTree();
    await deleteTrip(testDb(), trip.id, user.id);
    for (const t of ['trips', 'destinations', 'hotels', 'days', 'activities']) {
      expect(await count(t)).toBe(0);
    }
    expect(await count('users')).toBe(1);
  });
});

describe('getTripBySlug', () => {
  it('returns a public trip with its nested tree', async () => {
    const { trip, dest } = await insertTripTree();
    await testPool().query('UPDATE trips SET is_public = true WHERE id = $1', [trip.id]);

    const result = await getTripBySlug(testDb(), trip.public_slug!);
    expect(result).toMatchObject({ id: trip.id, destinations: [{ id: dest.id }] });
  });

  it('hides a private trip even with the right slug', async () => {
    const { trip } = await insertTripTree();
    expect(await getTripBySlug(testDb(), trip.public_slug!)).toBeUndefined();
  });

  it('returns undefined for an unknown slug', async () => {
    expect(await getTripBySlug(testDb(), '00000000-0000-0000-0000-000000000000')).toBeUndefined();
  });
});

describe('updateTrip slug rotation (F8)', () => {
  it('keeps the slug while visibility does not change', async () => {
    const { user, trip } = await insertTripTree();
    const same = await updateTrip(testDb(), trip.id, user.id, { name: 'Renamed', is_public: false });
    expect(same!.public_slug).toBe(trip.public_slug);
    const shared = await updateTrip(testDb(), trip.id, user.id, { is_public: true });
    const again = await updateTrip(testDb(), trip.id, user.id, { is_public: true });
    expect(again!.public_slug).toBe(shared!.public_slug);
  });

  it('a patch without is_public never touches the slug', async () => {
    const { user, trip } = await insertTripTree();
    const updated = await updateTrip(testDb(), trip.id, user.id, { name: 'Other' });
    expect(updated!.public_slug).toBe(trip.public_slug);
  });

  it('publishing and stopping sharing each give a new slug', async () => {
    const { user, trip } = await insertTripTree();
    const shared = await updateTrip(testDb(), trip.id, user.id, { is_public: true });
    const stopped = await updateTrip(testDb(), trip.id, user.id, { is_public: false });
    const reshared = await updateTrip(testDb(), trip.id, user.id, { is_public: true });
    const slugs = [trip.public_slug, shared!.public_slug, stopped!.public_slug, reshared!.public_slug];
    expect(new Set(slugs).size).toBe(4);
  });

  it('the link that was shared stays dead after sharing again', async () => {
    const { user, trip } = await insertTripTree();
    const first = await updateTrip(testDb(), trip.id, user.id, { is_public: true });
    expect(await getTripBySlug(testDb(), first!.public_slug!)).toBeDefined();
    await updateTrip(testDb(), trip.id, user.id, { is_public: false });
    const second = await updateTrip(testDb(), trip.id, user.id, { is_public: true });
    expect(await getTripBySlug(testDb(), first!.public_slug!)).toBeUndefined();
    expect(await getTripBySlug(testDb(), second!.public_slug!)).toBeDefined();
  });
});
