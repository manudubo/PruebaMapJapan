import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';

vi.mock('../middleware/auth', () => import('../test-utils/fake-auth'));

import { closeDbPools } from '../db';
import { call } from '../test-utils/app';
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
  it('registered and unregistered, unverified, self, duplicate and already-member addresses all get the same answer', async () => {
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
      'owner@example.com', // self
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
    for (let i = 0; i < 32; i++) statuses.push((await invite(trip.id, `ghost${i}@example.com`)).status);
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
    const before = await rows();
    await invite(trip.id, 'guest@example.com');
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
