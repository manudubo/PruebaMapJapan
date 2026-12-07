import { and, eq, isNull, sql } from 'drizzle-orm';
import { materializeEmailInvitations } from './email-invitations';
import type { Db } from '../index';
import { emailOtpCodes, users } from '../schema';
import { isUniqueViolation } from '../pg-errors';
import { log } from '../../observability/logger';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;

export type CreateUserData = {
  keycloak_id: string;
  email: string;
  name: string;
  avatar_url?: string | null;
  preferences?: Record<string, unknown>;
};

export type UpdateUserData = Partial<{
  email: string;
  name: string;
  avatar_url: string | null;
  preferences: Record<string, unknown>;
  email_verified_at: Date | null;
  claims_issued_at: Date | null;
}>;

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

/**
 * Look up a user by their Keycloak subject identifier.
 * Returns `undefined` if not found.
 */
export async function getUserByKeycloakId(
  db: Db,
  keycloakId: string,
): Promise<User | undefined> {
  const results = await db
    .select()
    .from(users)
    .where(eq(users.keycloak_id, keycloakId))
    .limit(1);

  return results[0];
}

/** A user by primary key (the account deletion steps address the row they are working on by id). */
export async function getUserById(db: Db, id: number): Promise<User | undefined> {
  const results = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return results[0];
}

/**
 * The account that owns `email` (case-insensitive; users_email_unique_idx
 * guarantees at most one). Empty/blank addresses match nothing.
 */
export async function getUserByEmail(db: Db, email: string): Promise<User | undefined> {
  const wanted = email.trim().toLowerCase();
  if (wanted === '') return undefined;
  const results = await db
    .select()
    .from(users)
    .where(and(sql`lower(${users.email}) = ${wanted}`, sql`${users.email} <> ''`))
    .limit(1);
  return results[0];
}

/**
 * Create a new user row and return the full record.
 */
export async function createUser(db: Db, data: CreateUserData): Promise<User> {
  const [created] = await db
    .insert(users)
    .values({
      keycloak_id: data.keycloak_id,
      email: data.email,
      name: data.name,
      avatar_url: data.avatar_url ?? null,
      preferences: data.preferences ?? {},
    })
    .returning();

  if (!created) throw new Error('createUser: insert returned no rows');
  return created;
}

/**
 * Update mutable fields on a user identified by keycloakId.
 * Returns the updated record.
 */
export async function updateUser(
  db: Db,
  keycloakId: string,
  data: UpdateUserData,
): Promise<User> {
  const [updated] = await db
    .update(users)
    .set({ ...data, updated_at: new Date() })
    .where(eq(users.keycloak_id, keycloakId))
    .returning();

  if (!updated) throw new Error(`updateUser: no user found for keycloakId=${keycloakId}`);
  return updated;
}

/**
 * RI-01: refuse every token issued before `at` for this user (account recovery, and any future event
 * that must cut off already-issued access tokens). The epoch only moves forward.
 */
export async function revokeTokensIssuedBefore(db: Db, userId: number, at: Date = new Date()): Promise<void> {
  await db
    .update(users)
    .set({
      tokens_valid_after: sql`GREATEST(coalesce(${users.tokens_valid_after}, ${at.toISOString()}::timestamptz), ${at.toISOString()}::timestamptz)`,
      updated_at: new Date(),
    })
    .where(eq(users.id, userId));
}

/**
 * Record that the user proved they own their address. First proof wins: an
 * already-verified account keeps its original timestamp. Returns the row's
 * resulting email_verified_at.
 */
export async function markEmailVerified(db: Db, userId: number): Promise<Date> {
  // No value import from '../index' here: errors.ts loads this module before
  // db/index.ts has finished, and a cycle would drop upsertUser from its exports.
  const [updated] = await db
    .update(users)
    .set({ email_verified_at: new Date(), updated_at: new Date() })
    .where(and(eq(users.id, userId), isNull(users.email_verified_at)))
    .returning();
  if (updated?.email_verified_at) {
    // First proof of this address: invitations that were waiting for it become pending invitations (V4-10).
    await materializeEmailInvitations(db, userId);
    return updated.email_verified_at;
  }
  const [row] = await db.select({ at: users.email_verified_at }).from(users).where(eq(users.id, userId)).limit(1);
  if (!row?.at) throw new Error('markEmailVerified: user not found');
  return row.at;
}

/** DB-level unique index on lower(email) (DATA-02). */
export const USERS_EMAIL_UNIQUE_IDX = 'users_email_unique_idx';

/**
 * The token's email already belongs to a different app user (different
 * keycloak_id) — e.g. a recreated realm or migrated IdP issuing new subject
 * ids. Never auto-merged: relinking by email would let whoever controls that
 * address take over the old account.
 */
export class EmailConflictError extends Error {
  constructor() {
    // Shown to the person (the frontend maps `code: email_conflict` to it): honest, and says who can help.
    super('This address already has an account with a different sign-in. Contact the owner of this site.');
    this.name = 'EmailConflictError';
  }
}

export type UserClaims = {
  keycloak_id: string;
  /** Empty string when the token carries no email claim. */
  email: string;
  name: string;
  /** The token's `email_verified` claim: Keycloak vouches for the (new) address. */
  email_verified?: boolean | undefined;
  /**
   * F5 / ID-D01: when the token was issued (its `iat`). Claims are applied in issue order, not arrival order: a
   * token issued before the one that last wrote the e-mail and name cannot write them again (A to B, then an
   * older token with A still valid). Absent = no ordering is known and the claims apply as they arrive.
   */
  issued_at?: Date | undefined;
};

/**
 * Provision-or-refresh the app user for an authenticated request.
 *
 * - Cheap for existing users (review S2): one SELECT by keycloak_id. Only
 *   on a miss do we INSERT, so the common request makes one round-trip and
 *   never consumes a users_id_seq value.
 * - Race-safe first login (BUG-03): the INSERT is `ON CONFLICT (keycloak_id)
 *   DO NOTHING` followed by a re-select, so near-simultaneous first requests
 *   (all of which missed the SELECT) never hit the unique index and 500.
 * - Keycloak is the source of truth for identity (BUG-08): if the token's
 *   email/name differ from the stored row, the row is updated. Empty claims
 *   never overwrite stored values, and nothing is written when unchanged.
 */
export async function upsertUser(
  db: Db,
  claims: UserClaims,
): Promise<{ user: User; created: boolean }> {
  const existing = await getUserByKeycloakId(db, claims.keycloak_id);
  // ACC-01: a row in (or after) a deletion is never refreshed from the token: a stale token would write the
  // e-mail and name of a person who asked to be erased straight back into the placeholder.
  if (existing?.deletion_state) return { user: existing, created: false };
  if (existing) return { user: await refreshProfile(db, existing, claims), created: false };

  let inserted: User | undefined;
  try {
    [inserted] = await db
      .insert(users)
      .values({
        keycloak_id: claims.keycloak_id,
        email: claims.email,
        name: claims.name,
        avatar_url: null,
        preferences: {},
        claims_issued_at: claims.issued_at ?? null,
      })
      .onConflictDoNothing({ target: users.keycloak_id })
      .returning();
  } catch (err) {
    if (!isUniqueViolation(err, USERS_EMAIL_UNIQUE_IDX)) throw err;
    // The email index is not the ON CONFLICT arbiter, so a concurrent first
    // request of THIS subject can win between our SELECT and our INSERT and
    // surface here as an email violation. Only if no row has our
    // keycloak_id is the email really another account's (DATA-02).
  }

  if (inserted) return { user: inserted, created: true };

  // Lost a first-login race (ON CONFLICT or the email index): the winner's
  // row is committed by now.
  const winner = await getUserByKeycloakId(db, claims.keycloak_id);
  if (!winner) throw new EmailConflictError();
  return { user: await refreshProfile(db, winner, claims), created: false };
}

/** BUG-08 / DATA-02: bring the stored email/name in line with the token. */
async function refreshProfile(db: Db, existing: User, claims: UserClaims): Promise<User> {
  // F5 / ID-D01: a token issued before the one whose claims were stored last carries an older view of the
  // account (e.g. the e-mail before it changed in Keycloak) and must not overwrite the newer one. Same second
  // counts as not older: `iat` has a one-second resolution.
  if (claims.issued_at && existing.claims_issued_at && claims.issued_at < existing.claims_issued_at) return existing;

  const changes: UpdateUserData = {};
  if (claims.email && claims.email !== existing.email) changes.email = claims.email;
  if (claims.name && claims.name !== existing.name) changes.name = claims.name;

  if (Object.keys(changes).length === 0) return existing;
  if (claims.issued_at) changes.claims_issued_at = claims.issued_at;

  // IAM-B01: email_verified_at is the proof of ownership of the address it was recorded for. A different
  // address has no proof yet: drop it (unless the token itself says Keycloak verified the new one) and
  // the codes still pending for the old one, so a code mailed to A cannot verify B. A change of letter
  // case only is the same mailbox and keeps both. A legacy row with a blanked address had no proof
  // and no mailbox to protect: filling it in is not a change.
  const addressChanged = changes.email !== undefined && existing.email.trim() !== '' && changes.email.trim().toLowerCase() !== existing.email.trim().toLowerCase();
  if (addressChanged) {
    if (claims.email_verified !== true) changes.email_verified_at = null;
    await db.delete(emailOtpCodes).where(eq(emailOtpCodes.user_id, existing.id));
  }

  try {
    return await updateUser(db, claims.keycloak_id, changes);
  } catch (err) {
    if (!changes.email || !isUniqueViolation(err, USERS_EMAIL_UNIQUE_IDX)) throw err;
    // Keycloak moved this user to an email another row owns (DATA-02). Keep
    // the stored email so the user can still sign in; refresh the rest.
    log.warn('users.email_refresh_conflict', { keycloak_id: claims.keycloak_id, action: 'kept stored email' });
    delete changes.email;
    delete changes.email_verified_at; // the address did not change: neither does its proof
    if (Object.keys(changes).length === 0) return existing;
    return updateUser(db, claims.keycloak_id, changes);
  }
}
