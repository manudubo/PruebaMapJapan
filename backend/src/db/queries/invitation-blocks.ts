import { and, asc, eq } from 'drizzle-orm';
import type { Db } from '../index';
import { invitationBlocks, tripCollaborators, tripTransfers, users } from '../schema';

// ---------------------------------------------------------------------------
// "Stop inviting me" (COLLAB-02, docs/design/COLLABORATION.md section 13.2).
//
// Two switches, both the invitee's: block one owner (a row here) and block everyone (users.block_all_invitations).
// The check that stops an invitation lives INSIDE the statement that creates it (collaborators.ts, inviteByEmail),
// next to the "does this account exist" check, so a blocked invitation is simply a row that is not inserted and the
// owner's answer is the same in every case. These are the invitee's own reads and writes; every one is scoped by
// the caller's user id, so a wrong id changes nothing.
// ---------------------------------------------------------------------------

export interface BlockedOwner {
  /** The block's own id (what Unblock sends), not the owner's user id. */
  id: number;
  /** The owner's display name, which the invitee already saw on the invitation. */
  name: string;
  created_at: Date;
}

export interface InvitationBlocks {
  block_all: boolean;
  /** The person's switch for invitation e-mails (COLLAB-02, users.collab_emails). */
  email_notifications: boolean;
  owners: BlockedOwner[];
}

export async function getInvitationBlocks(db: Db, userId: number): Promise<InvitationBlocks> {
  const [me] = await db.select({ block_all: users.block_all_invitations, email: users.collab_emails }).from(users).where(eq(users.id, userId)).limit(1);
  const owners = await db
    .select({ id: invitationBlocks.id, name: users.name, created_at: invitationBlocks.created_at })
    .from(invitationBlocks)
    .innerJoin(users, eq(users.id, invitationBlocks.blocked_user_id))
    .where(eq(invitationBlocks.user_id, userId))
    .orderBy(asc(invitationBlocks.created_at), asc(invitationBlocks.id));
  return { block_all: me?.block_all ?? false, email_notifications: me?.email ?? true, owners };
}

/**
 * Block (or stop blocking) invitations from everyone. Switching it ON also withdraws every invitation that is
 * still pending for this person: they asked not to be invited, and a leftover in their list would contradict that.
 * Accepted memberships stay (leaving a trip is its own action).
 */
export async function setBlockAll(db: Db, userId: number, value: boolean): Promise<void> {
  await db.update(users).set({ block_all_invitations: value, updated_at: new Date() }).where(eq(users.id, userId));
  if (value) {
    await db
      .delete(tripCollaborators)
      .where(and(eq(tripCollaborators.user_id, userId), eq(tripCollaborators.status, 'pending')));
    // An open offer to hand a trip to this person is the same kind of unwanted push: withdraw it too.
    await db.delete(tripTransfers).where(eq(tripTransfers.to_user_id, userId));
  }
}

/**
 * Decline AND block: the owner of the caller's own pending invitation `invitationId` can no longer invite them.
 * The block row is written first (so nothing new can arrive while the old ones are removed), then every pending
 * invitation from that owner to the caller is deleted. False when the invitation is not the caller's own pending
 * one (the same "not found" as any other invitation id).
 */
export async function blockInviterOf(db: Db, invitationId: number, userId: number): Promise<boolean> {
  const [inv] = await db
    .select({ owner: tripCollaborators.invited_by })
    .from(tripCollaborators)
    .where(
      and(
        eq(tripCollaborators.id, invitationId),
        eq(tripCollaborators.user_id, userId),
        eq(tripCollaborators.status, 'pending'),
      ),
    )
    .limit(1);
  if (!inv) return false;
  await db
    .insert(invitationBlocks)
    .values({ user_id: userId, blocked_user_id: inv.owner })
    .onConflictDoNothing({ target: [invitationBlocks.user_id, invitationBlocks.blocked_user_id] });
  await db
    .delete(tripCollaborators)
    .where(
      and(
        eq(tripCollaborators.user_id, userId),
        eq(tripCollaborators.invited_by, inv.owner),
        eq(tripCollaborators.status, 'pending'),
      ),
    );
  await db.delete(tripTransfers).where(and(eq(tripTransfers.to_user_id, userId), eq(tripTransfers.from_user_id, inv.owner)));
  return true;
}

/** Stop blocking one owner. Scoped to the caller's own blocks. Nothing is recreated: the owner has to invite again. */
export async function unblockOwner(db: Db, blockId: number, userId: number): Promise<boolean> {
  const rows = await db
    .delete(invitationBlocks)
    .where(and(eq(invitationBlocks.id, blockId), eq(invitationBlocks.user_id, userId)))
    .returning();
  return rows.length > 0;
}
