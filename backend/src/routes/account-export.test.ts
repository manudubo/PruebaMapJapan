import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';

vi.mock('../middleware/auth', () => import('../test-utils/fake-auth'));

import { closeDbPools } from '../db';
import app from '../index';
import { call } from '../test-utils/app';
import {
  closeTestPool,
  insertActivity,
  insertDay,
  insertDestination,
  insertHotel,
  insertTrip,
  resetDb,
  testPool,
} from '../test-utils/db';
import { installFakeKeycloak, kcId, type FakeKeycloak } from '../test-utils/fake-keycloak';
import { __resetRateLimitsForTests, __setRateLimitingEnabledForTests } from '../middleware/rate-limit';
import { __setDeletionStepHookForTests, setDeletionLedger } from '../account/deletion';
import { EXPORT_FORMAT, EXPORT_VERSION } from '../account/export';

// ACC-01: GET /api/users/me/export against a real Postgres.

let kc: FakeKeycloak;
let ledger: string[];

beforeEach(async () => {
  await resetDb();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  kc = installFakeKeycloak();
  ledger = [];
  setDeletionLedger({ record: async (sub) => void (ledger.includes(sub) || ledger.push(sub)) });
});
afterEach(() => {
  __setDeletionStepHookForTests(undefined);
  __setRateLimitingEnabledForTests(false);
  setDeletionLedger(null);
  kc.uninstall();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await closeDbPools();
  await closeTestPool();
});

/** Provision through the API so the row is what a real sign-in makes. */
async function signUp(email = 'ana@example.com') {
  const sub = kcId();
  kc.add(sub);
  const res = await call('GET', '/api/users/me', { sub, env: kc.env, headers: { 'x-test-email': email, 'x-test-name': 'Ana' } });
  expect(res.status).toBe(201);
  return { sub, email, id: (res.body['data'] as { id: number }).id, h: { 'x-test-email': email, 'x-test-name': 'Ana' } };
}

describe('GET /api/users/me/export', () => {
  async function seedTrip(userId: number) {
    const trip = await insertTrip(userId, { name: 'Japan', description: 'Spring', is_public: true, countries: ['JP'] });
    const dest = await insertDestination(trip.id, { city_name: 'Kyoto', country: 'Japan', lat: '35.0116000', lng: '135.7681000' });
    await insertHotel(dest.id, { name: 'Ryokan', url: 'https://example.org/h' });
    const day = await insertDay(dest.id, { date: '2026-03-02', label: 'Temples', color_hex: '#ff0000' });
    await insertActivity(day.id, { name: 'Fushimi Inari', lat: '34.9671000', lng: '135.7727000', notes: 'early', time: '07:00' });
    return trip;
  }

  it('a versioned JSON document with the profile and the trips, as an attachment, never cached', async () => {
    const u = await signUp();
    await seedTrip(u.id);
    const res = await app.request('/api/users/me/export', { headers: { 'x-test-sub': u.sub, 'x-test-email': u.email, 'x-test-name': 'Ana' } }, kc.env);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="travelmap-export-\d{4}-\d{2}-\d{2}\.json"$/);
    expect(res.headers.get('cache-control')).toBe('no-store');

    const doc = (await res.json()) as Record<string, any>;
    expect(doc['format']).toBe(EXPORT_FORMAT);
    expect(doc['version']).toBe(EXPORT_VERSION);
    expect(Number.isNaN(Date.parse(doc['exported_at']))).toBe(false);
    expect(doc['account']).toMatchObject({ email: u.email, name: 'Ana', preferences: {} });
    expect(doc['trips']).toHaveLength(1);
    expect(doc['trips'][0]).toMatchObject({ name: 'Japan', description: 'Spring', is_public: true, countries: ['JP'] });
    const dest = doc['trips'][0].destinations[0];
    expect(dest).toMatchObject({ city: 'Kyoto', country: 'Japan', lat: 35.0116, lng: 135.7681 });
    expect(dest.hotel).toMatchObject({ name: 'Ryokan', url: 'https://example.org/h' });
    expect(dest.days[0]).toMatchObject({ date: '2026-03-02', label: 'Temples', color: '#ff0000' });
    expect(dest.days[0].activities[0]).toMatchObject({ name: 'Fushimi Inari', lat: 34.9671, lng: 135.7727, notes: 'early', time: '07:00' });
  });

  it('has no slug, no internal id, no Keycloak id, no epoch and nothing of the deletion machinery', async () => {
    const u = await signUp();
    const trip = await seedTrip(u.id);
    const slug = (await testPool().query('SELECT public_slug FROM trips WHERE id = $1', [trip.id])).rows[0].public_slug as string;
    const res = await call('GET', '/api/users/me/export', { sub: u.sub, env: kc.env, headers: u.h });
    const text = JSON.stringify(res.body);
    expect(text).not.toContain(slug);
    expect(text).not.toContain(u.sub);
    for (const key of ['"id"', 'keycloak_id', 'public_slug', 'slug', 'user_id', 'trip_id', 'destination_id', 'day_id', 'tokens_valid_after', 'claims_issued_at', 'deletion_', 'code_hash', 'password']) {
      expect(text, key).not.toContain(key);
    }
  });

  it('only the caller\'s rows: two people, two exports', async () => {
    const a = await signUp('ana@example.com');
    const b = await signUp('bob@example.com');
    await insertTrip(a.id, { name: 'Ana trip' });
    await insertTrip(b.id, { name: 'Bob trip' });
    const ra = await call('GET', '/api/users/me/export', { sub: a.sub, env: kc.env, headers: a.h });
    const rb = await call('GET', '/api/users/me/export', { sub: b.sub, env: kc.env, headers: b.h });
    expect(JSON.stringify(ra.body)).toContain('Ana trip');
    expect(JSON.stringify(ra.body)).not.toContain('Bob trip');
    expect(JSON.stringify(ra.body)).not.toContain('bob@example.com');
    expect(JSON.stringify(rb.body)).toContain('Bob trip');
    expect(JSON.stringify(rb.body)).not.toContain('Ana trip');
  });

  it('an account with nothing is an empty list, not an error', async () => {
    const u = await signUp();
    const res = await call('GET', '/api/users/me/export', { sub: u.sub, env: kc.env, headers: u.h });
    expect(res.status).toBe(200);
    expect(res.body['trips']).toEqual([]);
  });

  it('works for an account whose e-mail is not verified yet (it only hands back the person\'s own data)', async () => {
    const u = await signUp();
    const res = await call('GET', '/api/users/me/export', { sub: u.sub, env: kc.env, headers: { 'x-test-email-verified': 'false' } });
    expect(res.status).toBe(200);
  });

  it('401 without a token; 401 token_revoked for a token older than the epoch', async () => {
    const u = await signUp();
    expect((await call('GET', '/api/users/me/export', { env: kc.env })).status).toBe(401);
    await testPool().query(`UPDATE users SET tokens_valid_after = now() WHERE id = $1`, [u.id]);
    const res = await call('GET', '/api/users/me/export', { sub: u.sub, env: kc.env });
    expect(res.status).toBe(401);
    expect(res.body['code']).toBe('token_revoked');
  });

  it('5 per hour per person', async () => {
    const u = await signUp();
    __resetRateLimitsForTests();
    __setRateLimitingEnabledForTests(true);
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await call('GET', '/api/users/me/export', { sub: u.sub, env: kc.env })).status);
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
  });
});

describe('GET /api/users/me: the profile never shows the deletion marker', () => {
  it('no deletion_* field in the profile', async () => {
    const u = await signUp();
    const res = await call('GET', '/api/users/me', { sub: u.sub, env: kc.env });
    expect(Object.keys(res.body['data'] as object).filter((k) => k.startsWith('deletion_'))).toEqual([]);
  });
});

