-- WP-16 (docs/design/mobile-ux-v2/WP-16-collaboration-visible.md): "Added by X" on each place of a shared trip.
-- One row per place, written when the place is created: who created it (the owner or a collaborator).
--   activity_id : the place (cascade: the row goes with it, with its day, destination or trip)
--   user_id     : the account that created it (cascade: the row goes with that account's data, and the erasure
--                 statement in account/deletion.ts deletes them explicitly because the users row is kept as a fence)
-- A separate table, not a column of activities: every query that selects an activity row (the trip tree, the public
-- page, the calendar feed, the export, the create and update answers) keeps returning exactly what it returned, so no
-- internal user id can leak through a row nobody thought of. The names are joined only by GET /trips/:id and only for
-- the owner and the accepted collaborators of that trip (queries/trips.ts).
-- Forward-only and additive: places created before this migration have no row (the UI shows nothing for them), and an
-- older backend image ignores the table, which is the rollback. Idempotent.
CREATE TABLE IF NOT EXISTS activity_authors (
  activity_id integer PRIMARY KEY REFERENCES activities(id) ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS activity_authors_user_idx ON activity_authors (user_id);
