import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { closeDbPools } from '../db';
import { closeTestPool, resetDb, testPool } from '../test-utils/db';

// STATS-01: the queries behind deploy/selfhost/scripts/stats.sh, run on real Postgres. The script feeds the
// same files to psql with `-v days=N -v weeks=N`; here the psql variables are substituted textually.

const SQL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../deploy/selfhost/sql');
function query(file: string, vars: { days?: number; weeks?: number }): string {
  return readFileSync(path.join(SQL_DIR, file), 'utf8')
    .replace(/:days\b/g, String(vars.days ?? 14))
    .replace(/:weeks\b/g, String(vars.weeks ?? 8));
}

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);
const C = 'c'.repeat(64);

beforeEach(resetDb);
afterAll(async () => {
  await closeDbPools();
  await closeTestPool();
});

/** Noon UTC, `n` days ago. */
const dayAgo = (n: number) => `(date_trunc('day', now() AT TIME ZONE 'UTC') - interval '${n} days' + interval '12 hours') AT TIME ZONE 'UTC'`;

async function event(type: string, when: string, actor: string | null = null) {
  await testPool().query(`INSERT INTO app_events (event_type, actor, created_at) VALUES ($1, $2, ${when})`, [type, actor]);
}

describe('stats-events-daily.sql', () => {
  it('one row per UTC day, oldest first, zero days included, counts per type', async () => {
    await event('trip_created', dayAgo(0), A);
    await event('trip_created', dayAgo(0), B);
    await event('trip_shared', dayAgo(0), A);
    await event('signup_verified', dayAgo(2), C);
    await event('otp_failed', dayAgo(2));
    await event('ratelimit', dayAgo(2));
    await event('trip_deleted', dayAgo(5), A);
    await event('trip_created', dayAgo(30), A); // outside a 14-day window
    const { rows } = await testPool().query(query('stats-events-daily.sql', { days: 14 }));
    expect(rows).toHaveLength(14);
    const days = rows.map((r) => (r.day instanceof Date ? r.day.toISOString().slice(0, 10) : String(r.day)));
    expect([...days].sort()).toEqual(days);
    expect(Object.keys(rows[0]!)).toEqual(['day', 'signup_verified', 'trip_created', 'trip_shared', 'trip_deleted', 'otp_failed', 'ratelimit']);
    const today = rows.at(-1)!;
    expect([today.trip_created, today.trip_shared]).toEqual(['2', '1']);
    const d2 = rows.at(-3)!;
    expect([d2.signup_verified, d2.otp_failed, d2.ratelimit, d2.trip_created]).toEqual(['1', '1', '1', '0']);
    expect(rows.at(-6)!.trip_deleted).toBe('1');
    expect(rows.at(-2)!.trip_created).toBe('0'); // yesterday: nothing, still listed
    const total = rows.reduce((n, r) => n + Number(r.trip_created), 0);
    expect(total).toBe(2); // the 30-day-old one is not counted
  });

  it('--days sets the window', async () => {
    const { rows } = await testPool().query(query('stats-events-daily.sql', { days: 3 }));
    expect(rows).toHaveLength(3);
  });

  it('the bucket is the UTC day whatever the session time zone', async () => {
    await event('trip_created', dayAgo(1), A);
    const client = await testPool().connect();
    try {
      const results: string[][] = [];
      for (const tz of ['UTC', 'Asia/Tokyo', 'America/Los_Angeles']) {
        await client.query(`SET TIME ZONE '${tz}'`);
        const { rows } = await client.query(query('stats-events-daily.sql', { days: 3 }));
        results.push(rows.map((r) => String(r.trip_created)));
      }
      expect(results[0]).toEqual(['0', '1', '0']);
      expect(results[1]).toEqual(results[0]);
      expect(results[2]).toEqual(results[0]);
    } finally {
      client.release();
    }
  });
});

describe('stats-active-weekly.sql', () => {
  it('distinct actors per ISO week; events without an actor are counted apart, never attributed', async () => {
    await event('trip_created', dayAgo(0), A);
    await event('trip_created', dayAgo(0), A); // same person twice: one active user
    await event('trip_shared', dayAgo(0), B);
    await event('ratelimit', dayAgo(0)); // no actor
    await event('otp_failed', dayAgo(0)); // no actor
    await event('trip_created', dayAgo(14), C); // two weeks back
    const { rows } = await testPool().query(query('stats-active-weekly.sql', { weeks: 4 }));
    expect(rows).toHaveLength(4);
    expect(Object.keys(rows[0]!)).toEqual(['week', 'active_users', 'events', 'events_without_actor']);
    expect(rows.every((r) => /^\d{4}-W\d{2}$/.test(r.week as string))).toBe(true);
    const current = rows.at(-1)!;
    expect([current.active_users, current.events, current.events_without_actor]).toEqual(['2', '5', '2']);
    const total = rows.reduce((n, r) => n + Number(r.active_users), 0);
    expect(total).toBe(3); // A and B this week, C two weeks ago
    expect(rows.map((r) => r.week)).toEqual([...rows.map((r) => r.week)].sort());
  });

  it('a week with nothing is listed with zeros', async () => {
    const { rows } = await testPool().query(query('stats-active-weekly.sql', { weeks: 3 }));
    expect(rows.map((r) => [r.active_users, r.events])).toEqual([['0', '0'], ['0', '0'], ['0', '0']]);
  });

  it('never selects an actor value', async () => {
    await event('trip_created', dayAgo(0), A);
    const { rows } = await testPool().query(query('stats-active-weekly.sql', { weeks: 2 }));
    expect(JSON.stringify(rows)).not.toContain(A);
  });
});

describe('browser error queries', () => {
  const err = (kind: string, message: string, p: string, when: string) =>
    testPool().query(`INSERT INTO client_errors (kind, message, path, created_at) VALUES ($1, $2, $3, ${when})`, [kind, message, p]);

  it('stats-errors-daily.sql: errors and rejections per day, pages touched', async () => {
    await err('error', 'a', '/dashboard.html', dayAgo(0));
    await err('error', 'b', '/trip.html', dayAgo(0));
    await err('unhandledrejection', 'c', '/trip.html', dayAgo(0));
    await err('error', 'old', '/x', dayAgo(40));
    const { rows } = await testPool().query(query('stats-errors-daily.sql', { days: 7 }));
    expect(rows).toHaveLength(7);
    expect(Object.keys(rows[0]!)).toEqual(['day', 'errors', 'unhandled_rejections', 'pages']);
    expect(rows.at(-1)).toMatchObject({ errors: '2', unhandled_rejections: '1', pages: '2' });
    expect(rows.at(-2)).toMatchObject({ errors: '0', unhandled_rejections: '0', pages: '0' });
  });

  it('stats-errors-top.sql: most frequent first, at most ten, only the window', async () => {
    for (let i = 0; i < 3; i++) await err('error', 'frequent', '/dashboard.html', dayAgo(1));
    await err('error', 'rare', '/trip.html', dayAgo(1));
    await err('error', 'ancient', '/trip.html', dayAgo(60));
    for (let i = 0; i < 12; i++) await err('error', `other ${i}`, '/p', dayAgo(2));
    const { rows } = await testPool().query(query('stats-errors-top.sql', { days: 14 }));
    expect(rows).toHaveLength(10);
    expect(rows[0]).toMatchObject({ times: '3', message: 'frequent', path: '/dashboard.html', kind: 'error' });
    expect(rows.map((r) => r.message)).not.toContain('ancient');
  });
});

describe('read only', () => {
  it('every stats query runs in a read-only session', async () => {
    await event('trip_created', dayAgo(0), A);
    const client = await testPool().connect();
    try {
      await client.query('SET default_transaction_read_only = on');
      for (const f of ['stats-events-daily.sql', 'stats-active-weekly.sql', 'stats-errors-daily.sql', 'stats-errors-top.sql']) {
        await expect(client.query(query(f, {}))).resolves.toBeDefined();
      }
      await expect(client.query(`INSERT INTO app_events (event_type) VALUES ('trip_created')`)).rejects.toThrow(/read-only/);
    } finally {
      client.release();
    }
  });
});
