import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';

vi.mock('../middleware/auth', () => import('../test-utils/fake-auth'));

// The notices go out through deliverEmail: record what it is given instead of opening a connection.
const mail = vi.hoisted(() => ({ sent: [] as Array<{ to: string; subject: string; text: string; html: string }>, fail: false }));
vi.mock('../auth/otp-email', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../auth/otp-email')>()),
  deliverEmail: async (_cfg: unknown, to: string, subject: string, text: string, html: string) => {
    if (mail.fail) throw new Error(`smtp down for ${to}`);
    mail.sent.push({ to, subject, text, html });
  },
}));

import { closeDbPools } from '../db';
import { call } from '../test-utils/app';
import { closeTestPool, insertTrip, insertUser, resetDb, testPool } from '../test-utils/db';
import { __resetRateLimitsForTests, __setRateLimitingEnabledForTests } from '../middleware/rate-limit';
import { __settleCollabNoticesForTests } from '../auth/collab-notice';
import { setMinLogLevel } from '../observability/logger';

// COLLAB-02 slice 5: optional notification e-mail about invitations. Real routes and Postgres, recorded transport.

let logs: string[];
beforeEach(async () => {
  await resetDb();
  mail.sent = [];
  mail.fail = false;
  logs = [];
  const keep = (...a: unknown[]) => void logs.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
  vi.spyOn(console, 'warn').mockImplementation(keep);
  vi.spyOn(console, 'error').mockImplementation(keep);
  vi.spyOn(console, 'log').mockImplementation(keep);
  vi.spyOn(console, 'info').mockImplementation(keep);
  __resetRateLimitsForTests();
  __setRateLimitingEnabledForTests(false);
  // The notice logs at info; the test setup keeps info out of the output, and these tests read the log.
  setMinLogLevel('info');
});
afterEach(() => {
  setMinLogLevel(process.env.TEST_LOG_LEVEL ?? 'warn');
  __setRateLimitingEnabledForTests(false);
  vi.restoreAllMocks();
});
afterAll(async () => {
  await closeDbPools();
  await closeTestPool();
});

async function user(sub: string, verified = true) {
  return insertUser({ keycloak_id: sub, email: `${sub}@example.com`, name: sub, email_verified_at: verified ? new Date() : null });
}

async function world() {
  const owner = await user('owner');
  const guest = await user('guest');
  const trip = await insertTrip(owner.id, { name: 'Kyoto 2026' });
  return { owner, guest, trip };
}

const invite = (tripId: number, email: string, sub = 'owner', headers: Record<string, string> = {}) =>
  call('POST', `/api/trips/${tripId}/collaborators`, { sub, body: { email, role: 'editor' }, headers });
const settle = () => __settleCollabNoticesForTests();
const rows = async (sql: string) => (await testPool().query(sql)).rows;

describe('invitation e-mail to the invitee', () => {
  it('is sent to the verified address of the invited account, with the inviter and trip, no token, a link to the dashboard only', async () => {
    const { trip } = await world();
    const res = await invite(trip.id, 'guest@example.com');
    await settle();
    expect(res.status).toBe(202);
    expect(mail.sent).toHaveLength(1);
    const m = mail.sent[0]!;
    expect(m.to).toBe('guest@example.com');
    expect(m.subject).not.toMatch(/owner|Kyoto/); // nothing user-written in the subject
    expect(m.text).toContain('owner');
    expect(m.text).toContain('Kyoto 2026');
    const links = [...m.html.matchAll(/href="([^"]+)"/g)].map((x) => x[1]);
    expect(links.length).toBeGreaterThan(0);
    for (const l of links) expect(l).toMatch(/dashboard\.html$/);
    expect(m.html).not.toMatch(/token|code=|invitation_id|\/accept/i);
    expect(await rows('SELECT invite_notified_at FROM trip_collaborators')).toMatchObject([{ invite_notified_at: expect.any(Date) }]);
  });

  it('the owner gets the same 202 body whether or not anything is mailed, so the answer says nothing about the address', async () => {
    const { trip } = await world();
    await user('unverified', false);
    const answers = [
      await invite(trip.id, 'guest@example.com'), // mailed
      await invite(trip.id, 'nobody@example.com'), // no such account
      await invite(trip.id, 'unverified@example.com'), // not verified
      await invite(trip.id, 'guest@example.com'), // duplicate
    ];
    await settle();
    const self = await invite(trip.id, 'owner@example.com'); // V4-01: inviting yourself is refused, and says nothing about anyone else
    expect(self.status).toBe(422);
    for (const a of answers) {
      expect(a.status).toBe(202);
      expect(a.body).toEqual(answers[0]!.body);
    }
    expect(mail.sent.map((m) => m.to)).toEqual(['guest@example.com']);
  });

  it('uses the language of the request, Spanish by default', async () => {
    const { trip, owner } = await world();
    await invite(trip.id, 'guest@example.com', 'owner', { 'accept-language': 'en-GB,en;q=0.9' });
    const other = await insertTrip(owner.id, { name: 'Otro' });
    await user('guest2');
    await invite(other.id, 'guest2@example.com');
    await settle();
    expect(mail.sent[0]!.subject).toMatch(/You have a trip invitation/);
    expect(mail.sent[1]!.subject).toMatch(/Tenés una invitación/);
  });

  it('is not sent to a person who turned invitation e-mails off, and the invitation still exists', async () => {
    const { trip } = await world();
    const off = await call('PUT', '/api/trips/invitations/settings', { sub: 'guest', body: { email_notifications: false } });
    expect(off.status).toBe(200);
    expect(off.body['data']).toMatchObject({ email_notifications: false, block_all: false });
    expect((await call('GET', '/api/trips/invitations/settings', { sub: 'guest' })).body['data']).toMatchObject({ email_notifications: false });
    await invite(trip.id, 'guest@example.com');
    await settle();
    expect(mail.sent).toHaveLength(0);
    expect(((await call('GET', '/api/trips/invitations', { sub: 'guest' })).body['data'] as unknown[])).toHaveLength(1);
    // And back on.
    await call('PUT', '/api/trips/invitations/settings', { sub: 'guest', body: { email_notifications: true } });
    await invite(trip.id, 'guest@example.com'); // live duplicate: nothing new to mail
    await settle();
    expect(mail.sent).toHaveLength(0);
  });

  it('a blocked invitation sends nothing (no row exists)', async () => {
    const { trip } = await world();
    await call('PUT', '/api/trips/invitations/settings', { sub: 'guest', body: { block_all: true } });
    await invite(trip.id, 'guest@example.com');
    await settle();
    expect(mail.sent).toHaveLength(0);
  });

  it('Resend and renewing an expired invitation mail again, once each', async () => {
    const { trip } = await world();
    await invite(trip.id, 'guest@example.com');
    const [row] = await rows('SELECT id FROM trip_collaborators');
    await testPool().query(`UPDATE trip_collaborators SET expires_at = now() - interval '1 hour'`);
    await call('POST', `/api/trips/${trip.id}/collaborators/${row.id}/resend`, { sub: 'owner' });
    await settle();
    expect(mail.sent).toHaveLength(2);
  });

  it('caps: 10 invitation e-mails per owner and 3 per recipient in 24 hours; over the cap the invitation still exists', async () => {
    const { owner } = await world();
    // A trip takes 10 people at most (COLLABORATOR_LIMITS.perTrip), so the 12 invitations go to two trips.
    const trips = [await insertTrip(owner.id), await insertTrip(owner.id)];
    for (let i = 0; i < 12; i++) {
      await user(`p${i}`);
      expect((await invite(trips[i % 2]!.id, `p${i}@example.com`)).status).toBe(202);
    }
    await settle();
    expect(mail.sent).toHaveLength(10);
    expect(await rows('SELECT 1 FROM trip_collaborators')).toHaveLength(12);

    mail.sent = [];
    await testPool().query('DELETE FROM trip_collaborators');
    await testPool().query('UPDATE trip_collaborators SET invite_notified_at = NULL');
    const target = await user('target');
    for (let i = 0; i < 5; i++) {
      const o = await user(`o${i}`);
      const t = await insertTrip(o.id);
      await invite(t.id, 'target@example.com', `o${i}`);
    }
    await settle();
    expect(mail.sent.filter((m) => m.to === 'target@example.com')).toHaveLength(3);
    expect(((await call('GET', '/api/trips/invitations', { sub: 'target' })).body['data'] as unknown[])).toHaveLength(5);
    expect(target.id).toBeGreaterThan(0);
  });

  it('a transport failure changes nothing for the owner and logs the event without any address or name', async () => {
    const { trip } = await world();
    mail.fail = true;
    const res = await invite(trip.id, 'guest@example.com');
    await settle();
    expect(res.status).toBe(202);
    const text = logs.join('\n');
    expect(text).toContain('collab.notice_failed');
    expect(text).not.toMatch(/guest@example\.com|Kyoto 2026|"owner"/);
  });

  it('a successful send logs the event and the row id, nothing personal', async () => {
    const { trip } = await world();
    await invite(trip.id, 'guest@example.com');
    await settle();
    const text = logs.join('\n');
    expect(text).toContain('collab.notice_sent');
    expect(text).not.toMatch(/guest@example\.com|Kyoto 2026/);
  });
});

describe('acceptance e-mail to the owner', () => {
  async function invited() {
    const w = await world();
    await invite(w.trip.id, 'guest@example.com');
    await settle();
    mail.sent = [];
    const id = ((await call('GET', '/api/trips/invitations', { sub: 'guest' })).body['data'] as { id: number }[])[0]!.id;
    return { ...w, id };
  }

  it('goes to the owner once, naming who joined, and never again for the same invitation', async () => {
    const { id } = await invited();
    expect((await call('POST', `/api/trips/invitations/${id}/accept`, { sub: 'guest' })).status).toBe(200);
    await settle();
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]!.to).toBe('owner@example.com');
    expect(mail.sent[0]!.text).toContain('guest');
    expect((await call('POST', `/api/trips/invitations/${id}/accept`, { sub: 'guest' })).status).toBe(404);
    await settle();
    expect(mail.sent).toHaveLength(1);
  });

  it('is not sent when the owner turned these e-mails off, or when the acceptance fails', async () => {
    const { id } = await invited();
    await testPool().query(`UPDATE trip_collaborators SET expires_at = now() - interval '1 hour'`);
    expect((await call('POST', `/api/trips/invitations/${id}/accept`, { sub: 'guest' })).status).toBe(410);
    await settle();
    expect(mail.sent).toHaveLength(0);
    await testPool().query(`UPDATE trip_collaborators SET expires_at = now() + interval '1 day'`);
    await call('PUT', '/api/trips/invitations/settings', { sub: 'owner', body: { email_notifications: false } });
    expect((await call('POST', `/api/trips/invitations/${id}/accept`, { sub: 'guest' })).status).toBe(200);
    await settle();
    expect(mail.sent).toHaveLength(0);
  });
});
