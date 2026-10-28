import { describe, it, expect, beforeEach, afterAll } from 'vitest';

// Real routes + real Postgres; only JWT verification is faked (ARCH-03).
import { vi } from 'vitest';
vi.mock('../middleware/auth', () => import('../test-utils/fake-auth'));

import app from '../index';
import { closeDbPools } from '../db';
import { call, snapshotDb } from '../test-utils/app';
import {
  closeTestPool,
  insertActivity,
  insertDay,
  insertDestination,
  insertHotel,
  insertTrip,
  insertUser,
  resetDb,
  testPool,
} from '../test-utils/db';

// ---------------------------------------------------------------------------
// COLLAB-01: the role x action matrix for EVERY /api/trips route.
//
// Roles: owner, editor, viewer (accepted collaborators), pending (invited, not accepted yet), stranger
// (no relation), anonymous. The expectations below are written out by hand and deliberately do NOT import
// the permission table from the code under test.
//
// The last describe fails when a route is added to routes/trips.ts without being added here.
// ---------------------------------------------------------------------------

beforeEach(resetDb);
afterAll(async () => {
  await closeDbPools();
  await closeTestPool();
});

type Caller = 'owner' | 'editor' | 'viewer' | 'pending' | 'stranger';
type Need = 'read' | 'edit_content' | 'edit_trip' | 'share' | 'manage_collaborators' | 'delete_trip';

/** Who may do what, written independently of backend/src/db/queries/access.ts. */
const MAY: Record<Caller, readonly Need[]> = {
  owner: ['read', 'edit_content', 'edit_trip', 'share', 'manage_collaborators', 'delete_trip'],
  editor: ['read', 'edit_content'],
  viewer: ['read'],
  pending: [],
  stranger: [],
};

interface World {
  tripId: number;
  destId: number;
  dayId: number;
  day2Id: number;
  actId: number;
  act2Id: number;
  /** collaborators row of the pending invitee (the owner's target for PATCH / DELETE). */
  pendingRowId: number;
  /** collaborators row of the viewer. */
  viewerRowId: number;
  /** a trip of the owner that nobody collaborates on. */
  otherTripId: number;
}

async function user(sub: string) {
  return insertUser({
    keycloak_id: sub,
    email: `${sub}@example.com`,
    name: sub,
    email_verified_at: new Date(),
  });
}

async function addCollaborator(tripId: number, userId: number, role: string, status: string, invitedBy: number) {
  const { rows } = await testPool().query(
    `INSERT INTO trip_collaborators (trip_id, user_id, role, status, invited_by, accepted_at)
     VALUES ($1, $2, $3, $4, $5, CASE WHEN $4 = 'accepted' THEN now() END) RETURNING id`,
    [tripId, userId, role, status, invitedBy],
  );
  return rows[0].id as number;
}

async function world(): Promise<World> {
  const owner = await user('owner');
  const editor = await user('editor');
  const viewer = await user('viewer');
  const pending = await user('pending');
  await user('stranger');

  const trip = await insertTrip(owner.id);
  const dest = await insertDestination(trip.id);
  await insertHotel(dest.id);
  const day = await insertDay(dest.id);
  const day2 = await insertDay(dest.id, { date: '2026-03-02' });
  const act = await insertActivity(day.id, { order_index: 0 });
  const act2 = await insertActivity(day.id, { order_index: 1 });
  const other = await insertTrip(owner.id);

  await addCollaborator(trip.id, editor.id, 'editor', 'accepted', owner.id);
  const viewerRowId = await addCollaborator(trip.id, viewer.id, 'viewer', 'accepted', owner.id);
  const pendingRowId = await addCollaborator(trip.id, pending.id, 'editor', 'pending', owner.id);

  return {
    tripId: trip.id,
    destId: dest.id,
    dayId: day.id,
    day2Id: day2.id,
    actId: act.id,
    act2Id: act2.id,
    pendingRowId,
    viewerRowId,
    otherTripId: other.id,
  };
}

interface Row {
  method: string;
  /** Express-style template exactly as Hono reports it in app.routes. */
  template: string;
  /** The permission the route needs, or 'self' for routes that are about the caller's own account. */
  needs: Need | 'self' | 'member';
  label?: string;
  body?: (w: World) => unknown;
  /** Status when allowed. */
  ok: number;
}

const T = '/api/trips/:tripId';
const D = `${T}/destinations/:destId`;
const Y = `${D}/days/:dayId`;
const A = `${Y}/activities/:actId`;

const ROWS: Row[] = [
  // The caller's own account
  { method: 'GET', template: '/api/trips', needs: 'self', ok: 200 },
  { method: 'POST', template: '/api/trips', needs: 'self', ok: 201, body: () => ({ name: 'Mine' }) },
  { method: 'GET', template: '/api/trips/shared', needs: 'self', ok: 200 },
  { method: 'GET', template: '/api/trips/invitations', needs: 'self', ok: 200 },
  { method: 'POST', template: '/api/trips/invitations/:invitationId/accept', needs: 'self', ok: 200 },
  { method: 'POST', template: '/api/trips/invitations/:invitationId/decline', needs: 'self', ok: 200 },
  // Trip
  { method: 'GET', template: T, needs: 'read', ok: 200 },
  { method: 'PATCH', template: T, needs: 'edit_trip', label: 'name', ok: 200, body: () => ({ name: 'Renamed' }) },
  { method: 'PATCH', template: T, needs: 'share', label: 'visibility', ok: 200, body: () => ({ is_public: true }) },
  { method: 'DELETE', template: T, needs: 'delete_trip', ok: 200 },
  // Destinations
  { method: 'GET', template: `${T}/destinations`, needs: 'read', ok: 200 },
  { method: 'POST', template: `${T}/destinations`, needs: 'edit_content', ok: 201, body: () => ({ city_name: 'Nara', country: 'Japan' }) },
  { method: 'PATCH', template: D, needs: 'edit_content', ok: 200, body: () => ({ city_name: 'Renamed' }) },
  { method: 'DELETE', template: D, needs: 'edit_content', ok: 200 },
  // Days
  { method: 'GET', template: `${D}/days`, needs: 'read', ok: 200 },
  { method: 'POST', template: `${D}/days`, needs: 'edit_content', ok: 201, body: () => ({ date: '2026-03-09' }) },
  { method: 'PATCH', template: Y, needs: 'edit_content', ok: 200, body: () => ({ label: 'Renamed' }) },
  { method: 'DELETE', template: Y, needs: 'edit_content', ok: 200 },
  // Activities
  { method: 'GET', template: `${Y}/activities`, needs: 'read', ok: 200 },
  { method: 'POST', template: `${Y}/activities`, needs: 'edit_content', ok: 201, body: () => ({ name: 'Temple' }) },
  { method: 'POST', template: `${Y}/activities/reorder`, needs: 'edit_content', ok: 200, body: (w) => ({ ordered_ids: [w.act2Id, w.actId] }) },
  { method: 'POST', template: `${A}/move`, needs: 'edit_content', ok: 200, body: (w) => ({ target_day_id: w.day2Id }) },
  { method: 'PATCH', template: A, needs: 'edit_content', ok: 200, body: () => ({ name: 'Renamed' }) },
  { method: 'DELETE', template: A, needs: 'edit_content', ok: 200 },
  // Hotel
  { method: 'GET', template: `${D}/hotel`, needs: 'read', ok: 200 },
  { method: 'PUT', template: `${D}/hotel`, needs: 'edit_content', ok: 200, body: () => ({ name: 'Ryokan' }) },
  { method: 'DELETE', template: `${D}/hotel`, needs: 'edit_content', ok: 200 },
  // Collaborators
  { method: 'GET', template: `${T}/collaborators`, needs: 'read', ok: 200 },
  { method: 'POST', template: `${T}/collaborators`, needs: 'manage_collaborators', ok: 202, body: () => ({ email: 'nobody@example.com', role: 'viewer' }) },
  { method: 'PATCH', template: `${T}/collaborators/:collaboratorId`, needs: 'manage_collaborators', ok: 200, body: () => ({ role: 'viewer' }) },
  { method: 'DELETE', template: `${T}/collaborators/:collaboratorId`, needs: 'manage_collaborators', ok: 200 },
  { method: 'DELETE', template: `${T}/membership`, needs: 'member', ok: 200 },
];

function fill(template: string, w: World, tripId = w.tripId): string {
  return template
    .replace(':tripId', String(tripId))
    .replace(':destId', String(w.destId))
    .replace(':dayId', String(w.dayId))
    .replace(':actId', String(w.actId))
    .replace(':collaboratorId', String(w.pendingRowId))
    .replace(':invitationId', String(w.pendingRowId));
}

const MISSING_TRIP = 999_999;
const tripRows = ROWS.filter((r) => r.needs !== 'self');
const name = (r: Row) => `${r.method} ${r.template}${r.label ? ` (${r.label})` : ''}`;

describe('role x action matrix over every /api/trips route (COLLAB-01)', () => {
  describe.each(tripRows.map((r) => [name(r), r] as const))('%s', (_n, row) => {
    it('401 without authentication, nothing written', async () => {
      const w = await world();
      const before = await snapshotDb();
      const res = await call(row.method, fill(row.template, w), { body: row.body?.(w) });
      expect(res.status).toBe(401);
      expect(await snapshotDb()).toBe(before);
    });

    it.each(['owner', 'editor', 'viewer'] as Caller[])('%s', async (caller) => {
      const w = await world();
      const before = await snapshotDb();
      const res = await call(row.method, fill(row.template, w), { sub: caller, body: row.body?.(w) });

      if (row.needs === 'member') {
        // Leaving is for collaborators; the owner has nothing to leave.
        if (caller === 'owner') {
          expect(res.status).toBe(403);
          expect(res.body['code']).toBe('owner_cannot_leave');
          expect(await snapshotDb()).toBe(before);
        } else {
          expect(res.status).toBe(row.ok);
        }
        return;
      }

      if (MAY[caller].includes(row.needs as Need)) {
        expect(res.status, JSON.stringify(res.body)).toBe(row.ok);
      } else {
        // A member knows the trip exists: 403, with a code the UI can show, and no write.
        expect(res.status, JSON.stringify(res.body)).toBe(403);
        expect(res.body).toMatchObject({ success: false, code: 'insufficient_role', role: caller });
        expect(await snapshotDb()).toBe(before);
      }
    });

    // SEC-22: no role at all is indistinguishable from "does not exist".
    it.each(['pending', 'stranger'] as Caller[])('%s: 404 identical to a missing trip, nothing written', async (caller) => {
      const w = await world();
      const before = await snapshotDb();
      const res = await call(row.method, fill(row.template, w), { sub: caller, body: row.body?.(w) });
      const missing = await call(row.method, fill(row.template, w, MISSING_TRIP), { sub: caller, body: row.body?.(w) });
      expect(res.status).toBe(404);
      expect(res.body).toEqual(missing.body);
      expect(await snapshotDb()).toBe(before);
    });

    it("an editor or viewer of ANOTHER trip gets 404 here (a role is per trip)", async () => {
      const w = await world();
      const before = await snapshotDb();
      // `editor` collaborates on tripId only; otherTripId is the owner's second trip.
      const res = await call(row.method, fill(row.template, w, w.otherTripId), { sub: 'editor', body: row.body?.(w) });
      expect(res.status).toBe(404);
      expect(await snapshotDb()).toBe(before);
    });
  });
});

describe('every /api/trips route is in the matrix (COLLAB-01)', () => {
  const real = new Set<string>();
  for (const r of app.routes) {
    if (r.method === 'ALL' || r.path.includes('*') || !r.path.startsWith('/api/trips')) continue;
    real.add(`${r.method} ${r.path}`);
  }

  it('finds the trips router', () => {
    expect(real.size).toBeGreaterThan(30);
  });

  it('no route exists that the matrix does not name (add new routes to ROWS with the permission they need)', () => {
    const named = new Set(ROWS.map((r) => `${r.method} ${r.template}`));
    expect([...real].filter((k) => !named.has(k)).sort()).toEqual([]);
  });

  it('the matrix names no route that no longer exists', () => {
    expect([...new Set(ROWS.map((r) => `${r.method} ${r.template}`))].filter((k) => !real.has(k)).sort()).toEqual([]);
  });
});
