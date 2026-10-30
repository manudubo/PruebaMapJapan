import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { Db } from '../index';
import { tripCollaborators, trips, users } from '../schema';
import type { CollaboratorRole } from './access';

// ---------------------------------------------------------------------------
// Collaborators (COLLAB-01). Authorization for the trip itself lives in ownership.ts / access.ts; these
// are the queries behind the invitation and membership routes. Every write is scoped by the id of the
// person allowed to make it (the trip for the owner's actions, user_id for the invitee's), so a wrong id
// changes nothing instead of changing somebody else's row.
// ---------------------------------------------------------------------------

/** Ceilings that keep one owner from turning invitations into spam. */
export const COLLABORATOR_LIMITS = {
  /** Members plus pending invitations on one trip. */
  perTrip: 10,
  /** Pending invitations an owner has outstanding across all trips. */
  pendingPerOwner: 20,
} as const;

export type LimitReached = 'trip_members' | 'pending_invitations';

/** Which ceiling (if any) stops the owner from sending one more invitation for `tripId`. */
export async function invitationLimitReached(db: Db, tripId: number, ownerId: number): Promise<LimitReached | null> {
  const [row] = await db
    .select({
      onTrip: sql<number>`count(*) filter (where ${tripCollaborators.trip_id} = ${tripId})::int`,
      pending: sql<number>`count(*) filter (where ${tripCollaborators.invited_by} = ${ownerId} and ${tripCollaborators.status} = 'pending')::int`,
    })
    .from(tripCollaborators)
    .where(
      sql`${tripCollaborators.trip_id} = ${tripId} or (${tripCollaborators.invited_by} = ${ownerId} and ${tripCollaborators.status} = 'pending')`,
    );
  if ((row?.onTrip ?? 0) >= COLLABORATOR_LIMITS.perTrip) return 'trip_members';
  if ((row?.pending ?? 0) >= COLLABORATOR_LIMITS.pendingPerOwner) return 'pending_invitations';
  return null;
}

/**
 * Invite the registered, e-mail-verified account that owns `email` to `tripId`.
 *
 * ONE statement whether or not the address matches anything: an unknown or unverified address, the
 * owner's own address, and an existing invitation or membership all insert zero rows, and the caller
 * answers the same thing in every case (the form must not be an account-existence oracle). A duplicate
 * never changes the existing row's role or status (use updateCollaboratorRole for that).
 */
export async function inviteByEmail(
  db: Db,
  args: { tripId: number; ownerId: number; email: string; role: CollaboratorRole },
): Promise<void> {
  const email = args.email.trim().toLowerCase();
  await db.execute(sql`
    INSERT INTO trip_collaborators (trip_id, user_id, role, invited_by)
    SELECT ${args.tripId}::int, u.id, ${args.role}, ${args.ownerId}::int
      FROM users u
     WHERE lower(u.email) = ${email}
       AND u.email <> ''
       AND u.email_verified_at IS NOT NULL
       AND u.id <> ${args.ownerId}::int
    ON CONFLICT (trip_id, user_id) DO NOTHING`);
}

export interface CollaboratorForOwner {
  id: number;
  name: string;
  email: string;
  role: CollaboratorRole;
  status: 'pending' | 'accepted';
  created_at: Date;
  accepted_at: Date | null;
}

/** The owner's view: everyone invited, pending ones included, with e-mail addresses. */
export async function listCollaboratorsForOwner(db: Db, tripId: number): Promise<CollaboratorForOwner[]> {
  return db
    .select({
      id: tripCollaborators.id,
      name: users.name,
      email: users.email,
      role: tripCollaborators.role,
      status: tripCollaborators.status,
      created_at: tripCollaborators.created_at,
      accepted_at: tripCollaborators.accepted_at,
    })
    .from(tripCollaborators)
    .innerJoin(users, eq(users.id, tripCollaborators.user_id))
    .where(eq(tripCollaborators.trip_id, tripId))
    .orderBy(asc(tripCollaborators.created_at), asc(tripCollaborators.id));
}

export interface CollaboratorForMember {
  name: string;
  role: CollaboratorRole;
}

/**
 * A member's view: accepted members by display name and role only. No e-mail addresses, no ids and no
 * pending invitations (the owner invited them; an invitee who has not accepted is not a member yet).
 */
export async function listMembersForMember(db: Db, tripId: number): Promise<CollaboratorForMember[]> {
  return db
    .select({ name: users.name, role: tripCollaborators.role })
    .from(tripCollaborators)
    .innerJoin(users, eq(users.id, tripCollaborators.user_id))
    .where(and(eq(tripCollaborators.trip_id, tripId), eq(tripCollaborators.status, 'accepted')))
    .orderBy(asc(tripCollaborators.accepted_at), asc(tripCollaborators.id));
}

export async function getTripOwnerName(db: Db, tripId: number): Promise<string | undefined> {
  const [row] = await db
    .select({ name: users.name })
    .from(trips)
    .innerJoin(users, eq(users.id, trips.user_id))
    .where(eq(trips.id, tripId))
    .limit(1);
  return row?.name;
}

/** Change a collaborator's role. Scoped to the trip: another trip's row id changes nothing. */
export async function updateCollaboratorRole(
  db: Db,
  tripId: number,
  collaboratorId: number,
  role: CollaboratorRole,
): Promise<{ id: number; role: CollaboratorRole; status: 'pending' | 'accepted' } | undefined> {
  const [row] = await db
    .update(tripCollaborators)
    .set({ role })
    .where(and(eq(tripCollaborators.id, collaboratorId), eq(tripCollaborators.trip_id, tripId)))
    .returning();
  return row && { id: row.id, role: row.role, status: row.status };
}

/** Owner removes a collaborator or withdraws an invitation. True when a row was removed. */
export async function removeCollaborator(db: Db, tripId: number, collaboratorId: number): Promise<boolean> {
  const rows = await db
    .delete(tripCollaborators)
    .where(and(eq(tripCollaborators.id, collaboratorId), eq(tripCollaborators.trip_id, tripId)))
    .returning();
  return rows.length > 0;
}

/** A member leaves. Only an accepted membership of the caller is removed. True when one was. */
export async function leaveTrip(db: Db, tripId: number, userId: number): Promise<boolean> {
  const rows = await db
    .delete(tripCollaborators)
    .where(
      and(
        eq(tripCollaborators.trip_id, tripId),
        eq(tripCollaborators.user_id, userId),
        eq(tripCollaborators.status, 'accepted'),
      ),
    )
    .returning();
  return rows.length > 0;
}

export interface MyInvitation {
  id: number;
  trip_id: number;
  trip_name: string;
  role: CollaboratorRole;
  /** Display name of the trip's owner (the person who invited), never an e-mail. */
  invited_by_name: string;
  created_at: Date;
}

/** Invitations waiting for `userId`, newest first. Visible only to the invited user. */
export async function listMyInvitations(db: Db, userId: number): Promise<MyInvitation[]> {
  return db
    .select({
      id: tripCollaborators.id,
      trip_id: trips.id,
      trip_name: trips.name,
      role: tripCollaborators.role,
      invited_by_name: users.name,
      created_at: tripCollaborators.created_at,
    })
    .from(tripCollaborators)
    .innerJoin(trips, eq(trips.id, tripCollaborators.trip_id))
    .innerJoin(users, eq(users.id, tripCollaborators.invited_by))
    .where(and(eq(tripCollaborators.user_id, userId), eq(tripCollaborators.status, 'pending')))
    .orderBy(desc(tripCollaborators.created_at), desc(tripCollaborators.id));
}

/** Accept an invitation addressed to `userId`. Anything else (not theirs, already answered) → undefined. */
export async function acceptInvitation(
  db: Db,
  invitationId: number,
  userId: number,
): Promise<{ trip_id: number; role: CollaboratorRole } | undefined> {
  const [row] = await db
    .update(tripCollaborators)
    .set({ status: 'accepted', accepted_at: new Date() })
    .where(
      and(
        eq(tripCollaborators.id, invitationId),
        eq(tripCollaborators.user_id, userId),
        eq(tripCollaborators.status, 'pending'),
      ),
    )
    .returning();
  return row && { trip_id: row.trip_id, role: row.role };
}

/** Decline (delete) a pending invitation addressed to `userId`. True when one was removed. */
export async function declineInvitation(db: Db, invitationId: number, userId: number): Promise<boolean> {
  const rows = await db
    .delete(tripCollaborators)
    .where(
      and(
        eq(tripCollaborators.id, invitationId),
        eq(tripCollaborators.user_id, userId),
        eq(tripCollaborators.status, 'pending'),
      ),
    )
    .returning();
  return rows.length > 0;
}
