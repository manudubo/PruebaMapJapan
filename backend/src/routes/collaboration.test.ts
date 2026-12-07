import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';

vi.mock('../middleware/auth', () => import('../test-utils/fake-auth'));

// Invitations may send a notice e-mail in the background (COLLAB-02): never open a connection from these tests.
vi.mock('../auth/otp-email', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../auth/otp-email')>()),
  deliverEmail: async () => {},
}));

import { closeDbPools } from '../db';
import { call, snapshotDb } from '../test-utils/app';
import { __settleCollabNoticesForTests } from '../auth/collab-notice';
import { __resetRateLimitsForTests, __setRateLimitingEnabledForTests } from '../middleware/rate-limit';
import {
  closeTestPool,
  insertActivity,
  insertDay,
  insertDestination,
  insertTrip,
  insertUser,
  resetDb,
  testPool,
} from '../test-utils/db';

beforeEach(resetDb);
afterEach(() => __setRateLimitingEnabledForTests(false));
afterAll(async () => {
  await closeDbPools();
  await closeTestPool();
});

async function user(sub: string, verified = true) {
  return insertUser({
    keycloak_id: sub,
    email: `${sub}@example.com`,
    name: sub,
    email_verified_at: verified ? new Date() : null,
  });
}

async function setup() {
  const owner = await user('owner');
  const guest = await user('guest');
  await user('stranger');
  const trip = await insertTrip(owner.id);
  const dest = await insertDestination(trip.id);
  const day = await insertDay(dest.id);
  const day2 = await insertDay(dest.id, { date: '2026-03-02' });
  const act = await insertActivity(day.id);
  return { owner, guest, trip, dest, day, day2, act };
}

const invite = (tripId: number, email: string, role = 'viewer', sub = 'owner') =>
  call('POST', `/api/trips/${tripId}/collaborators`, { sub, body: { email, role } });

async function rows(sql = 'SELECT * FROM trip_collaborators ORDER BY id') {
  return (await testPool().query(sql)).rows;
}

async function invitationIdOf(sub: string) {
  const res = await call('GET', '/api/trips/invitations', { sub });
  return (res.body['data'] as { id: number }[])[0]!.id;
}

describe('invitations by e-mail (COLLAB-01)', () => {
  it('registered and unregistered, unverified, duplicate and already-member addresses all get the same answer', async () => {
    const { trip, owner } = await setup();
    await user('unverified', false);
    await user('member');
    await testPool().query(
      `INSERT INTO trip_collaborators (trip_id, user_id, role, status, invited_by)
       SELECT $1, id, 'viewer', 'accepted', $2 FROM users WHERE keycloak_id = 'member'`,
      [trip.id, owner.id],
    );
    await invite(trip.id, 'guest@example.com'); // creates the row; the duplicate below must look the same

    const answers = [];
    for (const email of [
      'guest@example.com', // duplicate
      'GUEST@Example.COM', // case-insensitive duplicate
      'nobody@example.com', // not registered
      'unverified@example.com', // registered, never proved the address
      'member@example.com', // already a member
    ]) {
      answers.push(await invite(trip.id, email));
    }
    for (const a of answers) {
      expect(a.status).toBe(202);
      expect(a.body).toEqual(answers[0]!.body);
    }
    // And a first-time invitation of a registered user is indistinguishable too.
    await user('fresh');
    const first = await invite(trip.id, 'fresh@example.com');
    expect(first.status).toBe(202);
    expect(first.body).toEqual(answers[0]!.body);

    const emails = (await rows(`SELECT u.keycloak_id AS sub FROM trip_collaborators c JOIN users u ON u.id = c.user_id ORDER BY c.id`)).map((r) => r.sub);
    expect(emails).toEqual(['member', 'guest', 'fresh']);
  });

  it('your own address is refused out loud (422 invite_self), in any case, and creates nothing', async () => {
    const { trip } = await setup();
    for (const email of ['owner@example.com', '  OWNER@Example.com ']) {
      const res = await invite(trip.id, email);
      expect(res.status).toBe(422);
      expect(res.body).toMatchObject({ success: false, code: 'invite_self' });
    }
    expect(await rows()).toHaveLength(0);
  });

  it('an account that never signed in has no app row: the invitation creates nothing and answers like any other address (documented, V4-01)', async () => {
    const { trip } = await setup();
    const res = await invite(trip.id, 'never-signed-in@example.com');
    expect(res.status).toBe(202);
    expect(await rows()).toHaveLength(0);
    // After the first signed-in request the row exists, and the same invitation works.
    await user('never-signed-in');
    expect((await invite(trip.id, 'never-signed-in@example.com')).status).toBe(202);
    expect(await rows()).toHaveLength(1);
  });

  it('the trip a collaborator opens names its owner; the owner\'s own copy does not carry it', async () => {
    const { trip, owner } = await setup();
    await testPool().query(
      `INSERT INTO trip_collaborators (trip_id, user_id, role, status, invited_by)
       SELECT $1, id, 'viewer', 'accepted', $2 FROM users WHERE keycloak_id = 'guest'`,
      [trip.id, owner.id],
    );
    const asGuest = await call('GET', `/api/trips/${trip.id}`, { sub: 'guest' });
    expect(asGuest.body['data']).toMatchObject({ role: 'viewer', owner_name: 'owner' });
    const asOwner = await call('GET', `/api/trips/${trip.id}`, { sub: 'owner' });
    expect((asOwner.body['data'] as Record<string, unknown>)['owner_name']).toBeUndefined();
  });

  it('matches the address case-insensitively and ignores surrounding spaces', async () => {
    const { trip } = await setup();
    expect((await invite(trip.id, '  Guest@EXAMPLE.com ')).status).toBe(202);
    expect(await rows()).toHaveLength(1);
  });

  it('a duplicate invitation never changes the existing role or status', async () => {
    const { trip } = await setup();
    await invite(trip.id, 'guest@example.com', 'viewer');
    await invite(trip.id, 'guest@example.com', 'editor');
    expect(await rows()).toMatchObject([{ role: 'viewer', status: 'pending' }]);
  });

  it('rejects a malformed address or an unknown role with 422, which says nothing about accounts', async () => {
    const { trip } = await setup();
    expect((await invite(trip.id, 'not-an-email')).status).toBe(422);
    expect((await invite(trip.id, 'guest@example.com', 'owner')).status).toBe(422);
    expect(await rows()).toHaveLength(0);
  });

  it('caps members plus pending invitations per trip at 10 (409, about the owner list, not the address)', async () => {
    const { trip } = await setup();
    for (let i = 0; i < 10; i++) {
      await user(`u${i}`);
      expect((await invite(trip.id, `u${i}@example.com`)).status).toBe(202);
    }
    const res = await invite(trip.id, 'guest@example.com');
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'collaborator_limit', limit: 'trip_members' });
    // The same 409 for an address with no account: the cap does not depend on the address.
    expect((await invite(trip.id, 'nobody@example.com')).status).toBe(409);
  });

  it('caps pending invitations per owner at 20 across trips', async () => {
    const { owner } = await setup();
    for (let t = 0; t < 3; t++) {
      const trip = await insertTrip(owner.id);
      for (let i = 0; i < 8 && t * 8 + i < 20; i++) {
        const u = await user(`p${t}_${i}`);
        await testPool().query(
          `INSERT INTO trip_collaborators (trip_id, user_id, role, invited_by, expires_at) VALUES ($1, $2, 'viewer', $3, now() + interval '14 days')`,
          [trip.id, u.id, owner.id],
        );
      }
    }
    const trip = await insertTrip(owner.id);
    const res = await invite(trip.id, 'guest@example.com');
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ limit: 'pending_invitations' });
  });

  it('rate limits invitation ATTEMPTS per user, whether or not the addresses exist', async () => {
    const { trip } = await setup();
    __resetRateLimitsForTests();
    __setRateLimitingEnabledForTests(true);
    const statuses: number[] = [];
    // A few distinct addresses, repeated: stored invitations for addresses without an account count toward the
    // ceilings (V4-10), so many DISTINCT ghosts would stop at the 409 before the rate limit.
    for (let i = 0; i < 32; i++) statuses.push((await invite(trip.id, `ghost${i % 4}@example.com`)).status);
    expect(statuses.slice(0, 30).every((s) => s === 202)).toBe(true);
    expect(statuses[30]).toBe(429);
    expect(await rows()).toHaveLength(0);
  });

  it('only the owner can invite: an editor gets 403, a stranger 404', async () => {
    const { trip, guest, owner } = await setup();
    await testPool().query(
      `INSERT INTO trip_collaborators (trip_id, user_id, role, status, invited_by) VALUES ($1, $2, 'editor', 'accepted', $3)`,
      [trip.id, guest.id, owner.id],
    );
    expect((await invite(trip.id, 'x@example.com', 'viewer', 'guest')).status).toBe(403);
    expect((await invite(trip.id, 'x@example.com', 'viewer', 'stranger')).status).toBe(404);
  });
});

describe('accept, decline, leave, change role, remove (COLLAB-01)', () => {
  it('a pending invitee sees the invitation but not the trip; accepting grants the role', async () => {
    const { trip } = await setup();
    await invite(trip.id, 'guest@example.com', 'editor');

    const inv = await call('GET', '/api/trips/invitations', { sub: 'guest' });
    expect(inv.body['data']).toMatchObject([{ trip_id: trip.id, role: 'editor', invited_by_name: 'owner' }]);
    expect(JSON.stringify(inv.body)).not.toContain('owner@example.com');
    expect((await call('GET', `/api/trips/${trip.id}`, { sub: 'guest' })).status).toBe(404);
    expect((await call('GET', '/api/trips/shared', { sub: 'guest' })).body['data']).toEqual([]);

    const id = await invitationIdOf('guest');
    const accepted = await call('POST', `/api/trips/invitations/${id}/accept`, { sub: 'guest' });
    expect(accepted.status).toBe(200);
    expect((await call('GET', `/api/trips/${trip.id}`, { sub: 'guest' })).status).toBe(200);
    expect((await call('GET', '/api/trips/invitations', { sub: 'guest' })).body['data']).toEqual([]);
    // Shared with me is distinct from my own trips.
    expect(((await call('GET', '/api/trips/shared', { sub: 'guest' })).body['data'] as { id: number; role: string; owner_name: string; public_slug: unknown }[])).toMatchObject([
      { id: trip.id, role: 'editor', owner_name: 'owner', public_slug: null },
    ]);
    expect((await call('GET', '/api/trips', { sub: 'guest' })).body['data']).toEqual([]);
    expect(((await call('GET', '/api/trips', { sub: 'owner' })).body['data'] as unknown[])).toHaveLength(1);
  });

  it("nobody can answer someone else's invitation, and an answered one cannot be answered again", async () => {
    const { trip } = await setup();
    await invite(trip.id, 'guest@example.com');
    const id = await invitationIdOf('guest');
    for (const sub of ['stranger', 'owner']) {
      expect((await call('POST', `/api/trips/invitations/${id}/accept`, { sub })).status).toBe(404);
      expect((await call('POST', `/api/trips/invitations/${id}/decline`, { sub })).status).toBe(404);
    }
    expect(await rows()).toMatchObject([{ status: 'pending' }]);
    expect((await call('POST', `/api/trips/invitations/${id}/accept`, { sub: 'guest' })).status).toBe(200);
    expect((await call('POST', `/api/trips/invitations/${id}/accept`, { sub: 'guest' })).status).toBe(404);
    expect((await call('POST', `/api/trips/invitations/${id}/decline`, { sub: 'guest' })).status).toBe(404);
    expect(await rows()).toMatchObject([{ status: 'accepted' }]);
  });

  it('declining deletes the row and leaves no access', async () => {
    const { trip } = await setup();
    await invite(trip.id, 'guest@example.com');
    const id = await invitationIdOf('guest');
    expect((await call('POST', `/api/trips/invitations/${id}/decline`, { sub: 'guest' })).status).toBe(200);
    expect(await rows()).toHaveLength(0);
    expect((await call('GET', `/api/trips/${trip.id}`, { sub: 'guest' })).status).toBe(404);
  });

  it('a member leaves; afterwards the trip is a 404 for them; the owner cannot leave; a pending invitee cannot "leave"', async () => {
    const { trip } = await setup();
    await invite(trip.id, 'guest@example.com');
    expect((await call('DELETE', `/api/trips/${trip.id}/membership`, { sub: 'guest' })).status).toBe(404);
    await call('POST', `/api/trips/invitations/${await invitationIdOf('guest')}/accept`, { sub: 'guest' });
    expect((await call('DELETE', `/api/trips/${trip.id}/membership`, { sub: 'stranger' })).status).toBe(404);
    expect((await call('DELETE', `/api/trips/${trip.id}/membership`, { sub: 'owner' })).status).toBe(403);
    expect((await call('DELETE', `/api/trips/${trip.id}/membership`, { sub: 'guest' })).status).toBe(200);
    expect(await rows()).toHaveLength(0);
    expect((await call('GET', `/api/trips/${trip.id}`, { sub: 'guest' })).status).toBe(404);
    expect(((await call('GET', `/api/trips/${trip.id}`, { sub: 'owner' })).status)).toBe(200);
  });

  it('changing the role takes effect at once in both directions', async () => {
    const { trip, dest } = await setup();
    await invite(trip.id, 'guest@example.com', 'viewer');
    await call('POST', `/api/trips/invitations/${await invitationIdOf('guest')}/accept`, { sub: 'guest' });
    const [row] = await rows();
    const add = () => call('POST', `/api/trips/${trip.id}/destinations/${dest.id}/days`, { sub: 'guest', body: { date: '2026-04-01' } });

    expect((await add()).status).toBe(403);
    const up = await call('PATCH', `/api/trips/${trip.id}/collaborators/${row.id}`, { sub: 'owner', body: { role: 'editor' } });
    expect(up.status).toBe(200);
    expect((await add()).status).toBe(201);
    await call('PATCH', `/api/trips/${trip.id}/collaborators/${row.id}`, { sub: 'owner', body: { role: 'viewer' } });
    expect((await add()).status).toBe(403);
  });

  it('removing a collaborator, or withdrawing an invitation, ends access; ids of another trip change nothing', async () => {
    const { trip, owner, guest } = await setup();
    const other = await insertTrip(owner.id);
    await invite(trip.id, 'guest@example.com');
    await call('POST', `/api/trips/invitations/${await invitationIdOf('guest')}/accept`, { sub: 'guest' });
    const [row] = await rows();

    // The row belongs to `trip`, not to `other`.
    expect((await call('DELETE', `/api/trips/${other.id}/collaborators/${row.id}`, { sub: 'owner' })).status).toBe(404);
    expect((await call('PATCH', `/api/trips/${other.id}/collaborators/${row.id}`, { sub: 'owner', body: { role: 'editor' } })).status).toBe(404);
    expect(await rows()).toMatchObject([{ role: 'viewer' }]);
    // A stranger cannot remove anyone.
    expect((await call('DELETE', `/api/trips/${trip.id}/collaborators/${row.id}`, { sub: 'stranger' })).status).toBe(404);
    // A collaborator cannot remove themselves through the owner route.
    expect((await call('DELETE', `/api/trips/${trip.id}/collaborators/${row.id}`, { sub: 'guest' })).status).toBe(403);

    expect((await call('DELETE', `/api/trips/${trip.id}/collaborators/${row.id}`, { sub: 'owner' })).status).toBe(200);
    expect((await call('GET', `/api/trips/${trip.id}`, { sub: 'guest' })).status).toBe(404);
    expect(guest.id).toBeGreaterThan(0);

    await invite(trip.id, 'guest@example.com');
    const [pending] = await rows();
    expect((await call('DELETE', `/api/trips/${trip.id}/collaborators/${pending.id}`, { sub: 'owner' })).status).toBe(200);
    expect((await call('GET', '/api/trips/invitations', { sub: 'guest' })).body['data']).toEqual([]);
  });

  it('an invitation to the owner of a deleted trip, or a deleted trip, disappears with it', async () => {
    const { trip, guest } = await setup();
    await invite(trip.id, 'guest@example.com');
    await call('DELETE', `/api/trips/${trip.id}`, { sub: 'owner' });
    expect(await rows()).toHaveLength(0);
    await testPool().query('DELETE FROM users WHERE id = $1', [guest.id]);
  });
});

describe('what each role sees (COLLAB-01)', () => {
  async function withMembers() {
    const s = await setup();
    await user('viewer2');
    await invite(s.trip.id, 'guest@example.com', 'editor');
    await call('POST', `/api/trips/invitations/${await invitationIdOf('guest')}/accept`, { sub: 'guest' });
    await invite(s.trip.id, 'viewer2@example.com', 'viewer'); // stays pending
    await call('PATCH', `/api/trips/${s.trip.id}`, { sub: 'owner', body: { is_public: true } });
    return s;
  }

  it('the owner sees e-mails and pending invitations; a member sees display names and roles only', async () => {
    const { trip } = await withMembers();
    const owner = await call('GET', `/api/trips/${trip.id}/collaborators`, { sub: 'owner' });
    expect(owner.body['data']).toMatchObject({
      role: 'owner',
      collaborators: [
        { name: 'guest', email: 'guest@example.com', role: 'editor', status: 'accepted' },
        { name: 'viewer2', email: 'viewer2@example.com', role: 'viewer', status: 'pending' },
      ],
    });

    const member = await call('GET', `/api/trips/${trip.id}/collaborators`, { sub: 'guest' });
    expect(member.body['data']).toEqual({ role: 'editor', owner_name: 'owner', collaborators: [{ name: 'guest', role: 'editor' }] });
    expect(JSON.stringify(member.body)).not.toMatch(/@example\.com|viewer2/);
  });

  it('a collaborator gets the trip with role and permissions but never the public slug; the owner does', async () => {
    const { trip } = await withMembers();
    const asEditor = (await call('GET', `/api/trips/${trip.id}`, { sub: 'guest' })).body['data'] as Record<string, unknown>;
    expect(asEditor).toMatchObject({ role: 'editor', public_slug: null, permissions: ['read', 'edit_content'] });
    expect(asEditor).not.toHaveProperty('collaborators');
    const asOwner = (await call('GET', `/api/trips/${trip.id}`, { sub: 'owner' })).body['data'] as Record<string, unknown>;
    expect(asOwner['role']).toBe('owner');
    expect(typeof asOwner['public_slug']).toBe('string');
    expect(asOwner['permissions']).toContain('manage_collaborators');
  });

  it('the public page shows no collaborator names or e-mails', async () => {
    const { trip } = await withMembers();
    const slug = ((await call('GET', `/api/trips/${trip.id}`, { sub: 'owner' })).body['data'] as { public_slug: string }).public_slug;
    const pub = await call('GET', `/api/public/trips/${slug}`);
    expect(pub.status).toBe(200);
    expect(JSON.stringify(pub.body)).not.toMatch(/guest|viewer2|collaborator/);
  });

  it('an editor can move an activity to another day of the trip; sharing and renaming stay with the owner', async () => {
    const { trip, dest, day, day2, act } = await withMembers();
    const moved = await call('POST', `/api/trips/${trip.id}/destinations/${dest.id}/days/${day.id}/activities/${act.id}/move`, {
      sub: 'guest',
      body: { target_day_id: day2.id },
    });
    expect(moved.status).toBe(200);
    expect((await call('PATCH', `/api/trips/${trip.id}`, { sub: 'guest', body: { is_public: false } })).status).toBe(403);
    expect((await call('PATCH', `/api/trips/${trip.id}`, { sub: 'guest', body: { name: 'Mine now' } })).status).toBe(403);
    expect((await call('DELETE', `/api/trips/${trip.id}`, { sub: 'guest' })).status).toBe(403);
    expect(await rows('SELECT 1 FROM trips WHERE name = \'Mine now\'')).toHaveLength(0);
  });
});

/** Make every pending invitation expired (the clock is the database's, so the test moves the row, not time). */
const expireAll = () => testPool().query(`UPDATE trip_collaborators SET expires_at = now() - interval '1 hour' WHERE status = 'pending'`);

describe('invitation expiry (COLLAB-02)', () => {
  it('a new invitation expires in 14 days', async () => {
    const { trip } = await setup();
    await invite(trip.id, 'guest@example.com');
    const [r] = await rows(`SELECT extract(epoch FROM (expires_at - now())) / 86400 AS days FROM trip_collaborators`);
    expect(Number(r.days)).toBeGreaterThan(13.99);
    expect(Number(r.days)).toBeLessThanOrEqual(14);
  });

  it('an expired invitation is not shown to the invitee and cannot be accepted: 410 with a clear code, for the invitee only', async () => {
    const { trip } = await setup();
    await invite(trip.id, 'guest@example.com', 'editor');
    const id = await invitationIdOf('guest');
    await expireAll();

    expect((await call('GET', '/api/trips/invitations', { sub: 'guest' })).body['data']).toEqual([]);
    const accepted = await call('POST', `/api/trips/invitations/${id}/accept`, { sub: 'guest' });
    expect(accepted.status).toBe(410);
    expect(accepted.body).toMatchObject({ success: false, code: 'invitation_expired' });
    expect(await rows()).toMatchObject([{ status: 'pending' }]);
    expect((await call('GET', `/api/trips/${trip.id}`, { sub: 'guest' })).status).toBe(404);

    // Nobody else learns that the id exists or that it expired: same 404 as an id that does not exist.
    const missing = await call('POST', '/api/trips/invitations/999999/accept', { sub: 'stranger' });
    for (const sub of ['stranger', 'owner']) {
      const res = await call('POST', `/api/trips/invitations/${id}/accept`, { sub });
      expect(res.status).toBe(404);
      expect(res.body).toEqual(missing.body);
    }
  });

  it('the owner sees it as expired, with its date, and a live one as not expired', async () => {
    const { trip } = await setup();
    await user('fresh');
    await invite(trip.id, 'guest@example.com');
    await expireAll();
    await invite(trip.id, 'fresh@example.com'); // a different person, live
    const list = (await call('GET', `/api/trips/${trip.id}/collaborators`, { sub: 'owner' })).body['data'] as {
      collaborators: { name: string; status: string; expired: boolean; expires_at: string }[];
    };
    expect(list.collaborators.map((c) => [c.name, c.status, c.expired])).toEqual([['guest', 'pending', true], ['fresh', 'pending', false]]);
    expect(typeof list.collaborators[0]!.expires_at).toBe('string');
  });

  it('a legacy pending row with no expiry fails closed: expired, not listed, not acceptable', async () => {
    const { trip, owner, guest } = await setup();
    await testPool().query(
      `INSERT INTO trip_collaborators (trip_id, user_id, role, invited_by) VALUES ($1, $2, 'viewer', $3)`,
      [trip.id, guest.id, owner.id],
    );
    expect((await call('GET', '/api/trips/invitations', { sub: 'guest' })).body['data']).toEqual([]);
    const list = (await call('GET', `/api/trips/${trip.id}/collaborators`, { sub: 'owner' })).body['data'] as { collaborators: { expired: boolean }[] };
    expect(list.collaborators[0]!.expired).toBe(true);
  });

  it('inviting the same address again renews an expired invitation with the same 202 and without changing the role', async () => {
    const { trip } = await setup();
    const first = await invite(trip.id, 'guest@example.com', 'viewer');
    await expireAll();
    const again = await invite(trip.id, 'guest@example.com', 'editor');
    expect(again.status).toBe(202);
    expect(again.body).toEqual(first.body);
    expect(await rows()).toMatchObject([{ role: 'viewer', status: 'pending' }]);
    const inv = (await call('GET', '/api/trips/invitations', { sub: 'guest' })).body['data'] as { expires_at: string }[];
    expect(inv).toHaveLength(1);
    expect((await call('POST', `/api/trips/invitations/${await invitationIdOf('guest')}/accept`, { sub: 'guest' })).status).toBe(200);
  });

  it('inviting again while the invitation is still live changes nothing, including its expiry', async () => {
    const { trip } = await setup();
    await invite(trip.id, 'guest@example.com');
    await __settleCollabNoticesForTests(); // the first invitation stamps invite_notified_at in the background
    const before = await rows();
    await invite(trip.id, 'guest@example.com');
    await __settleCollabNoticesForTests();
    expect(await rows()).toEqual(before);
  });

  it('Resend gives an expired invitation a new expiry; the invitee can then accept', async () => {
    const { trip } = await setup();
    await invite(trip.id, 'guest@example.com', 'editor');
    const [row] = await rows();
    await expireAll();
    const res = await call('POST', `/api/trips/${trip.id}/collaborators/${row.id}/resend`, { sub: 'owner' });
    expect(res.status).toBe(200);
    expect(res.body['data']).toHaveProperty('expires_at');
    expect(await rows()).toMatchObject([{ role: 'editor', status: 'pending' }]);
    expect((await call('POST', `/api/trips/invitations/${row.id}/accept`, { sub: 'guest' })).status).toBe(200);
    const [accepted] = await rows();
    expect(accepted.expires_at).toBeNull();
  });

  it('Resend only reaches pending rows of this trip', async () => {
    const { trip, owner } = await setup();
    const other = await insertTrip(owner.id);
    await invite(trip.id, 'guest@example.com');
    const [row] = await rows();
    expect((await call('POST', `/api/trips/${other.id}/collaborators/${row.id}/resend`, { sub: 'owner' })).status).toBe(404);
    expect((await call('POST', `/api/trips/${trip.id}/collaborators/999999/resend`, { sub: 'owner' })).status).toBe(404);
    await call('POST', `/api/trips/invitations/${row.id}/accept`, { sub: 'guest' });
    expect((await call('POST', `/api/trips/${trip.id}/collaborators/${row.id}/resend`, { sub: 'owner' })).status).toBe(404);
    expect((await rows())[0].expires_at).toBeNull();
  });

  it('Resend counts as an invitation attempt for the rate limit', async () => {
    const { trip } = await setup();
    await invite(trip.id, 'guest@example.com');
    const [row] = await rows();
    __resetRateLimitsForTests();
    __setRateLimitingEnabledForTests(true);
    const statuses: number[] = [];
    for (let i = 0; i < 32; i++) statuses.push((await call('POST', `/api/trips/${trip.id}/collaborators/${row.id}/resend`, { sub: 'owner' })).status);
    expect(statuses.slice(0, 30).every((s) => s === 200)).toBe(true);
    expect(statuses[30]).toBe(429);
  });

  it('expired invitations do not count toward the 20 pending of the owner, but stay on the trip until removed (10 per trip)', async () => {
    const { owner } = await setup();
    for (let t = 0; t < 3; t++) {
      const trip = await insertTrip(owner.id);
      for (let i = 0; i < 8 && t * 8 + i < 20; i++) {
        const u = await user(`e${t}_${i}`);
        await testPool().query(
          `INSERT INTO trip_collaborators (trip_id, user_id, role, invited_by, expires_at) VALUES ($1, $2, 'viewer', $3, now() - interval '1 day')`,
          [trip.id, u.id, owner.id],
        );
      }
    }
    const fresh = await insertTrip(owner.id);
    expect((await invite(fresh.id, 'guest@example.com')).status).toBe(202);

    // 10 expired rows on one trip still fill it (the owner removes or resends them).
    const full = await insertTrip(owner.id);
    for (let i = 0; i < 10; i++) {
      const u = await user(`f${i}`);
      await testPool().query(
        `INSERT INTO trip_collaborators (trip_id, user_id, role, invited_by, expires_at) VALUES ($1, $2, 'viewer', $3, now() - interval '1 day')`,
        [full.id, u.id, owner.id],
      );
    }
    const res = await invite(full.id, 'stranger@example.com');
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ limit: 'trip_members' });
    const [one] = await rows(`SELECT id FROM trip_collaborators WHERE trip_id = ${full.id} LIMIT 1`);
    expect((await call('POST', `/api/trips/${full.id}/collaborators/${one.id}/resend`, { sub: 'owner' })).status).toBe(200);
  });
});

const settings = (sub: string) => call('GET', '/api/trips/invitations/settings', { sub });
const setBlockAll = (sub: string, block_all: boolean) => call('PUT', '/api/trips/invitations/settings', { sub, body: { block_all } });

describe('stop inviting me (COLLAB-02)', () => {
  it('blocking everyone: the owner gets the very same 202, nothing is created, and switching it off lets invitations through again', async () => {
    const { trip } = await setup();
    const normal = await invite(trip.id, 'nobody@example.com'); // no such account: the reference answer
    expect((await setBlockAll('guest', true)).status).toBe(200);

    const blocked = await invite(trip.id, 'guest@example.com');
    expect(blocked.status).toBe(202);
    expect(blocked.body).toEqual(normal.body);
    expect(await rows()).toHaveLength(0);
    expect((await call('GET', '/api/trips/invitations', { sub: 'guest' })).body['data']).toEqual([]);

    await setBlockAll('guest', false);
    expect((await invite(trip.id, 'guest@example.com')).status).toBe(202);
    expect(await rows()).toHaveLength(1);
  });

  it('switching block-everyone on withdraws the invitations already waiting, and keeps memberships', async () => {
    const { trip, owner, guest } = await setup();
    const second = await insertTrip(owner.id);
    await invite(trip.id, 'guest@example.com');
    await testPool().query(
      `INSERT INTO trip_collaborators (trip_id, user_id, role, status, invited_by) VALUES ($1, $2, 'viewer', 'accepted', $3)`,
      [second.id, guest.id, owner.id],
    );
    await setBlockAll('guest', true);
    expect(await rows()).toMatchObject([{ trip_id: second.id, status: 'accepted' }]);
    expect((await call('GET', `/api/trips/${second.id}`, { sub: 'guest' })).status).toBe(200);
  });

  it('decline and block: that owner can no longer invite, their waiting invitations go, other owners still can', async () => {
    const { trip, owner } = await setup();
    const owner2 = await user('owner2');
    const trip2 = await insertTrip(owner.id);
    const trip3 = await insertTrip(owner2.id);
    await invite(trip.id, 'guest@example.com');
    await invite(trip2.id, 'guest@example.com');
    await invite(trip3.id, 'guest@example.com', 'viewer', 'owner2');
    const mine = (await call('GET', '/api/trips/invitations', { sub: 'guest' })).body['data'] as { id: number; invited_by_name: string }[];
    const fromOwner = mine.find((i) => i.invited_by_name === 'owner')!;

    const res = await call('POST', `/api/trips/invitations/${fromOwner.id}/block`, { sub: 'guest' });
    expect(res.status).toBe(200);
    // Both invitations from `owner` are gone, the one from `owner2` stays.
    expect((await call('GET', '/api/trips/invitations', { sub: 'guest' })).body['data']).toMatchObject([{ invited_by_name: 'owner2' }]);

    const again = await invite(trip.id, 'guest@example.com');
    const unknown = await invite(trip.id, 'nobody@example.com');
    expect(again.status).toBe(202);
    expect(again.body).toEqual(unknown.body);
    expect((await rows(`SELECT 1 FROM trip_collaborators WHERE invited_by = ${owner.id}`))).toHaveLength(0);

    const list = (await settings('guest')).body['data'] as { block_all: boolean; owners: { id: number; name: string }[] };
    expect(list.block_all).toBe(false);
    expect(list.owners).toMatchObject([{ name: 'owner' }]);
    expect(JSON.stringify(list)).not.toMatch(/@example\.com|user_id/);
  });

  it('a block is the invitee\'s alone: the owner sees nothing about it and the blocked person cannot read the list', async () => {
    const { trip } = await setup();
    await invite(trip.id, 'guest@example.com');
    const id = await invitationIdOf('guest');
    await call('POST', `/api/trips/invitations/${id}/block`, { sub: 'guest' });
    expect(JSON.stringify((await call('GET', `/api/trips/${trip.id}/collaborators`, { sub: 'owner' })).body)).not.toMatch(/block/i);
    expect(((await settings('owner')).body['data'] as { owners: unknown[] }).owners).toEqual([]);
  });

  it("only the caller's own pending invitation can be blocked: anyone else's id, an accepted row, or no id is the same 404", async () => {
    const { trip } = await setup();
    await invite(trip.id, 'guest@example.com');
    const id = await invitationIdOf('guest');
    const missing = await call('POST', '/api/trips/invitations/999999/block', { sub: 'stranger' });
    for (const sub of ['stranger', 'owner']) {
      const res = await call('POST', `/api/trips/invitations/${id}/block`, { sub });
      expect(res.status).toBe(404);
      expect(res.body).toEqual(missing.body);
    }
    expect(await rows('SELECT * FROM invitation_blocks')).toHaveLength(0);
    await call('POST', `/api/trips/invitations/${id}/accept`, { sub: 'guest' });
    expect((await call('POST', `/api/trips/invitations/${id}/block`, { sub: 'guest' })).status).toBe(404);
    expect(await rows('SELECT * FROM invitation_blocks')).toHaveLength(0);
  });

  it('blocking twice keeps one row; unblocking removes only your own block and recreates nothing', async () => {
    const { trip, owner } = await setup();
    await invite(trip.id, 'guest@example.com');
    const id = await invitationIdOf('guest');
    await call('POST', `/api/trips/invitations/${id}/block`, { sub: 'guest' });
    await invite(trip.id, 'guest@example.com'); // blocked: nothing
    expect(await rows('SELECT * FROM invitation_blocks')).toHaveLength(1);

    const blockId = (await rows('SELECT id FROM invitation_blocks'))[0].id as number;
    expect((await call('DELETE', `/api/trips/invitations/blocks/${blockId}`, { sub: 'stranger' })).status).toBe(404);
    expect(await rows('SELECT * FROM invitation_blocks')).toHaveLength(1);
    expect((await call('DELETE', `/api/trips/invitations/blocks/${blockId}`, { sub: 'guest' })).status).toBe(200);
    expect(await rows('SELECT * FROM invitation_blocks')).toHaveLength(0);
    expect(await rows()).toHaveLength(0); // unblocking does not bring the invitation back
    expect((await invite(trip.id, 'guest@example.com')).status).toBe(202);
    expect(await rows()).toMatchObject([{ invited_by: owner.id }]);
    expect((await call('DELETE', `/api/trips/invitations/blocks/${blockId}`, { sub: 'guest' })).status).toBe(404);
  });

  it('validates the settings body: an empty one, a wrong type and an unknown key are 422 and change nothing', async () => {
    await setup();
    for (const body of [{}, { block_all: 'yes' }, { block_all: true, role: 'x' }]) {
      const res = await call('PUT', '/api/trips/invitations/settings', { sub: 'guest', body });
      expect(res.status).toBe(422);
    }
    expect(((await settings('guest')).body['data'] as { block_all: boolean }).block_all).toBe(false);
  });

  it('a blocked invitation does not count toward any quota of the owner', async () => {
    const { trip } = await setup();
    await setBlockAll('guest', true);
    for (let i = 0; i < 12; i++) await invite(trip.id, 'guest@example.com');
    // The trip is still empty, so ten real invitations fit.
    for (let i = 0; i < 10; i++) {
      await user(`q${i}`);
      expect((await invite(trip.id, `q${i}@example.com`)).status).toBe(202);
    }
    expect(await rows()).toHaveLength(10);
  });
});

describe('ownership transfer (COLLAB-02)', () => {
  async function world() {
    const s = await setup();
    const viewer = await user('viewer');
    const pendingUser = await user('invitee');
    const q = (sql: string, params: unknown[] = []) => testPool().query(sql, params);
    const member = async (userId: number, role: string) =>
      (await q(
        `INSERT INTO trip_collaborators (trip_id, user_id, role, status, invited_by, accepted_at) VALUES ($1, $2, $3, 'accepted', $4, now()) RETURNING id`,
        [s.trip.id, userId, role, s.owner.id],
      )).rows[0].id as number;
    const guestRow = await member(s.guest.id, 'editor');
    const viewerRow = await member(viewer.id, 'viewer');
    const pendingRow = (await q(
      `INSERT INTO trip_collaborators (trip_id, user_id, role, status, invited_by, expires_at) VALUES ($1, $2, 'viewer', 'pending', $3, now() + interval '14 days') RETURNING id`,
      [s.trip.id, pendingUser.id, s.owner.id],
    )).rows[0].id as number;
    // The owner-only data and the links that must change hands or die.
    await q(`INSERT INTO trip_budgets (trip_id, base_currency) VALUES ($1, 'EUR')`, [s.trip.id]);
    const dest2 = await insertDestination(s.trip.id);
    await q(`INSERT INTO transits (trip_id, from_destination_id, to_destination_id, mode, reference_code) VALUES ($1, $2, $3, 'train', 'PNR-SECRET')`, [s.trip.id, s.dest.id, dest2.id]);
    return { ...s, viewer, guestRow, viewerRow, pendingRow, q };
  }

  const offer = (tripId: number, collaboratorId: number, sub = 'owner') =>
    call('POST', `/api/trips/${tripId}/transfer`, { sub, body: { collaborator_id: collaboratorId } });
  const offers = (sub: string) => call('GET', '/api/trips/transfers', { sub });
  const accept = (tripId: number, sub = 'guest') => call('POST', `/api/trips/transfers/${tripId}/accept`, { sub });
  const tripRow = async (id: number) => (await rows(`SELECT user_id, is_public, public_slug FROM trips WHERE id = ${id}`))[0];

  it('the owner offers; only the recipient sees the offer, the owner sees it pending, nothing changes hands yet', async () => {
    const w = await world();
    const res = await offer(w.trip.id, w.guestRow);
    expect(res.status).toBe(201);
    expect(res.body['data']).toHaveProperty('expires_at');

    const list = (await offers('guest')).body['data'] as { trip_id: number; trip_name: string; from_name: string }[];
    expect(list).toMatchObject([{ trip_id: w.trip.id, from_name: 'owner' }]);
    expect(JSON.stringify(list)).not.toMatch(/@example\.com|user_id/);
    for (const sub of ['stranger', 'viewer', 'owner']) expect((await offers(sub)).body['data']).toEqual([]);

    const owner = (await call('GET', `/api/trips/${w.trip.id}/collaborators`, { sub: 'owner' })).body['data'] as { transfer: Record<string, unknown> };
    expect(owner.transfer).toMatchObject({ to_name: 'guest', collaborator_id: w.guestRow, expired: false });
    const member = (await call('GET', `/api/trips/${w.trip.id}/collaborators`, { sub: 'guest' })).body['data'] as Record<string, unknown>;
    expect(member).not.toHaveProperty('transfer');
    expect(await tripRow(w.trip.id)).toMatchObject({ user_id: w.owner.id });
  });

  it('only an accepted, verified member of this trip can receive it: a pending invitee, another trip\'s row, an unknown id and an unverified member are the same 404', async () => {
    const w = await world();
    const other = await insertTrip(w.owner.id);
    const otherRow = (await w.q(
      `INSERT INTO trip_collaborators (trip_id, user_id, role, status, invited_by, accepted_at) VALUES ($1, $2, 'viewer', 'accepted', $3, now()) RETURNING id`,
      [other.id, w.viewer.id, w.owner.id],
    )).rows[0].id as number;
    const ghost = await user('ghost', false);
    const ghostRow = (await w.q(
      `INSERT INTO trip_collaborators (trip_id, user_id, role, status, invited_by, accepted_at) VALUES ($1, $2, 'viewer', 'accepted', $3, now()) RETURNING id`,
      [w.trip.id, ghost.id, w.owner.id],
    )).rows[0].id as number;
    for (const id of [w.pendingRow, otherRow, 999999, ghostRow]) {
      const res = await offer(w.trip.id, id);
      expect(res.status, String(id)).toBe(404);
    }
    expect(await rows('SELECT * FROM trip_transfers')).toHaveLength(0);
  });

  it('a body without a collaborator id is a 422; an editor, a stranger and a pending invitee cannot offer', async () => {
    const w = await world();
    expect((await call('POST', `/api/trips/${w.trip.id}/transfer`, { sub: 'owner', body: {} })).status).toBe(422);
    expect((await offer(w.trip.id, w.viewerRow, 'guest')).status).toBe(403);
    expect((await offer(w.trip.id, w.viewerRow, 'stranger')).status).toBe(404);
    expect((await offer(w.trip.id, w.viewerRow, 'invitee')).status).toBe(404);
    expect(await rows('SELECT * FROM trip_transfers')).toHaveLength(0);
  });

  it('a new offer replaces the old one (one per trip); the owner can withdraw it, and withdrawing twice is fine', async () => {
    const w = await world();
    await offer(w.trip.id, w.guestRow);
    await offer(w.trip.id, w.viewerRow);
    expect(await rows('SELECT to_user_id FROM trip_transfers')).toEqual([{ to_user_id: w.viewer.id }]);
    expect((await offers('guest')).body['data']).toEqual([]);

    expect((await call('DELETE', `/api/trips/${w.trip.id}/transfer`, { sub: 'owner' })).status).toBe(200);
    expect((await call('DELETE', `/api/trips/${w.trip.id}/transfer`, { sub: 'owner' })).status).toBe(200);
    expect(await rows('SELECT * FROM trip_transfers')).toHaveLength(0);
    expect((await accept(w.trip.id, 'viewer')).status).toBe(404);
    expect((await call('DELETE', `/api/trips/${w.trip.id}/transfer`, { sub: 'guest' })).status).toBe(403);
  });

  it('the recipient can decline; nobody else can answer for them', async () => {
    const w = await world();
    await offer(w.trip.id, w.guestRow);
    for (const sub of ['stranger', 'owner', 'viewer']) {
      expect((await call('POST', `/api/trips/transfers/${w.trip.id}/decline`, { sub })).status).toBe(404);
      expect((await accept(w.trip.id, sub)).status).toBe(404);
    }
    expect(await rows('SELECT * FROM trip_transfers')).toHaveLength(1);
    expect((await call('POST', `/api/trips/transfers/${w.trip.id}/decline`, { sub: 'guest' })).status).toBe(200);
    expect(await rows('SELECT * FROM trip_transfers')).toHaveLength(0);
    expect(await tripRow(w.trip.id)).toMatchObject({ user_id: w.owner.id });
  });

  it('accepting hands everything over in one step: owner, former owner as editor, budget and bookings, links, invitations', async () => {
    const w = await world();
    // Before: a public link, a calendar link, a budget and a booking reference the owner holds.
    const shared = await call('PATCH', `/api/trips/${w.trip.id}`, { sub: 'owner', body: { is_public: true } });
    const oldSlug = (shared.body['data'] as { public_slug: string }).public_slug;
    await w.q(`INSERT INTO trip_calendar_feeds (trip_id, token) VALUES ($1, $2)`, [w.trip.id, 'F'.repeat(43)]);
    expect((await call('GET', `/api/trips/${w.trip.id}/budget`, { sub: 'owner' })).status).toBe(200);
    expect((await call('GET', `/api/trips/${w.trip.id}/budget`, { sub: 'guest' })).status).toBe(403);

    await offer(w.trip.id, w.guestRow);
    const res = await accept(w.trip.id);
    expect(res.status).toBe(200);

    // The trip is the recipient's.
    const t = await tripRow(w.trip.id);
    expect(t).toMatchObject({ user_id: w.guest.id, is_public: false });
    expect(t.public_slug).not.toBe(oldSlug);
    expect((await call('GET', `/api/public/trips/${oldSlug}`)).status).toBe(404);
    expect(await rows('SELECT * FROM trip_calendar_feeds')).toHaveLength(0);
    expect(await rows('SELECT * FROM trip_transfers')).toHaveLength(0);

    // Roles: new owner owns, former owner is an editor, the others keep theirs.
    const asNew = (await call('GET', `/api/trips/${w.trip.id}`, { sub: 'guest' })).body['data'] as Record<string, unknown>;
    expect(asNew['role']).toBe('owner');
    expect(JSON.stringify(asNew['transits'])).toContain('PNR-SECRET');
    expect(typeof asNew['public_slug']).toBe('string');
    const asOld = (await call('GET', `/api/trips/${w.trip.id}`, { sub: 'owner' })).body['data'] as Record<string, unknown>;
    expect(asOld).toMatchObject({ role: 'editor', public_slug: null, permissions: ['read', 'edit_content'] });
    expect(JSON.stringify(asOld)).not.toContain('PNR-SECRET');
    expect((await call('GET', `/api/trips/${w.trip.id}`, { sub: 'viewer' })).body['data']).toMatchObject({ role: 'viewer' });

    // Owner-only data followed the trip.
    expect((await call('GET', `/api/trips/${w.trip.id}/budget`, { sub: 'guest' })).status).toBe(200);
    expect((await call('GET', `/api/trips/${w.trip.id}/budget`, { sub: 'owner' })).status).toBe(403);
    expect((await call('GET', `/api/trips/${w.trip.id}/collaborators`, { sub: 'owner' })).body['data']).toMatchObject({ role: 'editor' });

    // Membership table: no row for the new owner, an accepted editor row for the former one, the pending invitation is gone,
    // and every remaining member is now invited by the new owner (so deleting the former owner cannot remove them).
    const members = await rows(`SELECT user_id, role, status, invited_by FROM trip_collaborators WHERE trip_id = ${w.trip.id} ORDER BY user_id`);
    expect(members).toEqual([
      { user_id: w.owner.id, role: 'editor', status: 'accepted', invited_by: w.guest.id },
      { user_id: w.viewer.id, role: 'viewer', status: 'accepted', invited_by: w.guest.id },
    ]);
    expect((await call('GET', '/api/trips/invitations', { sub: 'invitee' })).body['data']).toEqual([]);

    // The new owner manages people; the former owner no longer does, and cannot delete the trip.
    expect((await invite(w.trip.id, 'stranger@example.com', 'viewer', 'guest')).status).toBe(202);
    expect((await invite(w.trip.id, 'stranger@example.com', 'viewer', 'owner')).status).toBe(403);
    expect((await call('DELETE', `/api/trips/${w.trip.id}`, { sub: 'owner' })).status).toBe(403);
    expect((await accept(w.trip.id)).status).toBe(404);
  });

  it('refuses an offer that is no longer good and moves nothing: expired (410), owner changed, recipient left, recipient unverified', async () => {
    const w = await world();
    await offer(w.trip.id, w.guestRow);
    await w.q(`UPDATE trip_transfers SET expires_at = now() - interval '1 minute'`);
    const before = await snapshotDb();
    const expired = await accept(w.trip.id);
    expect(expired.status).toBe(410);
    expect(expired.body).toMatchObject({ success: false, code: 'transfer_expired' });
    expect((await offers('guest')).body['data']).toEqual([]);
    expect(await snapshotDb()).toBe(before);
    expect((await call('GET', `/api/trips/${w.trip.id}/collaborators`, { sub: 'owner' })).body['data']).toMatchObject({ transfer: { expired: true } });
    // Making it again works.
    await offer(w.trip.id, w.guestRow);
    expect(await rows('SELECT * FROM trip_transfers WHERE expires_at > now()')).toHaveLength(1);

    // The trip changed hands another way since the offer: the offer is dead.
    await w.q(`UPDATE trips SET user_id = $1 WHERE id = $2`, [w.viewer.id, w.trip.id]);
    const before2 = await snapshotDb();
    expect((await accept(w.trip.id)).status).toBe(404);
    expect(await snapshotDb()).toBe(before2);
    await w.q(`UPDATE trips SET user_id = $1 WHERE id = $2`, [w.owner.id, w.trip.id]);

    // The recipient left the trip after the offer.
    await call('DELETE', `/api/trips/${w.trip.id}/membership`, { sub: 'guest' });
    expect((await accept(w.trip.id)).status).toBe(404);
    expect(await tripRow(w.trip.id)).toMatchObject({ user_id: w.owner.id });

    // The recipient's address is no longer verified.
    await w.q(
      `INSERT INTO trip_collaborators (trip_id, user_id, role, status, invited_by, accepted_at) VALUES ($1, $2, 'editor', 'accepted', $3, now())`,
      [w.trip.id, w.guest.id, w.owner.id],
    );
    await w.q(`INSERT INTO trip_transfers (trip_id, from_user_id, to_user_id, expires_at) VALUES ($1, $2, $3, now() + interval '1 day') ON CONFLICT (trip_id) DO UPDATE SET to_user_id = EXCLUDED.to_user_id, expires_at = EXCLUDED.expires_at`, [w.trip.id, w.owner.id, w.guest.id]);
    await w.q(`UPDATE users SET email_verified_at = NULL WHERE id = $1`, [w.guest.id]);
    expect((await accept(w.trip.id)).status).toBe(404);
    expect(await tripRow(w.trip.id)).toMatchObject({ user_id: w.owner.id });
  });

  it('two accepts at once hand the trip over exactly once', async () => {
    const w = await world();
    await offer(w.trip.id, w.guestRow);
    const results = await Promise.all([accept(w.trip.id), accept(w.trip.id)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 404]);
    expect(await rows(`SELECT user_id FROM trip_collaborators WHERE trip_id = ${w.trip.id} AND user_id = ${w.owner.id}`)).toHaveLength(1);
    expect(await tripRow(w.trip.id)).toMatchObject({ user_id: w.guest.id });
  });

  it('blocking everyone withdraws an open offer to you as well', async () => {
    const w = await world();
    await offer(w.trip.id, w.guestRow);
    await setBlockAll('guest', true);
    expect(await rows('SELECT * FROM trip_transfers')).toHaveLength(0);
    expect((await call('GET', `/api/trips/${w.trip.id}`, { sub: 'guest' })).status).toBe(200); // still a member
  });
});
