import { and, asc, isNull, lt, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { users } from '../db/schema';
import { keycloakUserExists, listKeycloakUserIds, KeycloakAdminError } from '../auth/keycloak-admin';
import { log } from '../observability/logger';
import type { Env } from '../types';
import { continueAccountDeletion, deletionAvailable, MAX_DELETION_ATTEMPTS, purgeFinishedTombstones } from './deletion';
import { eraseOrphan } from './orphans';

/**
 * The sweeper (ACC-01, docs/design/ACCOUNT-DELETION.md section 5): finishes the deletions nobody is
 * waiting for. Two jobs with different risk, so they are separate calls:
 *
 *  - resumeDeletions: rows already marked 'deleting' or 'erased' (the person asked; Keycloak or the
 *    ledger was down). It acts on an explicit request, so the server runs it on a timer.
 *  - sweepOrphans: app rows whose Keycloak user is gone (deleted in the console). It acts on an inference
 *    ("absent from Keycloak"), and a Keycloak restored from an older backup looks exactly like that, so it
 *    runs only when the owner asks (deploy/selfhost scripts/sweep-accounts.sh: dry run by default) and
 *    stops when the numbers look wrong.
 */

/** A marked row younger than this is probably still being handled by its own request. */
export const RESUME_AFTER_MS = 5 * 60 * 1000;
export const DEFAULT_MAX_ACCOUNTS = 20;
/** Expired challenges become eligible for the timer's bounded cleanup after a day. */
export const PENDING_RECOVERY_RETENTION_MS = 24 * 60 * 60 * 1000;
const MAX_PENDING_RECOVERY_PURGE = 100;

export interface ResumeResult {
  found: number;
  finished: number;
  stillPending: number;
  /** Rows that failed MAX_DELETION_ATTEMPTS times: not retried, reported. */
  stuck: number;
  /** Finished placeholder rows older than TOMBSTONE_TTL_MS that were removed. */
  purged: number;
}

const UNFINISHED = sql`${users.deletion_state} IN ('deleting', 'erased')`;

export async function resumeDeletions(
  env: Partial<Env>,
  db: Db,
  opts: { apply?: boolean; max?: number; now?: Date } = {},
): Promise<ResumeResult> {
  const result: ResumeResult = { found: 0, finished: 0, stillPending: 0, stuck: 0, purged: 0 };
  if (!deletionAvailable(env)) return result;
  if (opts.apply !== false) {
    const expiredBefore = new Date((opts.now ?? new Date()).getTime() - PENDING_RECOVERY_RETENTION_MS).toISOString();
    const { rows } = await db.execute(sql`
      DELETE FROM pending_recovery WHERE email IN (
        SELECT email FROM pending_recovery WHERE expires_at < ${expiredBefore}::timestamptz
        ORDER BY expires_at LIMIT ${MAX_PENDING_RECOVERY_PURGE}
      ) RETURNING email`);
    if (rows.length) log.info('recovery.challenges_expired', { count: rows.length });
  }
  const cutoff = new Date((opts.now ?? new Date()).getTime() - RESUME_AFTER_MS);

  const stuck = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(users)
    .where(and(UNFINISHED, sql`${users.deletion_attempts} >= ${MAX_DELETION_ATTEMPTS}`));
  result.stuck = stuck[0]?.n ?? 0;
  if (result.stuck > 0) log.error('account_deletion.stuck', { count: result.stuck, attempts: MAX_DELETION_ATTEMPTS });

  const due = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        UNFINISHED,
        lt(users.deletion_requested_at, cutoff),
        sql`${users.deletion_attempts} < ${MAX_DELETION_ATTEMPTS}`,
      ),
    )
    .orderBy(asc(users.deletion_requested_at))
    .limit(opts.max ?? DEFAULT_MAX_ACCOUNTS);
  result.found = due.length;
  if (opts.apply === false) return result;

  for (const { id } of due) {
    try {
      if ((await continueAccountDeletion(env, db, id)) === 'deleted') result.finished++;
      else result.stillPending++;
    } catch {
      result.stillPending++; // continueAccountDeletion logged it and counted the attempt
    }
  }
  result.purged = await purgeFinishedTombstones(db, opts.now);
  if (result.found > 0 || result.purged > 0) log.info('account_deletion.resumed', { ...result });
  return result;
}

export type OrphanSweep =
  | { status: 'ok'; checked: number; orphans: number; erased: number }
  | { status: 'aborted'; reason: 'not_configured' | 'keycloak_unavailable' | 'empty_realm' | 'too_many'; orphans?: number };

/**
 * Find (and with apply=true erase) the app rows whose Keycloak user is gone. Fails closed: if Keycloak
 * cannot list its users, answers an empty realm while the app has users, or more than `max` rows look
 * orphaned, NOTHING is erased and the reason is returned. Each candidate is asked about by id once more
 * right before it is erased.
 */
export async function sweepOrphans(
  env: Partial<Env>,
  db: Db,
  opts: { apply?: boolean; max?: number } = {},
): Promise<OrphanSweep> {
  if (!deletionAvailable(env)) return { status: 'aborted', reason: 'not_configured' };
  const max = opts.max ?? DEFAULT_MAX_ACCOUNTS;

  let known: Set<string>;
  try {
    known = await listKeycloakUserIds(env as Env);
  } catch (err) {
    if (err instanceof KeycloakAdminError) return { status: 'aborted', reason: 'keycloak_unavailable' };
    throw err;
  }

  const rows = await db.select({ id: users.id, keycloak_id: users.keycloak_id }).from(users).where(isNull(users.deletion_state));
  if (known.size === 0 && rows.length > 0) {
    log.error('account_sweep.aborted', { reason: 'empty_realm', app_users: rows.length });
    return { status: 'aborted', reason: 'empty_realm' };
  }
  // Only a Keycloak-shaped id (UUID) can be judged: anything else was never a Keycloak user.
  const candidates = rows.filter((r) => /^[0-9a-f-]{36}$/i.test(r.keycloak_id) && !known.has(r.keycloak_id));
  if (candidates.length > max) {
    log.error('account_sweep.aborted', { reason: 'too_many', orphans: candidates.length, max });
    return { status: 'aborted', reason: 'too_many', orphans: candidates.length };
  }
  if (opts.apply !== true) return { status: 'ok', checked: rows.length, orphans: candidates.length, erased: 0 };

  let erased = 0;
  for (const row of candidates) {
    try {
      if (await keycloakUserExists(env as Env, row.keycloak_id)) continue; // listed late or created meanwhile
      if (await eraseOrphan(env, db, row)) erased++;
    } catch (err) {
      if (!(err instanceof KeycloakAdminError)) throw err;
      return { status: 'aborted', reason: 'keycloak_unavailable', orphans: candidates.length };
    }
  }
  log.info('account_sweep.done', { checked: rows.length, orphans: candidates.length, erased });
  return { status: 'ok', checked: rows.length, orphans: candidates.length, erased };
}
