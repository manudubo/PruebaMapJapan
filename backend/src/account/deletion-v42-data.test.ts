import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';
import { closeDbPools, getDb } from '../db';
import {
  closeTestPool,
  insertDestination,
  insertTrip,
  insertUser,
  resetDb,
  testDatabaseUrl,
  testPool,
} from '../test-utils/db';
import { installFakeKeycloak, kcId, type FakeKeycloak } from '../test-utils/fake-keycloak';
import { deleteAccount, purgeFinishedTombstones, setDeletionLedger } from './deletion';
import { acceptTransfer } from '../db/queries/transfers';

// ACC-01 x the v4.2 tables: deleting an account must reach transits, the budget tables, collaborators and
// the calendar feed, both for the owner (their trips) and for a collaborator (their memberships), and must
// leave everybody else's rows alone. Real Postgres, fake Keycloak.

let kc: FakeKeycloak;
const db = () => getDb(testDatabaseUrl(), 'pg');

beforeEach(async () => {
  await resetDb();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  kc = installFakeKeycloak();
  setDeletionLedger({ async record() {} });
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

async function count(table: string, where = 'true'): Promise<number> {
  const { rows } = await testPool().query(`SELECT count(*)::int AS n FROM ${table} WHERE ${where}`);
  return rows[0].n as number;
}

async function person(label: string) {
  const sub = kcId();
  kc.add(sub);
  const user = await insertUser({ keycloak_id: sub, email: `${label}@example.com`, name: label, email_verified_at: new Date() });
  return { user, sub };
}

/** A trip with a transit, a budget (base currency, a rate, an expense) and a calendar feed. */
async function richTrip(ownerId: number, feedToken: string) {
  const trip = await insertTrip(ownerId);
  const a = await insertDestination(trip.id);
  const b = await insertDestination(trip.id);
  const { rows: legs } = await testPool().query(
    `INSERT INTO transits (trip_id, from_destination_id, to_destination_id, mode, price_minor, price_currency)
     VALUES ($1, $2, $3, 'train', 1450000, 'JPY') RETURNING id`,
    [trip.id, a.id, b.id],
  );
  await testPool().query(`INSERT INTO trip_budgets (trip_id, base_currency) VALUES ($1, 'EUR')`, [trip.id]);
  await testPool().query(`INSERT INTO trip_fx_rates (trip_id, currency, rate_e8, as_of) VALUES ($1, 'JPY', 610000, '2026-01-01')`, [trip.id]);
  await testPool().query(
    `INSERT INTO trip_expenses (trip_id, kind, category, description, amount_minor, currency, transit_id) VALUES ($1, 'actual', 'food', 'x', 1500, 'JPY', $2)`,
    [trip.id, legs[0].id],
  );
  await testPool().query(`INSERT INTO trip_calendar_feeds (trip_id, token) VALUES ($1, $2)`, [trip.id, feedToken]);
  return trip;
}

async function member(tripId: number, userId: number, invitedBy: number, status = 'accepted') {
  await testPool().query(
    `INSERT INTO trip_collaborators (trip_id, user_id, role, status, invited_by) VALUES ($1, $2, 'editor', $3, $4)`,
    [tripId, userId, status, invitedBy],
  );
}

const V42 = ['transits', 'trip_budgets', 'trip_fx_rates', 'trip_expenses', 'trip_calendar_feeds', 'trip_collaborators'];

describe('deleting an owner: every v4.2 table of their trips goes, other owners keep theirs', () => {
  it('removes transits, budget, rates, expenses, calendar feed and collaborators of the owner trips', async () => {
    const owner = await person('owner');
    const other = await person('other');
    const guest = await person('guest');
    const pending = await person('pending');

    const mine = await richTrip(owner.user.id, 'A'.repeat(43));
    await member(mine.id, guest.user.id, owner.user.id);
    await member(mine.id, pending.user.id, owner.user.id, 'pending');
    const theirs = await richTrip(other.user.id, 'B'.repeat(43));
    await member(theirs.id, guest.user.id, other.user.id);

    expect(await deleteAccount(kc.env, db(), owner.user.id)).toBe('deleted');

    for (const t of V42) expect(await count(t, `trip_id = ${mine.id}`), t).toBe(0);
    expect(await count('trips', `id = ${mine.id}`)).toBe(0);

    // The other owner's trip and everything on it is whole, including the guest's membership there.
    for (const t of V42) expect(await count(t, `trip_id = ${theirs.id}`), t).toBe(1);
    // The guests are accounts of their own: untouched.
    expect(await count('users', `id IN (${guest.user.id}, ${pending.user.id}) AND deletion_state IS NULL`)).toBe(2);
    expect(kc.users.has(guest.sub)).toBe(true);
  });
});

describe('deleting a collaborator: their memberships and invitations go, the owner trip stays whole', () => {
  it('removes the accepted and the pending rows of that person only', async () => {
    const owner = await person('owner');
    const guest = await person('guest');
    const peer = await person('peer');

    const t1 = await richTrip(owner.user.id, 'C'.repeat(43));
    const t2 = await richTrip(owner.user.id, 'D'.repeat(43));
    await member(t1.id, guest.user.id, owner.user.id);
    await member(t2.id, guest.user.id, owner.user.id, 'pending');
    await member(t1.id, peer.user.id, owner.user.id);

    expect(await deleteAccount(kc.env, db(), guest.user.id)).toBe('deleted');

    expect(await count('trip_collaborators', `user_id = ${guest.user.id}`)).toBe(0);
    // The peer's membership and every other row of the owner survive.
    expect(await count('trip_collaborators', `user_id = ${peer.user.id}`)).toBe(1);
    for (const t of V42.filter((x) => x !== 'trip_collaborators')) expect(await count(t), t).toBe(2);
    expect(await count('trips', `user_id = ${owner.user.id}`)).toBe(2);
    expect(await count('users', `id = ${owner.user.id} AND deletion_state IS NULL`)).toBe(1);
  });

  it('does not remove the owner trip or its calendar feed when the collaborator is the only member', async () => {
    const owner = await person('owner');
    const guest = await person('guest');
    const t = await richTrip(owner.user.id, 'E'.repeat(43));
    await member(t.id, guest.user.id, owner.user.id);
    await deleteAccount(kc.env, db(), guest.user.id);
    expect(await count('trips', `id = ${t.id}`)).toBe(1);
    expect(await count('trip_calendar_feeds', `trip_id = ${t.id}`)).toBe(1);
    expect(await count('trip_collaborators', `trip_id = ${t.id}`)).toBe(0);
  });
});

describe('deleting an account removes its invitation blocks, set by it or against it (COLLAB-02)', () => {
  it('deletes the blocks of the person and the blocks other people hold against them; unrelated blocks stay', async () => {
    const gone = await person('gone');
    const a = await person('a');
    const b = await person('b');
    await testPool().query(`INSERT INTO invitation_blocks (user_id, blocked_user_id) VALUES ($1, $2), ($3, $1), ($2, $4)`, [gone.user.id, a.user.id, b.user.id, b.user.id]);
    await testPool().query(`UPDATE users SET block_all_invitations = true WHERE id = $1`, [gone.user.id]);

    expect(await deleteAccount(kc.env, db(), gone.user.id)).toBe('deleted');

    expect(await count('invitation_blocks', `user_id = ${gone.user.id} OR blocked_user_id = ${gone.user.id}`)).toBe(0);
    expect(await count('invitation_blocks')).toBe(1);
    expect(await count('users', `id = ${gone.user.id} AND block_all_invitations`)).toBe(0);
  });
});

describe('deleting an account after ownership moved (COLLAB-02, ACC-01)', () => {
  const offerTo = (tripId: number, from: number, to: number) =>
    testPool().query(`INSERT INTO trip_transfers (trip_id, from_user_id, to_user_id, expires_at) VALUES ($1, $2, $3, now() + interval '1 day')`, [tripId, from, to]);

  it('a transferred trip survives the former owner being deleted, with its members, even after the tombstone is purged', async () => {
    const former = await person('former');
    const next = await person('next');
    const peer = await person('peer');
    const trip = await richTrip(former.user.id, 'G'.repeat(43));
    await member(trip.id, next.user.id, former.user.id);
    await member(trip.id, peer.user.id, former.user.id); // invited_by the former owner: must not follow them out
    await offerTo(trip.id, former.user.id, next.user.id);
    expect(await acceptTransfer(db(), trip.id, next.user.id)).toBe(true);

    expect(await deleteAccount(kc.env, db(), former.user.id)).toBe('deleted');

    expect(await count('trips', `id = ${trip.id} AND user_id = ${next.user.id}`)).toBe(1);
    expect(await count('trip_collaborators', `trip_id = ${trip.id} AND user_id = ${former.user.id}`)).toBe(0);
    expect(await count('trip_collaborators', `trip_id = ${trip.id} AND user_id = ${peer.user.id}`)).toBe(1);
    // The budget, transit and destinations went with the trip's owner, not with the former one.
    for (const t of ['transits', 'trip_budgets', 'trip_fx_rates', 'trip_expenses']) expect(await count(t, `trip_id = ${trip.id}`), t).toBe(1);

    // An hour later the placeholder row is purged; `invited_by` cascades from it, and the member must still be there.
    expect(await purgeFinishedTombstones(db(), new Date(Date.now() + 2 * 60 * 60 * 1000))).toBe(1);
    expect(await count('trip_collaborators', `trip_id = ${trip.id} AND user_id = ${peer.user.id}`)).toBe(1);
    expect(await count('trips', `id = ${trip.id}`)).toBe(1);
  });

  it('the new owner deleting their account deletes the trip, as for any owner', async () => {
    const former = await person('former');
    const next = await person('next');
    const trip = await richTrip(former.user.id, 'H'.repeat(43));
    await member(trip.id, next.user.id, former.user.id);
    await offerTo(trip.id, former.user.id, next.user.id);
    await acceptTransfer(db(), trip.id, next.user.id);

    expect(await deleteAccount(kc.env, db(), next.user.id)).toBe('deleted');

    expect(await count('trips', `id = ${trip.id}`)).toBe(0);
    expect(await count('trip_collaborators', `trip_id = ${trip.id}`)).toBe(0);
    expect(await count('users', `id = ${former.user.id} AND deletion_state IS NULL`)).toBe(1);
  });

  it('removes the ownership offers made by or to the deleted person; an offer between two others stays', async () => {
    const owner = await person('owner');
    const recipient = await person('recipient');
    const other = await person('other');
    const outsider = await person('outsider');
    const a = await richTrip(owner.user.id, 'I'.repeat(43));
    const b = await richTrip(other.user.id, 'J'.repeat(43));
    const c = await richTrip(other.user.id, 'K'.repeat(43));
    await member(a.id, recipient.user.id, owner.user.id);
    await member(b.id, recipient.user.id, other.user.id);
    await member(c.id, outsider.user.id, other.user.id);
    await offerTo(a.id, owner.user.id, recipient.user.id);
    await offerTo(b.id, other.user.id, recipient.user.id);
    await offerTo(c.id, other.user.id, outsider.user.id);

    expect(await deleteAccount(kc.env, db(), recipient.user.id)).toBe('deleted');

    expect(await count('trip_transfers', `to_user_id = ${recipient.user.id}`)).toBe(0);
    expect(await count('trip_transfers')).toBe(1);
    expect(await count('trips', `id IN (${a.id}, ${b.id}, ${c.id})`)).toBe(3);
    expect(await deleteAccount(kc.env, db(), owner.user.id)).toBe('deleted');
    expect(await count('trip_transfers', `from_user_id = ${owner.user.id}`)).toBe(0);
  });
});
