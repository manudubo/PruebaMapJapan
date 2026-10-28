import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeDbPools } from '../db';
import { setDeletionLedger } from '../account/deletion';
import { closeTestPool, insertTrip, insertUser, resetDb, testDatabaseUrl, testPool } from '../test-utils/db';
import { installFakeKeycloak, kcId, type FakeKeycloak } from '../test-utils/fake-keycloak';
import { installDeletionLedger, runSweepAccounts, startAccountSweeper } from './account-sweep';
import { loadServerConfig, type RawEnv } from './config';

let kc: FakeKeycloak;
let dir: string;
let io: { out: string[]; err: string[] };
const sink = () => ({ out: (l: string) => io.out.push(l), err: (l: string) => io.err.push(l) });

function rawEnv(extra: RawEnv = {}): RawEnv {
  return {
    ENVIRONMENT: 'production',
    DATABASE_URL: testDatabaseUrl(),
    DB_DRIVER: 'pg',
    KEYCLOAK_URL: 'https://box.example.ts.net/auth',
    KEYCLOAK_REALM: 'japan-trip',
    VALID_AUDIENCES: 'japan-trip-frontend',
    OTP_SECRET: 'x'.repeat(64),
    EMAIL_PROVIDER: 'resend',
    RESEND_API_KEY: 're_123',
    EMAIL_FROM: 'TravelMap <login@example.com>',
    ALLOWED_ORIGINS: 'https://manudubo.github.io',
    NOMINATIM_CONTACT: 'owner@example.com',
    KEYCLOAK_ADMIN_URL: 'https://box.example.ts.net/auth',
    KEYCLOAK_RECOVERY_CLIENT_SECRET: 's'.repeat(32),
    DELETION_LEDGER_PATH: path.join(dir, 'deleted-subs.log'),
    ...extra,
  };
}

beforeEach(async () => {
  await resetDb();
  dir = mkdtempSync(path.join(os.tmpdir(), 'sweep-'));
  io = { out: [], err: [] };
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  kc = installFakeKeycloak({ KEYCLOAK_URL: 'https://box.example.ts.net/auth' });
});
afterEach(() => {
  setDeletionLedger(null);
  kc.uninstall();
  vi.useRealTimers();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});
afterAll(async () => {
  await closeDbPools();
  await closeTestPool();
});

async function orphan() {
  const user = await insertUser({ keycloak_id: kcId() });
  await insertTrip(user.id);
  return user;
}
async function live() {
  const sub = kcId();
  kc.add(sub);
  const user = await insertUser({ keycloak_id: sub });
  await insertTrip(user.id);
  return user;
}
const trips = async () => (await testPool().query('SELECT count(*)::int AS n FROM trips')).rows[0].n as number;

describe('installDeletionLedger', () => {
  it('installs the file ledger only when a path is configured', async () => {
    expect(installDeletionLedger({ deletionLedgerPath: null })).toBe(false);
    const file = path.join(dir, 'l.log');
    expect(installDeletionLedger({ deletionLedgerPath: file })).toBe(true);
    // Through the real deletion path, the id lands in that file.
    const u = await insertUser({ keycloak_id: kcId() });
    const { deleteAccount } = await import('../account/deletion');
    const { getDb } = await import('../db');
    expect(await deleteAccount(kc.env, getDb(testDatabaseUrl(), 'pg'), u.id)).toBe('deleted');
    expect(readFileSync(file, 'utf8')).toContain(u.keycloak_id);
  });
});

describe('runSweepAccounts (the operator command)', () => {
  it('is a dry run by default: counts, nothing erased, nothing asked of Keycloak to change', async () => {
    await live();
    await orphan();
    const code = await runSweepAccounts([], rawEnv(), sink());
    expect(code).toBe(0);
    expect(io.out.join('\n')).toContain('1 of 2');
    expect(io.out.join('\n')).toContain('dry run');
    expect(await trips()).toBe(2);
    expect(kc.count('delete')).toBe(0);
  });

  it('--apply erases the orphan and writes the ledger line', async () => {
    await live();
    const gone = await orphan();
    const code = await runSweepAccounts(['--apply'], rawEnv(), sink());
    expect(code).toBe(0);
    expect(io.out.join('\n')).toContain('1 erased');
    expect(await trips()).toBe(1);
    expect(readFileSync(path.join(dir, 'deleted-subs.log'), 'utf8')).toContain(gone.keycloak_id);
  });

  it('prints counts only: no e-mail, name or Keycloak id of anybody', async () => {
    const gone = await insertUser({ keycloak_id: kcId(), email: 'secret.person@example.com', name: 'Secret Person' });
    await live();
    await runSweepAccounts(['--apply'], rawEnv(), sink());
    const text = io.out.join('\n') + io.err.join('\n');
    expect(text).not.toContain('secret.person');
    expect(text).not.toContain('Secret Person');
    expect(text).not.toContain(gone.keycloak_id);
  });

  it('exit 1 and nothing erased when the sweep aborts (more orphans than --max)', async () => {
    await live();
    await orphan();
    await orphan();
    const code = await runSweepAccounts(['--apply', '--max', '1'], rawEnv(), sink());
    expect(code).toBe(1);
    expect(io.err.join('\n')).toContain('ABORTED (too_many');
    expect(await trips()).toBe(3);
  });

  it.each([[['--apply', '--max']], [['--max', 'many']], [['--delete-everything']]])('exit 2 for bad arguments %j', async (argv) => {
    expect(await runSweepAccounts(argv, rawEnv(), sink())).toBe(2);
    expect(io.err.join('\n')).toContain('usage:');
  });

  it('exit 1 with the list of configuration problems when the environment is broken', async () => {
    expect(await runSweepAccounts([], rawEnv({ DATABASE_URL: '' }), sink())).toBe(1);
    expect(io.err.join('\n')).toContain('DATABASE_URL is not set');
  });

  it('production without a ledger path: the orphan sweep refuses (exit 1), nothing erased', async () => {
    await live();
    await orphan();
    const code = await runSweepAccounts(['--apply'], rawEnv({ DELETION_LEDGER_PATH: '' }), sink());
    expect(code).toBe(1);
    expect(io.err.join('\n')).toContain('not_configured');
    expect(await trips()).toBe(2);
  });
});

describe('startAccountSweeper (the timer)', () => {
  it('does nothing when the interval is 0', () => {
    const timers = { setTimeout: vi.fn(), clearTimeout: vi.fn() };
    const config = loadServerConfig(rawEnv({ ACCOUNT_SWEEP_INTERVAL_MIN: '0' }));
    startAccountSweeper(config, timers as never)();
    expect(timers.setTimeout).not.toHaveBeenCalled();
  });

  it('runs a pass after a minute, again every interval, never erases an orphan, and stops when asked', async () => {
    vi.useFakeTimers();
    await live();
    await orphan();
    installDeletionLedger({ deletionLedgerPath: path.join(dir, 'deleted-subs.log') });
    const config = loadServerConfig(rawEnv({ ACCOUNT_SWEEP_INTERVAL_MIN: '15' }));
    const stop = startAccountSweeper(config);

    // A half-done deletion that is due.
    const half = await insertUser({ keycloak_id: kcId() });
    kc.add(half.keycloak_id);
    await testPool().query(
      `UPDATE users SET deletion_state = 'deleting', deletion_requested_at = now() - interval '1 hour' WHERE id = $1`,
      [half.id],
    );

    await vi.advanceTimersByTimeAsync(59_000);
    expect(kc.count('disable')).toBe(0);
    await vi.advanceTimersByTimeAsync(2_000);
    await vi.waitFor(async () => {
      const { rows } = await testPool().query('SELECT deletion_state FROM users WHERE id = $1', [half.id]);
      expect(rows[0].deletion_state).toBe('deleted');
    });
    // The orphan (no Keycloak user) is NOT touched by the timer: that is the operator's call.
    expect(await trips()).toBe(2);

    stop();
    const calls = kc.calls.length;
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(kc.calls.length).toBe(calls);
  });
});
