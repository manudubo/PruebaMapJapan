import { sql } from 'drizzle-orm';
import type { Db } from '../index';
import type { CoverContentType } from '../../validation/cover-image';

// ---------------------------------------------------------------------------
// Uploaded trip covers (0033). Raw SQL on purpose: the bytes cross the driver as base64 text, so the node-postgres
// and the Neon HTTP drivers behave the same (bytea parameters and results differ between them), and no whole-row
// select of `trips` ever reads them. The cover and the trip's `cover_version` change in ONE statement, so a reader
// never sees a version without its bytes.
// ---------------------------------------------------------------------------

export interface StoredCover {
  contentType: CoverContentType;
  version: string;
  bytes: Uint8Array;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array {
  const binary = atob(text); // atob ignores the line breaks Postgres puts every 76 characters
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

interface CoverRow extends Record<string, unknown> {
  content_type: CoverContentType;
  version: string;
  b64: string;
}

const toStored = (row: CoverRow): StoredCover => ({ contentType: row.content_type, version: row.version, bytes: fromBase64(row.b64) });

/** Bytes of cover pictures the owner already keeps on trips other than `exceptTripId` (the one being replaced). */
export async function coverBytesUsedBy(db: Db, ownerId: number, exceptTripId: number): Promise<number> {
  const { rows } = await db.execute<{ used: string | number }>(sql`
    SELECT coalesce(sum(octet_length(c.data)), 0)::bigint AS used
      FROM trip_covers c JOIN trips t ON t.id = c.trip_id
     WHERE t.user_id = ${ownerId} AND c.trip_id <> ${exceptTripId}`);
  return Number(rows[0]?.used ?? 0);
}

/**
 * Store (or replace) the cover of a trip and point the trip at it. An uploaded picture replaces a link: the link is
 * cleared in the same statement, so a trip never has two covers. Returns the new version, or null when the trip is gone.
 */
export async function putCover(
  db: Db,
  tripId: number,
  cover: { contentType: CoverContentType; bytes: Uint8Array; width: number; height: number; version: string },
): Promise<string | null> {
  const { rows } = await db.execute<{ cover_version: string }>(sql`
    WITH up AS (
      INSERT INTO trip_covers (trip_id, content_type, data, width, height, version)
      VALUES (${tripId}, ${cover.contentType}, decode(${toBase64(cover.bytes)}, 'base64'), ${cover.width}, ${cover.height}, ${cover.version})
      ON CONFLICT (trip_id) DO UPDATE
        SET content_type = EXCLUDED.content_type, data = EXCLUDED.data, width = EXCLUDED.width,
            height = EXCLUDED.height, version = EXCLUDED.version, updated_at = now()
      RETURNING version
    )
    UPDATE trips SET cover_version = (SELECT version FROM up), cover_image_url = NULL, updated_at = now()
     WHERE id = ${tripId}
 RETURNING cover_version`);
  return rows[0]?.cover_version ?? null;
}

/** Remove the uploaded cover of a trip. True when the trip exists (whether or not it had a cover). */
export async function removeCover(db: Db, tripId: number): Promise<boolean> {
  const { rows } = await db.execute<{ id: number }>(sql`
    WITH gone AS (DELETE FROM trip_covers WHERE trip_id = ${tripId} RETURNING 1)
    UPDATE trips SET cover_version = NULL, updated_at = now() WHERE id = ${tripId} RETURNING id`);
  return rows.length > 0;
}

/** The cover of a trip (only one the trip points at: `cover_version` matches), for a caller whose access was already checked. */
export async function getCover(db: Db, tripId: number): Promise<StoredCover | null> {
  const { rows } = await db.execute<CoverRow>(sql`
    SELECT c.content_type, c.version, encode(c.data, 'base64') AS b64
      FROM trip_covers c JOIN trips t ON t.id = c.trip_id
     WHERE c.trip_id = ${tripId} AND t.cover_version = c.version`);
  return rows[0] ? toStored(rows[0]) : null;
}

/** The cover of a PUBLIC trip by its slug; null for an unknown slug, a private trip or a trip without a cover. */
export async function getPublicCover(db: Db, slug: string): Promise<StoredCover | null> {
  const { rows } = await db.execute<CoverRow>(sql`
    SELECT c.content_type, c.version, encode(c.data, 'base64') AS b64
      FROM trip_covers c JOIN trips t ON t.id = c.trip_id
     WHERE t.public_slug = ${slug} AND t.is_public = true AND t.cover_version = c.version`);
  return rows[0] ? toStored(rows[0]) : null;
}

export interface ExportedCoverRow extends Record<string, unknown> {
  trip_id: number;
  content_type: CoverContentType;
  version: string;
  size: number;
  data_base64: string;
}

/**
 * The covers of the given trips for the account export, with the bytes as one-line base64 (Postgres wraps its own
 * at 76 characters). The caller passes only trips the person OWNS; a cover of a trip the trip row does not point at
 * (`cover_version` differs) is not returned, the same rule as the cover route.
 */
export async function getCoversForExport(db: Db, tripIds: number[]): Promise<ExportedCoverRow[]> {
  if (tripIds.length === 0) return [];
  const { rows } = await db.execute<ExportedCoverRow>(sql`
    SELECT c.trip_id, c.content_type, c.version, octet_length(c.data)::int AS size,
           replace(encode(c.data, 'base64'), E'\n', '') AS data_base64
      FROM trip_covers c JOIN trips t ON t.id = c.trip_id
     WHERE c.trip_id IN (${sql.join(tripIds.map((id) => sql`${id}`), sql`, `)}) AND t.cover_version = c.version
     ORDER BY c.trip_id`);
  return rows.map((r) => ({ ...r, trip_id: Number(r.trip_id), size: Number(r.size) }));
}
