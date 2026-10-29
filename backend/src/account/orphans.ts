import type { Db } from '../db';
import { getUserByEmail, type User, type UserClaims } from '../db/queries/users';
import { KeycloakAdminError, keycloakUserExists, recoveryClientConfig } from '../auth/keycloak-admin';
import { log } from '../observability/logger';
import type { Env } from '../types';
import { continueAccountDeletion, deletionAvailable, fenceAccount } from './deletion';

/**
 * Orphans: app rows whose Keycloak user no longer exists, because the owner deleted the account in the
 * Keycloak console (docs/design/ACCOUNT-DELETION.md, section 10 and owner decisions 3 and 5).
 *
 * What an orphan is NOT: it is never relinked to a new Keycloak user by e-mail. The row is erased, the
 * same way a requested deletion is, and nothing of it is handed to anyone. Erasing is safe only when the
 * absence is proven, so every path here asks Keycloak first and treats "I could not ask" as "do nothing".
 */

/** Erase `row` as a deletion that was requested elsewhere (the console). True when every step finished. */
export async function eraseOrphan(env: Partial<Env>, db: Db, row: Pick<User, 'id'>): Promise<boolean> {
  if (!(await fenceAccount(db, row.id))) return true;
  return (await continueAccountDeletion(env, db, row.id)) === 'deleted';
}

/**
 * F1: a verified sign-up whose address is still held by the app row of an account that was deleted by
 * hand in Keycloak. The proof is the NEW account: its token says Keycloak verified the address (the
 * 6-digit sign-up code), and Keycloak says the OLD identity is gone. Then the old row is erased and the
 * caller can create the new one.
 *
 *   'healed'    the address is free now (or was already): retry the provisioning
 *   'conflict'  keep the 409: the old identity still exists (a recreated realm, another login for the
 *               same address), or the new address is not verified, or this server cannot check
 *
 * Throws KeycloakAdminError('unavailable') when Keycloak cannot answer: the caller turns it into a 503,
 * never into a guess.
 */
export async function healOrphanedEmailOwner(env: Partial<Env>, db: Db, claims: UserClaims): Promise<'healed' | 'conflict'> {
  if (claims.email_verified !== true || claims.email.trim() === '') return 'conflict';
  if (!recoveryClientConfig(env as Env) || !deletionAvailable(env)) return 'conflict';

  const old = await getUserByEmail(db, claims.email);
  if (!old) return 'healed'; // another request erased it between the conflict and now
  if (old.keycloak_id === claims.keycloak_id) return 'healed';

  if (await keycloakUserExists(env as Env, old.keycloak_id)) {
    log.warn('account_orphan.real_conflict', { old_user_id: old.id });
    return 'conflict';
  }
  log.info('account_orphan.healing', { old_user_id: old.id });
  // The erase is resumable (the sweeper finishes it), but this sign-up cannot wait for that: ask to retry.
  if (!(await eraseOrphan(env, db, old))) throw new KeycloakAdminError('unavailable');
  return 'healed';
}
