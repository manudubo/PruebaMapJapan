import type { Context } from 'hono';
import { appEvents, APP_EVENT_TYPES, type AppEventType } from '../db/schema';
import type { Db } from '../db';
import type { Env } from '../types';
import { log } from './logger';

/**
 * Privacy-first product events (APPEV-01, table `app_events`, migration 0015).
 *
 * What is recorded: a closed event type, the time and, when it makes sense, a
 * pseudonymous actor. What is never recorded: IP, e-mail, user agent, ids of
 * trips, names or any free text. The signature of `recordEvent` is the
 * guarantee: there is no parameter that could carry such a value, and the
 * database refuses anything outside the closed shapes (CHECK constraints).
 *
 * The actor is HMAC-SHA256(EVENTS_HMAC_SECRET, "app-events:v1:" + Keycloak
 * subject) in hex: stable, so "active users per week" can be counted, but not
 * reversible without the secret and not joinable to the users table. With no
 * secret configured the actor is NULL and the events are still counted.
 *
 * Recording is fire and forget: it never throws into the request and never
 * delays the response. On Workers the write is handed to `waitUntil`; on Node
 * it simply runs in the background. A failed write is logged and dropped.
 */

export { APP_EVENT_TYPES, type AppEventType };

/** Minimum length of EVENTS_HMAC_SECRET (a shorter key is easy to brute-force against known subjects). */
export const MIN_EVENTS_SECRET_LENGTH = 32;

/**
 * Per-process ceiling per event type and minute, so a flood (a rate-limit
 * storm, a guessing script) cannot turn into a flood of database writes.
 * Dropped events are counted in one warning per minute.
 */
const PER_MINUTE_CAP: Record<AppEventType, number> = {
  signup_verified: 120,
  trip_created: 300,
  trip_shared: 300,
  trip_deleted: 300,
  otp_failed: 300,
  ratelimit: 30,
};

const WINDOW_MS = 60_000;
const windows = new Map<AppEventType, { start: number; count: number; dropped: number }>();

let clock: () => number = () => Date.now();
const pending = new Set<Promise<void>>();

function admit(type: AppEventType, now: number): boolean {
  let w = windows.get(type);
  if (!w || now - w.start >= WINDOW_MS) {
    if (w && w.dropped > 0) log.warn('appevents.throttled', { event_type: type, dropped: w.dropped });
    w = { start: now, count: 0, dropped: 0 };
    windows.set(type, w);
  }
  if (w.count >= PER_MINUTE_CAP[type]) {
    w.dropped++;
    return false;
  }
  w.count++;
  return true;
}

const enc = new TextEncoder();
const keyCache = new Map<string, Promise<CryptoKey>>();

function hmacKey(secret: string): Promise<CryptoKey> {
  let key = keyCache.get(secret);
  if (!key) {
    key = crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    keyCache.set(secret, key);
  }
  return key;
}

/** Pseudonymous actor for a Keycloak subject; null when there is no usable secret or subject. */
export async function actorHash(secret: string | undefined, sub: string | null | undefined): Promise<string | null> {
  const key = secret?.trim();
  if (!key || key.length < MIN_EVENTS_SECRET_LENGTH || !sub) return null;
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(key), enc.encode(`app-events:v1:${sub}`));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface RecordEventOptions {
  /** Keycloak subject of the acting user; omit for unauthenticated flows (the actor is then NULL). */
  sub?: string | null;
}

/**
 * The request's handle, or one built from the env. `middleware/db` is imported lazily on purpose: this module
 * is reachable from the rate limiter, which every test setup (and every route) loads first, and a static import
 * would pull the DB middleware (and the schema guard) in ahead of anything that wants to replace them.
 */
async function resolveDb(existing: Db | undefined, env: Partial<Env> | undefined): Promise<Db | null> {
  if (existing) return existing;
  const { dbFromEnv } = await import('../middleware/db');
  return dbFromEnv(env);
}

async function write(
  existing: Db | undefined,
  env: Partial<Env> | undefined,
  type: AppEventType,
  sub: string | null | undefined,
) {
  const db = await resolveDb(existing, env); // null: already logged by dbFromEnv
  if (!db) return;
  const actor = await actorHash(env?.EVENTS_HMAC_SECRET, sub);
  await db.insert(appEvents).values({ event_type: type, actor });
}

/**
 * Record one event. Returns immediately; never throws; never awaited by the
 * caller. Safe to call from any route or middleware.
 */
export function recordEvent(c: Context, type: AppEventType, opts: RecordEventOptions = {}): void {
  try {
    if (!admit(type, clock())) return;
    const env = c.env as Partial<Env> | undefined;
    const existing = (c.get as (k: string) => Db | undefined)('db');
    // No database configured (unit tests of a bare middleware, a broken deploy): nothing to record, and
    // the real configuration error is reported by the DB middleware, not once per event here.
    if (!existing && !env?.DATABASE_URL) return;
    const task: Promise<void> = write(existing, env, type, opts.sub).catch((err: unknown) => {
      log.error('appevents.write_failed', { event_type: type, error: err });
    });
    pending.add(task);
    void task.finally(() => pending.delete(task));
    try {
      c.executionCtx.waitUntil(task);
    } catch {
      // Node: no execution context; the promise simply runs in the background.
    }
  } catch (err) {
    log.error('appevents.record_failed', { event_type: type, error: err });
  }
}

/** Test hooks. Never called by production code. */
export async function __flushAppEventsForTests(): Promise<void> {
  while (pending.size > 0) await Promise.all([...pending]);
}
export function __resetAppEventsForTests(now?: () => number): void {
  windows.clear();
  clock = now ?? (() => Date.now());
}
