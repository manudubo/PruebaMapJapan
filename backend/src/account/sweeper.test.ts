import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';
import { closeDbPools, getDb } from '../db';
import { closeTestPool, insertTrip, insertUser, resetDb, testDatabaseUrl, testPool } from '../test-utils/db';
import { installFakeKeycloak, kcId, type FakeKeycloak } from '../test-utils/fake-keycloak';
import { fenceAccount, MAX_DELETION_ATTEMPTS, setDeletionLedger, TOMBSTONE_TTL_MS } from './deletion';
import { RESUME_AFTER_MS, resumeDeletions, sweepOrphans } from './sweeper';

// ACC-01 sweeper: finishes half-done deletions on its own, and finds the rows of accounts deleted by hand in
// Keycloak only when asked, failing closed.

let kc: FakeKeycloak;
let ledger: string[];
const db = () => getDb(testDatabaseUrl(), 'pg');

beforeEach(async () => {
  await resetDb();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  kc = installFakeKeycloak();
  ledger = [];
  setDeletionLedger({ record: async (sub) => void (ledger.includes(sub) || ledger.push(sub)) });
});
afterEach(() => {
  setDeletionLedger(null);
  kc.uninstall();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await closeDbPools();
  await closeTestPool();
});

async function person(opts: { inKeycloak?: boolean; email?: string } = {}) {
  const sub = kcId();
  if (opts.inKeycloak !== false) kc.add(sub);
  const user = await insertUser({ keycloak_id: sub, ...(opts.email ? { email: opts.email } : {}) });
  await insertTrip(user.id);
  return { sub, user };
}

async function stateOf(id: number): Promise<string | null | 'absent'> {
  const { rows } = await testPool().query('SELECT deletion_state FROM users WHERE id = $1', [id]);
  return rows.length === 0 ? 'absent' : (rows[0].deletion_state as string | null);
}

/** Pretend the request was accepted `ms` ago. */
async function ageRequest(id: number, ms: number) {
  await testPool().query(`UPDATE users SET deletion_requested_at = now() - ($2 || ' milliseconds')::interval WHERE id = $1`, [id, String(ms)]);
}

describe('resumeDeletions', () => {
  it('expires abandoned recovery personal data on the timer, bounded per pass and respecting dry run', async () => {
    await testPool().query(`INSERT INTO pending_recovery (email, keycloak_id, code_hash, expires_at)
      SELECT 'old-' || n || '@example.test', 'subject-' || n, 'hash', now() - interval '2 days'
      FROM generate_series(1, 101) AS n`);
    await testPool().query(`INSERT INTO pending_recovery (email, keycloak_id, code_hash, expires_at)
      VALUES ('current@example.test', 'subject-current', 'hash', now() + interval '10 minutes')`);
    await resumeDeletions(kc.env, db(), { apply: false });
    expect((await testPool().query('SELECT count(*)::int AS n FROM pending_recovery')).rows[0].n).toBe(102);
    await resumeDeletions(kc.env, db());
    expect((await testPool().query('SELECT count(*)::int AS n FROM pending_recovery')).rows[0].n).toBe(2);
    await resumeDeletions(kc.env, db());
    expect((await testPool().query('SELECT email FROM pending_recovery')).rows).toEqual([{ email: 'current@example.test' }]);
  });

  it('finishes a deletion that was accepted and left half way, once it is older than the grace the request itself gets', async () => {
    const a = await person();
    kc.fail('disable', '503');
    await fenceAccount(db(), a.user.id);
    await ageRequest(a.user.id, RESUME_AFTER_MS + 1000);
    kc.heal();

    const result = await resumeDeletions(kc.env, db());
    expect(result).toMatchObject({ found: 1, finished: 1, stillPending: 0, stuck: 0 });
    expect(await stateOf(a.user.id)).toBe('deleted');
    expect(kc.users.has(a.sub)).toBe(false);
    expect(ledger).toEqual([a.sub]);
    expect((await testPool().query('SELECT count(*)::int AS n FROM trips')).rows[0].n).toBe(0);
  });

  it('leaves alone a request that is still young (its own request is probably running)', async () => {
    const a = await person();
    await fenceAccount(db(), a.user.id);
    const result = await resumeDeletions(kc.env, db());
    expect(result.found).toBe(0);
    expect(await stateOf(a.user.id)).toBe('deleting');
    expect(kc.calls).toEqual([]);
  });

  it('never touches an ordinary account, however old', async () => {
    const a = await person();
    await testPool().query(`UPDATE users SET created_at = now() - interval '2 years', updated_at = now() - interval '2 years'`);
    const result = await resumeDeletions(kc.env, db());
    expect(result).toMatchObject({ found: 0, finished: 0, purged: 0 });
    expect(await stateOf(a.user.id)).toBeNull();
    expect(kc.calls).toEqual([]);
  });

  it('keeps going while Keycloak is down: counts the attempt, reports pending, finishes on the next pass', async () => {
    const a = await person();
    await fenceAccount(db(), a.user.id);
    await ageRequest(a.user.id, RESUME_AFTER_MS + 1000);
    kc.fail('disable', '503');
    expect(await resumeDeletions(kc.env, db())).toMatchObject({ found: 1, finished: 0, stillPending: 1 });
    expect((await testPool().query('SELECT deletion_attempts FROM users WHERE id = $1', [a.user.id])).rows[0].deletion_attempts).toBe(1);
    kc.heal();
    expect(await resumeDeletions(kc.env, db())).toMatchObject({ found: 1, finished: 1 });
  });

  it(`stops after ${MAX_DELETION_ATTEMPTS} failed attempts and says so (an error line, not a retry storm)`, async () => {
    const a = await person();
    await fenceAccount(db(), a.user.id);
    await ageRequest(a.user.id, RESUME_AFTER_MS + 1000);
    await testPool().query('UPDATE users SET deletion_attempts = $2 WHERE id = $1', [a.user.id, MAX_DELETION_ATTEMPTS]);
    const result = await resumeDeletions(kc.env, db());
    expect(result).toMatchObject({ found: 0, stuck: 1 });
    expect(kc.calls).toEqual([]);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).toContain('account_deletion.stuck');
  });

  it('a dry run (apply: false) reports and changes nothing', async () => {
    const a = await person();
    await fenceAccount(db(), a.user.id);
    await ageRequest(a.user.id, RESUME_AFTER_MS + 1000);
    const result = await resumeDeletions(kc.env, db(), { apply: false });
    expect(result).toMatchObject({ found: 1, finished: 0 });
    expect(await stateOf(a.user.id)).toBe('deleting');
    expect(kc.calls).toEqual([]);
  });

  it('honours the cap per pass', async () => {
    const people = [await person(), await person(), await person()];
    for (const p of people) {
      await fenceAccount(db(), p.user.id);
      await ageRequest(p.user.id, RESUME_AFTER_MS + 1000);
    }
    expect(await resumeDeletions(kc.env, db(), { max: 2 })).toMatchObject({ found: 2, finished: 2 });
    expect(await resumeDeletions(kc.env, db(), { max: 2 })).toMatchObject({ found: 1, finished: 1 });
  });

  it('purges finished placeholder rows only after the retention', async () => {
    const a = await person();
    await fenceAccount(db(), a.user.id);
    await ageRequest(a.user.id, RESUME_AFTER_MS + 1000);
    await resumeDeletions(kc.env, db());
    expect(await stateOf(a.user.id)).toBe('deleted');
    expect((await resumeDeletions(kc.env, db())).purged).toBe(0);
    expect(await stateOf(a.user.id)).toBe('deleted');
    expect((await resumeDeletions(kc.env, db(), { now: new Date(Date.now() + TOMBSTONE_TTL_MS + 60_000) })).purged).toBe(1);
    expect(await stateOf(a.user.id)).toBe('absent');
  });

  it('does nothing at all when this deployment cannot delete safely (no service account)', async () => {
    const a = await person();
    await fenceAccount(db(), a.user.id);
    await ageRequest(a.user.id, RESUME_AFTER_MS + 1000);
    expect(await resumeDeletions({ ...kc.env, KEYCLOAK_RECOVERY_CLIENT_SECRET: '' }, db())).toMatchObject({ found: 0, finished: 0 });
    expect(await stateOf(a.user.id)).toBe('deleting');
  });
});

describe('sweepOrphans: accounts deleted by hand in the Keycloak console', () => {
  it('a dry run lists the rows whose Keycloak user is gone and changes nothing', async () => {
    const live = await person();
    const gone = await person({ inKeycloak: false });
    const result = await sweepOrphans(kc.env, db());
    expect(result).toEqual({ status: 'ok', checked: 2, orphans: 1, erased: 0 });
    expect(await stateOf(gone.user.id)).toBeNull();
    expect(await stateOf(live.user.id)).toBeNull();
    expect(kc.count('delete')).toBe(0);
  });

  it('apply erases the orphan completely, leaves the live account, and records the id', async () => {
    const live = await person();
    const gone = await person({ inKeycloak: false, email: 'old@example.com' });
    const result = await sweepOrphans(kc.env, db(), { apply: true });
    expect(result).toEqual({ status: 'ok', checked: 2, orphans: 1, erased: 1 });
    expect(await stateOf(gone.user.id)).toBe('deleted');
    expect((await testPool().query('SELECT count(*)::int AS n FROM trips WHERE user_id = $1', [gone.user.id])).rows[0].n).toBe(0);
    expect(ledger).toEqual([gone.sub]);
    expect(await stateOf(live.user.id)).toBeNull();
    expect((await testPool().query('SELECT count(*)::int AS n FROM trips WHERE user_id = $1', [live.user.id])).rows[0].n).toBe(1);
    expect(kc.users.has(live.sub)).toBe(true);
  });

  it('a second pass finds nothing (rows already in a deletion are not candidates)', async () => {
    await person();
    await person({ inKeycloak: false });
    await sweepOrphans(kc.env, db(), { apply: true });
    expect(await sweepOrphans(kc.env, db(), { apply: true })).toMatchObject({ status: 'ok', orphans: 0, erased: 0 });
  });

  it('fails closed when Keycloak cannot list its users', async () => {
    const gone = await person({ inKeycloak: false });
    await person();
    kc.fail('list', '503');
    expect(await sweepOrphans(kc.env, db(), { apply: true })).toEqual({ status: 'aborted', reason: 'keycloak_unavailable' });
    expect(await stateOf(gone.user.id)).toBeNull();
  });

  it('fails closed on an EMPTY realm while the app has users (a wrong or wiped Keycloak looks exactly like this)', async () => {
    const a = await person({ inKeycloak: false });
    await person({ inKeycloak: false });
    expect(await sweepOrphans(kc.env, db(), { apply: true })).toEqual({ status: 'aborted', reason: 'empty_realm' });
    expect(await stateOf(a.user.id)).toBeNull();
    expect((await testPool().query('SELECT count(*)::int AS n FROM trips')).rows[0].n).toBe(2);
  });

  it('fails closed when more rows than the cap look orphaned', async () => {
    await person();
    const gone = [await person({ inKeycloak: false }), await person({ inKeycloak: false }), await person({ inKeycloak: false })];
    expect(await sweepOrphans(kc.env, db(), { apply: true, max: 2 })).toEqual({ status: 'aborted', reason: 'too_many', orphans: 3 });
    for (const g of gone) expect(await stateOf(g.user.id)).toBeNull();
    expect(await sweepOrphans(kc.env, db(), { apply: true, max: 3 })).toMatchObject({ status: 'ok', erased: 3 });
  });

  it('asks Keycloak about each candidate again right before erasing it (listed late, or created meanwhile)', async () => {
    await person();
    const late = await person();
    kc.unlisted.add(late.sub); // the listing misses it, the per-id check finds it
    const result = await sweepOrphans(kc.env, db(), { apply: true });
    expect(result).toMatchObject({ status: 'ok', orphans: 1, erased: 0 });
    expect(await stateOf(late.user.id)).toBeNull();
    expect(kc.users.has(late.sub)).toBe(true);
  });

  it('only a Keycloak-shaped id can be judged: rows with another kind of subject are left alone', async () => {
    await person();
    const odd = await insertUser({ keycloak_id: 'legacy-subject' });
    expect(await sweepOrphans(kc.env, db(), { apply: true })).toMatchObject({ status: 'ok', orphans: 0 });
    expect(await stateOf(odd.id)).toBeNull();
  });

  it('refuses to run when this deployment cannot delete safely', async () => {
    await person({ inKeycloak: false });
    expect(await sweepOrphans({ ...kc.env, KEYCLOAK_RECOVERY_CLIENT_SECRET: '' }, db(), { apply: true })).toEqual({ status: 'aborted', reason: 'not_configured' });
  });
});
