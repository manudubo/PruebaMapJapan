import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { closeDbPools } from '../db';
import { closeTestPool, resetDb, testPool } from '../test-utils/db';

// The retention purge is a shell script (deploy/selfhost/scripts/purge-events.sh) whose unit test uses a
// stub database. Here the SQL it really sends is extracted from the script and run against Postgres, so a
// syntax or semantics slip cannot hide behind the stub.

const SCRIPT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../deploy/selfhost/scripts/purge-events.sh',
);
const source = readFileSync(SCRIPT, 'utf8');

/** The printf template that starts with `prefix`, with its %s placeholders filled in order. */
function sqlFor(prefix: string, ...args: string[]): string {
  const m = source.split('\n').find((l) => l.includes(`printf "${prefix}`));
  if (!m) throw new Error(`no SQL template starting with ${prefix}`);
  const template = /printf "((?:[^"\\]|\\.)*)"/.exec(m)![1]!.replace(/\\n$/, '');
  let i = 0;
  return template.replace(/%s/g, () => args[i++]!);
}

beforeEach(resetDb);
afterAll(async () => {
  await closeDbPools();
  await closeTestPool();
});

async function seed() {
  await testPool().query(
    `INSERT INTO app_events (event_type, created_at) VALUES
       ('trip_created', now() - interval '100 days'),
       ('trip_created', now() - interval '91 days'),
       ('trip_shared',  now() - interval '89 days'),
       ('ratelimit',    now())`,
  );
}
const remaining = async () => (await testPool().query('SELECT count(*)::int AS n FROM app_events')).rows[0].n as number;

describe('purge-events.sh SQL', () => {
  it('the existence check says t for a migrated table and f for a missing one', async () => {
    const yes = await testPool().query(sqlFor('SELECT to_regclass', 'app_events'));
    expect(Object.values(yes.rows[0])[0]).toBe(true);
    const no = await testPool().query(sqlFor('SELECT to_regclass', 'no_such_table'));
    expect(Object.values(no.rows[0])[0]).toBe(false);
  });

  it('dry run counts rows past retention and deletes nothing', async () => {
    await seed();
    const res = await testPool().query(sqlFor('SELECT count', 'app_events', '90'));
    expect(res.rows[0].count).toBe('2');
    expect(await remaining()).toBe(4);
  });

  it('apply deletes exactly the rows past retention and reports their number', async () => {
    await seed();
    const res = await testPool().query(sqlFor('WITH gone', 'app_events', '90'));
    expect(res.rows[0].count).toBe('2');
    expect(await remaining()).toBe(2);
    const { rows } = await testPool().query('SELECT event_type FROM app_events ORDER BY id');
    expect(rows.map((r) => r.event_type)).toEqual(['trip_shared', 'ratelimit']);
  });

  it('a shorter retention removes more', async () => {
    await seed();
    await testPool().query(sqlFor('WITH gone', 'app_events', '30'));
    expect(await remaining()).toBe(1);
  });

  it('client_errors is purged by the same statements (migration 0016)', async () => {
    await testPool().query(
      `INSERT INTO client_errors (kind, message, path, created_at) VALUES
         ('error', 'old', '/a', now() - interval '120 days'),
         ('error', 'new', '/b', now())`,
    );
    const yes = await testPool().query(sqlFor('SELECT to_regclass', 'client_errors'));
    expect(Object.values(yes.rows[0])[0]).toBe(true);
    const dry = await testPool().query(sqlFor('SELECT count', 'client_errors', '90'));
    expect(dry.rows[0].count).toBe('1');
    const res = await testPool().query(sqlFor('WITH gone', 'client_errors', '90'));
    expect(res.rows[0].count).toBe('1');
    const { rows } = await testPool().query('SELECT message FROM client_errors');
    expect(rows).toEqual([{ message: 'new' }]);
  });
});
