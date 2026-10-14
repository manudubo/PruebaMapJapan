import { log } from '../observability/logger';
import { pgErrorCode } from './pg-errors';

/**
 * Bounded automatic retry for transient Postgres concurrency errors.
 *
 * Why this exists: production runs on the Neon HTTP driver, which has no
 * interactive transactions, so a route cannot lock parent → child in a fixed
 * order across statements. Each write is ONE statement, and the BIZ-07
 * triggers (migration 0008) lock the rows they need *inside* it. A child
 * UPDATE locks its own row before its BEFORE trigger asks for the parent
 * (FOR SHARE), whereas a parent DELETE locks the parent first and then
 * cascades into the child rows: opposite orders, so two overlapping requests
 * can deadlock (40P01). Postgres aborts one victim, and the whole statement
 * rolls back, so running it again is always safe and almost always succeeds
 * (the other side has committed by then and the row is either gone → the
 * helper's normal "not found" outcome, or still there).
 *
 *   40P01 deadlock_detected
 *   40001 serialization_failure (not raised at READ COMMITTED today; handled
 *         so a stricter isolation level cannot reintroduce 500s)
 *
 * Only wrap helpers that issue statements which are safe to repeat in full
 * (every write helper here: a failed statement left no trace).
 */
export const RETRYABLE_SQLSTATES: ReadonlySet<string> = new Set(['40P01', '40001']);

/** Total tries (first attempt included). */
export const MAX_ATTEMPTS = 3;

export function isRetryableConcurrencyError(err: unknown): boolean {
  const code = pgErrorCode(err);
  return code !== undefined && RETRYABLE_SQLSTATES.has(code);
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** 5–30 ms: just enough that two victims do not collide again in lock-step. */
function jitterMs(): number {
  return 5 + Math.floor(Math.random() * 25);
}

export async function withConcurrencyRetry<T>(
  operation: string,
  fn: () => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (!isRetryableConcurrencyError(err) || attempt >= MAX_ATTEMPTS) throw err;
      log.warn('db.concurrency_retry', { operation, attempt, sqlstate: pgErrorCode(err) });
      await sleep(jitterMs());
    }
  }
}
