import { sql } from 'drizzle-orm';
import { log } from '../observability/logger';
import type { Db } from '.';

/**
 * Schema guard (review M1). Code in this Worker depends on database objects
 * that only `db:migrate` creates — `drizzle-kit push` never creates functions
 * or triggers, and a Worker deployed before its migrations would otherwise
 * fail with a 500 deep inside a query (`function otp_issue does not exist`,
 * 42P10 on the hotel upsert) or, worse, silently skip the BIZ-07 date rules.
 *
 * The check is one catalog query, run on the first DB request of an isolate
 * and cached: a ready schema is never checked again; a missing one is
 * re-checked at most every SCHEMA_RECHECK_MS so the Worker recovers on its
 * own once migrations are applied.
 */

/** Human-readable names, in the order they are reported (= migration order). */
export const REQUIRED_SCHEMA_OBJECTS = [
  'hotels_destination_id_idx (unique)', // 0007 — ON CONFLICT (destination_id) target
  'trigger trips_biz07_date_coherence', // 0008
  'trigger destinations_biz07_date_coherence', // 0008
  'trigger days_biz07_date_coherence', // 0008
  'function otp_issue()', // 0009 — called with 5 integer/text args (kept as a wrapper by 0011)
  'column users.email_verified_at', // 0011
  'column email_otp_codes.purpose', // 0011
  'function otp_issue(purpose)', // 0011 — 6th arg: the OTP purpose
  'column users.tokens_valid_after', // 0013 — security epoch read on every authenticated request
  'column trips.countries', // 0014 — chosen trip countries, selected and returned with every trip
  'column users.deletion_state', // 0017 — account deletion marker, selected with every user row
  'table transits', // 0018 — read by every GET /api/trips/:id and by the public share payload
  'table trip_collaborators', // 0020 — collaborators; every trip route resolves the caller's role through it
  'table trip_calendar_feeds', // 0021 — the public calendar feed and the owner's switch for it
  'table pending_recovery', // 0023 — recovery before the first authenticated app request
  'column users.claims_issued_at', // 0024 — selected with every user row, written by the claims refresh
  'column trip_collaborators.expires_at', // 0025 — invitation expiry, read by every invitation query
  'table invitation_blocks', // 0026 — read inside the statement that creates an invitation
  'column users.block_all_invitations', // 0026 — selected with every user row
  'table trip_transfers', // 0027 — the owner's panel and the recipient's list read it
  'column activities.version', // 0028 — selected with every trip tree (and the other four tables get it in the same migration)
  'column users.collab_emails', // 0029 — selected with every user row
  'column transits.price_minor', // 0030 — selected with every leg (the trip tree, the legs route, the export)
  'column trip_expenses.transit_id', // 0030 — selected with every expense
  'table idempotency_keys', // 0031 — read and written by the two creates that accept an Idempotency-Key
  'table activity_authors', // 0032 — written by every place create, read by every GET /api/trips/:id
  'table trip_covers', // 0033 — the cover bytes; trips.cover_version (same migration) is selected with every trip
] as const;

/** Stable error code for clients and logs. */
export const SCHEMA_NOT_MIGRATED = 'schema_not_migrated';

export const SCHEMA_RECHECK_MS = 30_000;

interface CatalogRow extends Record<string, unknown> {
  hotels_unique: boolean;
  trips_trigger: boolean;
  destinations_trigger: boolean;
  days_trigger: boolean;
  otp_issue: boolean;
  email_verified_at: boolean;
  otp_purpose: boolean;
  otp_issue_purpose: boolean;
  tokens_valid_after: boolean;
  trip_countries: boolean;
  deletion_state: boolean;
  transits: boolean;
  trip_collaborators: boolean;
  trip_calendar_feeds: boolean;
  pending_recovery: boolean;
  claims_issued_at: boolean;
  invitation_expiry: boolean;
  invitation_blocks: boolean;
  block_all_invitations: boolean;
  trip_transfers: boolean;
  row_versions: boolean;
  collab_emails: boolean;
  transit_price: boolean;
  expense_transit: boolean;
  idempotency_keys: boolean;
  activity_authors: boolean;
  trip_covers: boolean;
}

/** One round-trip; returns the names of required objects that are absent. */
export async function findMissingSchemaObjects(db: Db): Promise<string[]> {
  const trigger = (table: string, name: string) =>
    sql`EXISTS (SELECT 1 FROM pg_trigger t
                 WHERE NOT t.tgisinternal
                   AND t.tgname = ${name}
                   AND t.tgrelid = to_regclass(${table}))`;
  const { rows } = await db.execute<CatalogRow>(sql`
    SELECT
      EXISTS (SELECT 1 FROM pg_index i
               WHERE i.indexrelid = to_regclass('hotels_destination_id_idx')
                 AND i.indrelid = to_regclass('hotels')
                 AND i.indisunique) AS hotels_unique,
      ${trigger('trips', 'trips_biz07_date_coherence')} AS trips_trigger,
      ${trigger('destinations', 'destinations_biz07_date_coherence')} AS destinations_trigger,
      ${trigger('days', 'days_biz07_date_coherence')} AS days_trigger,
      to_regprocedure('otp_issue(integer, text, integer, integer, integer)') IS NOT NULL AS otp_issue,
      EXISTS (SELECT 1 FROM pg_attribute a
               WHERE a.attrelid = to_regclass('users') AND a.attname = 'email_verified_at'
                 AND NOT a.attisdropped) AS email_verified_at,
      EXISTS (SELECT 1 FROM pg_attribute a
               WHERE a.attrelid = to_regclass('email_otp_codes') AND a.attname = 'purpose'
                 AND NOT a.attisdropped) AS otp_purpose,
      to_regprocedure('otp_issue(integer, text, integer, integer, integer, text)') IS NOT NULL AS otp_issue_purpose,
      EXISTS (SELECT 1 FROM pg_attribute a
               WHERE a.attrelid = to_regclass('users') AND a.attname = 'tokens_valid_after'
                 AND NOT a.attisdropped) AS tokens_valid_after,
      EXISTS (SELECT 1 FROM pg_attribute a
               WHERE a.attrelid = to_regclass('trips') AND a.attname = 'countries'
                 AND NOT a.attisdropped) AS trip_countries,
      EXISTS (SELECT 1 FROM pg_attribute a
               WHERE a.attrelid = to_regclass('users') AND a.attname = 'deletion_state'
                 AND NOT a.attisdropped) AS deletion_state,
      to_regclass('transits') IS NOT NULL AS transits,
      to_regclass('trip_collaborators') IS NOT NULL AS trip_collaborators,
      to_regclass('trip_calendar_feeds') IS NOT NULL AS trip_calendar_feeds,
      to_regclass('pending_recovery') IS NOT NULL AS pending_recovery,
      EXISTS (SELECT 1 FROM pg_attribute a
               WHERE a.attrelid = to_regclass('users') AND a.attname = 'claims_issued_at'
                 AND NOT a.attisdropped) AS claims_issued_at,
      EXISTS (SELECT 1 FROM pg_attribute a
               WHERE a.attrelid = to_regclass('trip_collaborators') AND a.attname = 'expires_at'
                 AND NOT a.attisdropped) AS invitation_expiry,
      to_regclass('invitation_blocks') IS NOT NULL AS invitation_blocks,
      EXISTS (SELECT 1 FROM pg_attribute a
               WHERE a.attrelid = to_regclass('users') AND a.attname = 'block_all_invitations'
                 AND NOT a.attisdropped) AS block_all_invitations,
      to_regclass('trip_transfers') IS NOT NULL AS trip_transfers,
      (SELECT count(*) = 5 FROM pg_attribute a
        WHERE a.attrelid IN (to_regclass('destinations'), to_regclass('hotels'), to_regclass('days'),
                             to_regclass('activities'), to_regclass('transits'))
          AND a.attname = 'version' AND NOT a.attisdropped) AS row_versions,
      EXISTS (SELECT 1 FROM pg_attribute a
               WHERE a.attrelid = to_regclass('users') AND a.attname = 'collab_emails'
                 AND NOT a.attisdropped) AS collab_emails,
      EXISTS (SELECT 1 FROM pg_attribute a
               WHERE a.attrelid = to_regclass('transits') AND a.attname = 'price_minor'
                 AND NOT a.attisdropped) AS transit_price,
      EXISTS (SELECT 1 FROM pg_attribute a
               WHERE a.attrelid = to_regclass('trip_expenses') AND a.attname = 'transit_id'
                 AND NOT a.attisdropped) AS expense_transit,
      to_regclass('idempotency_keys') IS NOT NULL AS idempotency_keys,
      to_regclass('activity_authors') IS NOT NULL AS activity_authors,
      to_regclass('trip_covers') IS NOT NULL AS trip_covers`);
  const row = rows[0];
  if (!row) throw new Error('schema guard: catalog query returned no row');
  const present = [
    row.hotels_unique,
    row.trips_trigger,
    row.destinations_trigger,
    row.days_trigger,
    row.otp_issue,
    row.email_verified_at,
    row.otp_purpose,
    row.otp_issue_purpose,
    row.tokens_valid_after,
    row.trip_countries,
    row.deletion_state,
    row.transits,
    row.trip_collaborators,
    row.trip_calendar_feeds,
    row.pending_recovery,
    row.claims_issued_at,
    row.invitation_expiry,
    row.invitation_blocks,
    row.block_all_invitations,
    row.trip_transfers,
    row.row_versions,
    row.collab_emails,
    row.transit_price,
    row.expense_transit,
    row.idempotency_keys,
    row.activity_authors,
    row.trip_covers,
  ];
  return REQUIRED_SCHEMA_OBJECTS.filter((_, i) => present[i] !== true);
}

export type SchemaVerdict =
  | { ok: true; unverified?: true }
  | { ok: false; missing: string[] };

type CacheEntry = { ok: true } | { ok: false; missing: string[]; checkedAt: number };

const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<SchemaVerdict>>();

/** Test hook: forget every cached verdict. */
export function resetSchemaGuardCache(): void {
  cache.clear();
  inflight.clear();
}

/**
 * Cached readiness for the database identified by `key` (its URL; never
 * logged). A check that itself fails (DB unreachable) is not cached and does
 * not block the request: the request then fails or succeeds on its own, and
 * the next one re-checks.
 */
export async function checkSchemaReady(db: Db, key: string): Promise<SchemaVerdict> {
  const hit = cache.get(key);
  if (hit?.ok) return { ok: true };
  if (hit && Date.now() - hit.checkedAt < SCHEMA_RECHECK_MS) {
    return { ok: false, missing: hit.missing };
  }

  let pending = inflight.get(key);
  if (!pending) {
    pending = runCheck(db, key).finally(() => inflight.delete(key));
    inflight.set(key, pending);
  }
  return pending;
}

async function runCheck(db: Db, key: string): Promise<SchemaVerdict> {
  let missing: string[];
  try {
    missing = await findMissingSchemaObjects(db);
  } catch (err) {
    log.warn('db.schema_check_failed', { cached: false, error: err });
    return { ok: true, unverified: true };
  }
  if (missing.length === 0) {
    cache.set(key, { ok: true });
    return { ok: true };
  }
  cache.set(key, { ok: false, missing, checkedAt: Date.now() });
  log.error('db.schema_not_migrated', {
    code: SCHEMA_NOT_MIGRATED,
    missing,
    fix: 'Run `npm run db:migrate --workspace=backend` against this database.',
  });
  return { ok: false, missing };
}
