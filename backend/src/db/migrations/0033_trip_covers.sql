-- Uploaded trip covers (docs/design/ux-redesign-v3/02-cover-image.md): a small, re-encoded picture the owner chose
-- from a device, stored with the trip so it follows the trip to every device and to everyone it is shared with.
--   trip_covers.data    : the picture itself, a WebP or JPEG the browser re-encoded to at most 1280x720 and about
--                         100 KB. The CHECK is the database's own cap (128 KiB), a backstop for the route's 120 000 bytes.
--   trip_covers.version : first 16 hex digits of the SHA-256 of `data`. It is the ETag and the cache key of the
--                         picture ("?v="), so a changed picture is a new URL and an unchanged one is cached for good.
--   trips.cover_version : a copy of that version, NULL = no uploaded cover. It lives on the trip so every list and
--                         the public payload say "this trip has an uploaded cover, version X" without reading a blob.
-- The bytes are in their OWN table, not a column of trips: every trip query selects the whole row, and a blob there
-- would be read for each trip of the dashboard list. Deleted with the trip (cascade).
-- Forward-only and additive: an older backend image ignores both, which is the rollback. Idempotent.
ALTER TABLE trips ADD COLUMN IF NOT EXISTS cover_version text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS trip_covers (
  trip_id      integer PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
  content_type text NOT NULL CHECK (content_type IN ('image/webp', 'image/jpeg')),
  data         bytea NOT NULL CHECK (octet_length(data) BETWEEN 1 AND 131072),
  width        smallint NOT NULL CHECK (width BETWEEN 1 AND 4096),
  height       smallint NOT NULL CHECK (height BETWEEN 1 AND 4096),
  version      text NOT NULL CHECK (version ~ '^[0-9a-f]{16}$'),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
