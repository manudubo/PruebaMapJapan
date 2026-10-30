import { and, eq, isNotNull, or } from 'drizzle-orm';
import type { Db } from '../index';
import { activities, days, destinations, tripCollaborators, trips } from '../schema';
import type { Destination } from './destinations';
import type { Day } from './days';
import type { Activity } from './activities';
import { can, type Action, type Forbidden, type NotFound, type Role } from './access';

// ---------------------------------------------------------------------------
// Authorization cascade (trip → destination → day → activity) in ONE query (M-02, COLLAB-01).
//
// The trip row is LEFT JOINed to the caller's accepted collaborator row and to each child *constrained
// to its parent*, and the trip is matched on (id, owner-or-accepted-collaborator) together:
//   - trip missing                          → not_found
//   - trip the caller has no role on        → not_found (SEC-22)
//   - child missing or under another parent → not_found
//   - caller has a role but not for `action`→ forbidden (403)
// Every route resolves the caller's role HERE, once, with the action it is about to perform; the
// role → action table is db/queries/access.ts. There is no second query for the role, so no gap
// between the check and the use.
//
// SEC-22: a caller with NO role on a trip must not be able to tell it from a missing one, so for them
// there is deliberately no "forbidden". Only someone who is already the owner or an accepted
// collaborator can receive a 403, and they know the trip exists.
// ---------------------------------------------------------------------------

export type OwnershipError = NotFound | Forbidden;

// Never matches a serial id; lets every level be joined unconditionally.
const NO_ID = -1;

interface Chain {
  tripId: number;
  role: Role;
  dest: Destination | null;
  day: Day | null;
  act: Activity | null;
}

async function resolveChain(
  db: Db,
  userId: number,
  tripId: number,
  action: Action,
  destId?: number,
  dayId?: number,
  actId?: number,
): Promise<OwnershipError | Chain> {
  const rows = await db
    .select({
      tripId: trips.id,
      ownerId: trips.user_id,
      collaboratorRole: tripCollaborators.role,
      dest: destinations,
      day: days,
      act: activities,
    })
    .from(trips)
    .leftJoin(
      tripCollaborators,
      and(
        eq(tripCollaborators.trip_id, trips.id),
        eq(tripCollaborators.user_id, userId),
        eq(tripCollaborators.status, 'accepted'),
      ),
    )
    .leftJoin(
      destinations,
      and(eq(destinations.id, destId ?? NO_ID), eq(destinations.trip_id, trips.id)),
    )
    .leftJoin(days, and(eq(days.id, dayId ?? NO_ID), eq(days.destination_id, destinations.id)))
    .leftJoin(activities, and(eq(activities.id, actId ?? NO_ID), eq(activities.day_id, days.id)))
    .where(and(eq(trips.id, tripId), or(eq(trips.user_id, userId), isNotNull(tripCollaborators.id))))
    .limit(1);

  const row = rows[0];
  if (!row) return { error: 'not_found' };
  const role: Role = row.ownerId === userId ? 'owner' : (row.collaboratorRole as Role);
  if (!can(role, action)) return { error: 'forbidden', role };
  return { tripId: row.tripId, role, dest: row.dest, day: row.day, act: row.act };
}

/** The caller may do `action` on the trip. */
export async function resolveTrip(
  db: Db,
  tripId: number,
  userId: number,
  action: Action,
): Promise<OwnershipError | { tripId: number; role: Role }> {
  const r = await resolveChain(db, userId, tripId, action);
  if ('error' in r) return r;
  return { tripId, role: r.role };
}

export async function resolveDestination(
  db: Db,
  tripId: number,
  destId: number,
  userId: number,
  action: Action,
): Promise<OwnershipError | { dest: Destination; role: Role }> {
  const r = await resolveChain(db, userId, tripId, action, destId);
  if ('error' in r) return r;
  if (!r.dest) return { error: 'not_found' };
  return { dest: r.dest, role: r.role };
}

export async function resolveDay(
  db: Db,
  tripId: number,
  destId: number,
  dayId: number,
  userId: number,
  action: Action,
): Promise<OwnershipError | { dest: Destination; day: Day; role: Role }> {
  const r = await resolveChain(db, userId, tripId, action, destId, dayId);
  if ('error' in r) return r;
  if (!r.dest || !r.day) return { error: 'not_found' };
  return { dest: r.dest, day: r.day, role: r.role };
}

export async function resolveActivity(
  db: Db,
  tripId: number,
  destId: number,
  dayId: number,
  actId: number,
  userId: number,
  action: Action,
): Promise<OwnershipError | { dest: Destination; day: Day; act: Activity; role: Role }> {
  const r = await resolveChain(db, userId, tripId, action, destId, dayId, actId);
  if ('error' in r) return r;
  if (!r.dest || !r.day || !r.act) return { error: 'not_found' };
  return { dest: r.dest, day: r.day, act: r.act, role: r.role };
}

/**
 * A day of trip `tripId` (any of its destinations) the caller may `action` on: the target of a
 * cross-day move. Same SEC-22 rule: missing, no role, or in another trip all answer not_found.
 */
export async function resolveTripDay(
  db: Db,
  tripId: number,
  dayId: number,
  userId: number,
  action: Action,
): Promise<OwnershipError | { day: Day; role: Role }> {
  const rows = await db
    .select({ day: days, ownerId: trips.user_id, collaboratorRole: tripCollaborators.role })
    .from(days)
    .innerJoin(destinations, eq(destinations.id, days.destination_id))
    .innerJoin(trips, eq(trips.id, destinations.trip_id))
    .leftJoin(
      tripCollaborators,
      and(
        eq(tripCollaborators.trip_id, trips.id),
        eq(tripCollaborators.user_id, userId),
        eq(tripCollaborators.status, 'accepted'),
      ),
    )
    .where(
      and(
        eq(days.id, dayId),
        eq(trips.id, tripId),
        or(eq(trips.user_id, userId), isNotNull(tripCollaborators.id)),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row) return { error: 'not_found' };
  const role: Role = row.ownerId === userId ? 'owner' : (row.collaboratorRole as Role);
  if (!can(role, action)) return { error: 'forbidden', role };
  return { day: row.day, role };
}
