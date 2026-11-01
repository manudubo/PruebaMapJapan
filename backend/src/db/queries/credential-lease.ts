import { sql } from 'drizzle-orm';
import type { Db } from '../index';

/**
 * A short lease per user for the requests that read and then change the account's credentials in Keycloak
 * (DELETE /api/users/me/passkeys/:id). One statement each way, so it behaves the same on the Node pool and on the
 * Neon HTTP driver. Migration 0022 explains why this is a row and not an advisory lock.
 */

/** Longer than the worst case of the Keycloak calls under it (each has a 4 s timeout), short enough to free a crashed request. */
export const CREDENTIAL_LEASE_MS = 30_000;

/** True when the lease was taken (no live lease existed); false when another request holds it. */
export async function acquireCredentialLease(db: Db, userId: number, ttlMs = CREDENTIAL_LEASE_MS): Promise<boolean> {
  const { rows } = await db.execute<{ user_id: number }>(sql`
    INSERT INTO credential_leases (user_id, held_until)
    VALUES (${userId}, now() + (${ttlMs} * interval '1 millisecond'))
    ON CONFLICT (user_id) DO UPDATE SET held_until = EXCLUDED.held_until
      WHERE credential_leases.held_until < now()
    RETURNING user_id`);
  return rows.length === 1;
}

export async function releaseCredentialLease(db: Db, userId: number): Promise<void> {
  await db.execute(sql`DELETE FROM credential_leases WHERE user_id = ${userId}`);
}
