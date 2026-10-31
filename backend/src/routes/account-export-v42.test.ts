import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';

vi.mock('../middleware/auth', () => import('../test-utils/fake-auth'));

import { closeDbPools } from '../db';
import { call } from '../test-utils/app';
import { closeTestPool, insertDestination, insertTrip, resetDb, testPool } from '../test-utils/db';
import { installFakeKeycloak, kcId, type FakeKeycloak } from '../test-utils/fake-keycloak';
import { setDeletionLedger } from '../account/deletion';
import { EXPORT_VERSION } from '../account/export';

// ACC-01-EXPORT-V42: the export carries the legs between stops, the owner's budget, the collaborators as role
// and dates only, and the state (never the token) of the calendar link. Real Postgres, fake Keycloak.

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

async function signUp(email: string, name: string) {
  const sub = kcId();
  kc.add(sub);
  const headers = { 'x-test-email': email, 'x-test-name': name };
  const res = await call('GET', '/api/users/me', { sub, env: kc.env, headers });
  expect(res.status).toBe(201);
  return { sub, id: (res.body['data'] as { id: number }).id, headers };
}

const TOKEN = 'A'.repeat(43);

async function richTrip(ownerId: number, collaboratorId: number) {
  const trip = await insertTrip(ownerId, { name: 'Rich' });
  const a = await insertDestination(trip.id, { city_name: 'Tokyo' });
  const b = await insertDestination(trip.id, { city_name: 'Kyoto' });
  const q = (text: string, params: unknown[]) => testPool().query(text, params);
  await q(
    `INSERT INTO transits (trip_id, from_destination_id, to_destination_id, mode, carrier, number, reference_code, depart_at, arrive_at, notes, order_index)
     VALUES ($1, $2, $3, 'train', 'JR', 'N700', 'ABC123', '2026-03-02 09:00:00', '2026-03-02 11:15:00', 'window seat', 0)`,
    [trip.id, a.id, b.id],
  );
  await q(`INSERT INTO trip_budgets (trip_id, base_currency) VALUES ($1, 'EUR')`, [trip.id]);
  await q(
    `INSERT INTO trip_expenses (trip_id, kind, category, description, amount_minor, currency, paid_on)
     VALUES ($1, 'actual', 'transport', 'Shinkansen', 1450000, 'JPY', '2026-03-02')`,
    [trip.id],
  );
  await q(`INSERT INTO trip_fx_rates (trip_id, currency, rate_e8, as_of) VALUES ($1, 'JPY', 620000, '2026-03-01')`, [trip.id]);
  await q(
    `INSERT INTO trip_collaborators (trip_id, user_id, role, invited_by, status, accepted_at) VALUES ($1, $2, 'editor', $3, 'accepted', now())`,
    [trip.id, collaboratorId, ownerId],
  );
  await q(`INSERT INTO trip_calendar_feeds (trip_id, token) VALUES ($1, $2)`, [trip.id, TOKEN]);
  return trip;
}

describe('GET /api/users/me/export, version 2', () => {
  it('has the legs, the budget, the collaborators and the calendar state of the owner\'s trip', async () => {
    const owner = await signUp('ana@example.com', 'Ana Owner');
    const guest = await signUp('guest@example.com', 'Gustavo Guest');
    await richTrip(owner.id, guest.id);

    const res = await call('GET', '/api/users/me/export', { sub: owner.sub, env: kc.env, headers: owner.headers });
    expect(res.status).toBe(200);
    expect(res.body['version']).toBe(EXPORT_VERSION);
    expect(EXPORT_VERSION).toBe(2);
    const trip = (res.body['trips'] as Record<string, any>[])[0]!;

    expect(trip['transits']).toEqual([
      expect.objectContaining({
        mode: 'train', carrier: 'JR', number: 'N700', from_stop: 0, to_stop: 1, from_city: 'Tokyo', to_city: 'Kyoto',
        reference_code: 'ABC123', notes: 'window seat',
      }),
    ]);
    expect(trip['transits'][0].depart_at).toContain('2026-03-02');
    expect(trip['budget']).toEqual({
      base_currency: 'EUR',
      expenses: [{ kind: 'actual', category: 'transport', description: 'Shinkansen', amount_minor: 1450000, currency: 'JPY', paid_on: '2026-03-02' }],
      exchange_rates: [{ currency: 'JPY', rate_e8: 620000, as_of: '2026-03-01' }],
    });
    expect(trip['collaborators']).toEqual([expect.objectContaining({ role: 'editor', status: 'accepted' })]);
    expect(trip['calendar_feed']).toEqual(expect.objectContaining({ enabled: true }));
  });

  it('never carries the calendar token, nor the name or e-mail of a collaborator, nor an id', async () => {
    const owner = await signUp('ana@example.com', 'Ana Owner');
    const guest = await signUp('guest@example.com', 'Gustavo Guest');
    await richTrip(owner.id, guest.id);
    const text = JSON.stringify((await call('GET', '/api/users/me/export', { sub: owner.sub, env: kc.env, headers: owner.headers })).body);
    for (const secret of [TOKEN, 'guest@example.com', 'Gustavo', guest.sub]) expect(text, secret).not.toContain(secret);
    for (const key of ['"id"', 'trip_id', 'user_id', 'invited_by', 'destination_id', 'token']) expect(text, key).not.toContain(key);
  });

  it('a trip without budget, legs, collaborators or calendar link has empty values, not missing keys', async () => {
    const owner = await signUp('ana@example.com', 'Ana Owner');
    await insertTrip(owner.id, { name: 'Plain' });
    const res = await call('GET', '/api/users/me/export', { sub: owner.sub, env: kc.env, headers: owner.headers });
    const trip = (res.body['trips'] as Record<string, any>[])[0]!;
    expect(trip['transits']).toEqual([]);
    expect(trip['budget']).toBeNull();
    expect(trip['collaborators']).toEqual([]);
    expect(trip['calendar_feed']).toBeNull();
  });

  it('a collaborator\'s own export does not contain the trip they were invited to', async () => {
    const owner = await signUp('ana@example.com', 'Ana Owner');
    const guest = await signUp('guest@example.com', 'Gustavo Guest');
    await richTrip(owner.id, guest.id);
    const res = await call('GET', '/api/users/me/export', { sub: guest.sub, env: kc.env, headers: guest.headers });
    expect(res.body['trips']).toEqual([]);
    expect(JSON.stringify(res.body)).not.toContain('Rich');
  });
});
