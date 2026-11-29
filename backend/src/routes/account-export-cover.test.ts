import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';

vi.mock('../middleware/auth', () => import('../test-utils/fake-auth'));

import { closeDbPools } from '../db';
import { call } from '../test-utils/app';
import { closeTestPool, insertTrip, resetDb, testPool } from '../test-utils/db';
import { installFakeKeycloak, kcId, type FakeKeycloak } from '../test-utils/fake-keycloak';
import { setDeletionLedger } from '../account/deletion';
import { EXPORT_VERSION, MAX_EXPORT_BYTES } from '../account/export';
import { COVER_MAX_BYTES, COVER_QUOTA_BYTES } from '../validation/cover-image';

// The uploaded cover picture in the account export (version 5) and its removal with the account.
// Real Postgres, fake Keycloak. The rows are written straight into trip_covers (the PUT route has its own tests).

let kc: FakeKeycloak;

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

const WEBP = new Uint8Array(readFileSync(new URL('../test-utils/fixtures/cover.webp', import.meta.url).pathname));

async function signUp(email: string) {
  const sub = kcId();
  kc.add(sub);
  const headers = { 'x-test-email': email, 'x-test-name': 'Ana' };
  const res = await call('GET', '/api/users/me', { sub, env: kc.env, headers });
  expect(res.status).toBe(201);
  return { sub, email, id: (res.body['data'] as { id: number }).id, headers };
}

const q = (text: string, params: unknown[] = []) => testPool().query(text, params);

async function giveCover(tripId: number, version = 'abcdef0123456789', bytes: Uint8Array = WEBP) {
  await q(`INSERT INTO trip_covers (trip_id, content_type, data, width, height, version) VALUES ($1, 'image/webp', $2, 640, 360, $3)`, [
    tripId,
    Buffer.from(bytes),
    version,
  ]);
  await q('UPDATE trips SET cover_version = $1 WHERE id = $2', [version, tripId]);
}

const exportOf = (u: { sub: string; headers: Record<string, string> }) => call('GET', '/api/users/me/export', { sub: u.sub, env: kc.env, headers: u.headers });

describe('account export: the uploaded cover', () => {
  it('a trip with a cover carries it as base64 with its type, version and size; the bytes round-trip', async () => {
    const u = await signUp('ana@example.com');
    const trip = await insertTrip(u.id, { name: 'With cover' });
    await giveCover(trip.id);
    const res = await exportOf(u);
    expect(res.status).toBe(200);
    expect(res.body['version']).toBe(EXPORT_VERSION);
    const cover = (res.body['trips'] as { cover?: Record<string, unknown> }[])[0]!.cover!;
    expect(Object.keys(cover).sort()).toEqual(['content_type', 'data_base64', 'size', 'version']);
    expect(cover['content_type']).toBe('image/webp');
    expect(cover['version']).toBe('abcdef0123456789');
    expect(cover['size']).toBe(WEBP.length);
    expect(String(cover['data_base64'])).not.toMatch(/\s/);
    expect(new Uint8Array(Buffer.from(String(cover['data_base64']), 'base64'))).toEqual(WEBP);
  });

  it('a trip without a cover has no cover key at all, and one with a link keeps only the link', async () => {
    const u = await signUp('ana@example.com');
    await insertTrip(u.id, { name: 'Plain' });
    const linked = await insertTrip(u.id, { name: 'Linked' });
    await q('UPDATE trips SET cover_image_url = $1 WHERE id = $2', ['https://upload.wikimedia.org/a.jpg', linked.id]);
    const trips = (await exportOf(u)).body['trips'] as Record<string, unknown>[];
    expect(trips).toHaveLength(2);
    for (const t of trips) expect('cover' in t).toBe(false);
    expect(trips.find((t) => t['name'] === 'Linked')!['cover_image_url']).toBe('https://upload.wikimedia.org/a.jpg');
  });

  it('never the cover of a trip that is only shared with the person', async () => {
    const owner = await signUp('owner@example.com');
    const guest = await signUp('guest@example.com');
    const shared = await insertTrip(owner.id, { name: 'Shared with guest' });
    await giveCover(shared.id, '1111111111111111');
    await q(`INSERT INTO trip_collaborators (trip_id, user_id, role, status, invited_by, accepted_at) VALUES ($1, $2, 'editor', 'accepted', $3, now())`, [
      shared.id,
      guest.id,
      owner.id,
    ]);
    const own = await insertTrip(guest.id, { name: 'Guest own' });
    await giveCover(own.id, '2222222222222222');

    const guestDoc = JSON.stringify((await exportOf(guest)).body);
    expect(guestDoc).not.toContain('Shared with guest');
    expect(guestDoc).toContain('2222222222222222');
    expect(guestDoc).not.toContain('1111111111111111');
    const ownerDoc = JSON.stringify((await exportOf(owner)).body);
    expect(ownerDoc).toContain('1111111111111111');
    expect(ownerDoc).not.toContain('2222222222222222');
  });

  it('a stale cover row (the trip points at no version) is not exported', async () => {
    const u = await signUp('ana@example.com');
    const trip = await insertTrip(u.id);
    await giveCover(trip.id);
    await q('UPDATE trips SET cover_version = NULL WHERE id = $1', [trip.id]);
    const t = ((await exportOf(u)).body['trips'] as Record<string, unknown>[])[0]!;
    expect('cover' in t).toBe(false);
  });

  it('worst case: covers up to the 20 MiB quota still fit under the export cap', async () => {
    const u = await signUp('ana@example.com');
    const count = Math.floor(COVER_QUOTA_BYTES / COVER_MAX_BYTES); // 174 covers of 120 000 bytes
    const buf = Buffer.alloc(COVER_MAX_BYTES, 0x41);
    for (let i = 0; i < count; i++) {
      const t = await insertTrip(u.id, { name: `T${i}` });
      const v = i.toString(16).padStart(16, '0');
      await q(`INSERT INTO trip_covers (trip_id, content_type, data, width, height, version) VALUES ($1, 'image/webp', $2, 640, 360, $3)`, [t.id, buf, v]);
      await q('UPDATE trips SET cover_version = $1 WHERE id = $2', [v, t.id]);
    }
    const res = await exportOf(u);
    expect(res.status).toBe(200);
    expect((res.body['trips'] as unknown[]).length).toBe(count);
    const size = new TextEncoder().encode(JSON.stringify(res.body, null, 2)).length;
    expect(size).toBeGreaterThan((count * COVER_MAX_BYTES * 4) / 3);
    expect(size).toBeLessThan(MAX_EXPORT_BYTES);
  }, 60_000);
});

describe('deleting the account removes the uploaded covers', () => {
  it("trip_covers rows of the person go with the account; another person's cover stays", async () => {
    const u = await signUp('ana@example.com');
    const other = await signUp('bob@example.com');
    const mine = await insertTrip(u.id);
    const theirs = await insertTrip(other.id);
    await giveCover(mine.id, 'aaaaaaaaaaaaaaaa');
    await giveCover(theirs.id, 'bbbbbbbbbbbbbbbb');
    expect((await q('SELECT count(*)::int AS n FROM trip_covers')).rows[0].n).toBe(2);

    const res = await call('DELETE', '/api/users/me', {
      sub: u.sub,
      body: { confirm: u.email },
      headers: { ...u.headers, 'x-test-iat': '4102444800', 'x-test-auth-age': '10' },
      env: kc.env,
    });
    expect(res.status).toBe(200);
    expect((await q('SELECT version FROM trip_covers')).rows).toEqual([{ version: 'bbbbbbbbbbbbbbbb' }]);
  });
});
