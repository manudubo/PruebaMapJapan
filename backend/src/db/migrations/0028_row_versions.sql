-- COLLAB-02 slice 4: optimistic concurrency for the rows an editor and the owner can both change
-- (docs/design/COLLABORATION.md section 13.4).
-- `version` starts at 1 and is bumped by every PATCH/PUT of that row (queries/destinations.ts, days.ts, activities.ts,
-- transits.ts). A client sends the version it last saw as `If-Match`; a stale one is a 409 `stale_trip` and writes
-- nothing. Reorder and move do not bump it (they change position only). It is an internal counter: the public payload
-- and the calendar feed project it out.
-- Adding a column with a constant default is a metadata change in Postgres 11+, so this is instant on a big table.
-- Forward-only and idempotent: a database built by `drizzle-kit push` from the new schema already has all of it.
ALTER TABLE destinations ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE hotels ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE days ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE activities ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE transits ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;
