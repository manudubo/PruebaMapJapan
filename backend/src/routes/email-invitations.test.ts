import { describe, it, expect, beforeEach, afterAll, afterEach, vi } from 'vitest';

vi.mock('../middleware/auth', () => import('../test-utils/fake-auth'));
vi.mock('../auth/otp-email', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../auth/otp-email')>()),
  deliverEmail: vi.fn(async () => {}),
}));

import { closeDbPools, getDb, markEmailVerified } from '../db';
import { call } from '../test-utils/app';
import { deliverEmail } from '../auth/otp-email';
import { eraseAccountData, fenceAccount } from '../account/deletion';
import { __settleCollabNoticesForTests } from '../auth/collab-notice';
import { __setRateLimitingEnabledForTests } from '../middleware/rate-limit';
import { closeTestPool, insertTrip, insertUser, resetDb, testDatabaseUrl, testPool } from '../test-utils/db';

const db = () => getDb(testDatabaseUrl(), 'pg');

// V4-10: an invitation to an address with no verified account is kept and becomes a normal pending invitation when
// that address is first proven. The app never writes to the address in the meantime.
beforeEach(async () => {
  await resetDb();
  vi.mocked(deliverEmail).mockClear();
});
afterEach(() => __setRateLimitingEnabledForTests(false));
afterAll(async () => {
  await closeDbPools();
  await closeTestPool();
});

const invite = (tripId: number, email: string, role = 'viewer') =>
  call('POST', `/api/trips/${tripId}/collaborators`, { sub: 'owner', body: { email, role } });
const q = async (sql: string) => (await testPool().query(sql)).rows;

async function setup() {
  const owner = await insertUser({ keycloak_id: 'owner', email: 'owner@example.com', name: 'owner', email_verified_at: new Date() });
  const trip = await insertTrip(owner.id);
  return { owner, trip };
}

describe('invitations to addresses without a verified account (V4-10)', () => {
  it('keeps the invitation, answers like any other address and writes to nobody', async () => {
    const { trip } = await setup();
    const res = await invite(trip.id, '  Friend@Example.com ', 'editor');
    expect(res.status).toBe(202);
    await __settleCollabNoticesForTests();
    expect(await q('SELECT * FROM trip_collaborators')).toHaveLength(0);
    expect(await q('SELECT email, role FROM pending_email_invitations')).toEqual([{ email: 'friend@example.com', role: 'editor' }]);
    expect(deliverEmail).not.toHaveBeenCalled();
  });

  it('becomes a pending invitation of the account at the first proof of the address, with the role and inviter kept', async () => {
    const { owner, trip } = await setup();
    await invite(trip.id, 'friend@example.com', 'editor');
    const friend = await insertUser({ keycloak_id: 'friend', email: 'friend@example.com', name: 'friend', email_verified_at: null });
    // Before the proof: nothing to answer.
    expect((await call('GET', '/api/trips/invitations', { sub: 'friend' })).body['data']).toEqual([]);
    await markEmailVerified(db(), friend.id);
    const rows = await q('SELECT user_id, role, status, invited_by FROM trip_collaborators');
    expect(rows).toEqual([{ user_id: friend.id, role: 'editor', status: 'pending', invited_by: owner.id }]);
    expect(await q('SELECT 1 FROM pending_email_invitations')).toHaveLength(0);
    const mine = (await call('GET', '/api/trips/invitations', { sub: 'friend' })).body['data'] as unknown[];
    expect(mine).toHaveLength(1);
  });

  it('an expired stored invitation never becomes anything, and a second proof changes nothing', async () => {
    const { trip } = await setup();
    await invite(trip.id, 'friend@example.com');
    await testPool().query("UPDATE pending_email_invitations SET expires_at = now() - interval '1 day'");
    const friend = await insertUser({ keycloak_id: 'friend', email: 'friend@example.com', name: 'friend', email_verified_at: null });
    await markEmailVerified(db(), friend.id);
    expect(await q('SELECT * FROM trip_collaborators')).toHaveLength(0);
    expect(await q('SELECT * FROM pending_email_invitations')).toHaveLength(0);
  });

  it('respects "stop inviting me", from everybody and from this owner', async () => {
    const { owner, trip } = await setup();
    const trip2 = await insertTrip(owner.id);
    await invite(trip.id, 'a@example.com');
    await invite(trip2.id, 'b@example.com');
    const a = await insertUser({ keycloak_id: 'a', email: 'a@example.com', name: 'a', email_verified_at: null });
    const b = await insertUser({ keycloak_id: 'b', email: 'b@example.com', name: 'b', email_verified_at: null });
    await testPool().query('UPDATE users SET block_all_invitations = true WHERE id = $1', [a.id]);
    await testPool().query('INSERT INTO invitation_blocks (user_id, blocked_user_id) VALUES ($1, $2)', [b.id, owner.id]);
    const conn = db();
    await markEmailVerified(conn, a.id);
    await markEmailVerified(conn, b.id);
    expect(await q('SELECT * FROM trip_collaborators')).toHaveLength(0);
    expect(await q('SELECT * FROM pending_email_invitations')).toHaveLength(0);
  });

  it('is not turned into a member when the owner no longer owns the trip', async () => {
    const { trip } = await setup();
    const other = await insertUser({ keycloak_id: 'other', email: 'other@example.com', name: 'other', email_verified_at: new Date() });
    await invite(trip.id, 'friend@example.com');
    await testPool().query('UPDATE trips SET user_id = $1 WHERE id = $2', [other.id, trip.id]);
    const friend = await insertUser({ keycloak_id: 'friend', email: 'friend@example.com', name: 'friend', email_verified_at: null });
    await markEmailVerified(db(), friend.id);
    expect(await q('SELECT * FROM trip_collaborators')).toHaveLength(0);
  });

  it('counts toward the per-owner ceiling of 20, so inviting people who have not signed up is not a way around it', async () => {
    const { trip } = await setup();
    for (let i = 0; i < 20; i++) expect((await invite(trip.id, `p${i}@example.com`)).status).toBe(i < 10 ? 202 : 409);
    expect(await q('SELECT * FROM pending_email_invitations')).toHaveLength(10);
  });

  it('a repeated invitation renews, never duplicates', async () => {
    const { trip } = await setup();
    await invite(trip.id, 'friend@example.com', 'viewer');
    await invite(trip.id, 'friend@example.com', 'editor');
    expect(await q('SELECT role FROM pending_email_invitations')).toEqual([{ role: 'viewer' }]);
  });

  it('a verified account that exists keeps the ordinary path: a row, no stored invitation', async () => {
    const { trip } = await setup();
    await insertUser({ keycloak_id: 'guest', email: 'guest@example.com', name: 'guest', email_verified_at: new Date() });
    await invite(trip.id, 'guest@example.com');
    expect(await q('SELECT * FROM trip_collaborators')).toHaveLength(1);
    expect(await q('SELECT * FROM pending_email_invitations')).toHaveLength(0);
  });

  it('account deletion erases the stored invitations that name the address and the ones the person sent', async () => {
    const { owner, trip } = await setup();
    await invite(trip.id, 'friend@example.com');
    const friend = await insertUser({ keycloak_id: 'friend', email: 'friend@example.com', name: 'friend', email_verified_at: null });
    const fenced = await fenceAccount(db(), friend.id);
    await eraseAccountData({}, db(), fenced!);
    expect(await q('SELECT * FROM pending_email_invitations')).toHaveLength(0);

    await invite(trip.id, 'someone@example.com');
    const fencedOwner = await fenceAccount(db(), owner.id);
    await eraseAccountData({}, db(), fencedOwner!);
    expect(await q('SELECT * FROM pending_email_invitations')).toHaveLength(0);
  });
});
