-- COLLAB-01: people other than the owner can work on a trip.
-- One row per (trip, invited user). `trips.user_id` stays the single owner and has NO row here, so every
-- existing query that filters on the owner keeps meaning "owned by me".
--   role   : what the owner granted. Text + CHECK (not an enum type) so a later role is one
--            `ALTER TABLE ... DROP CONSTRAINT / ADD CONSTRAINT` in a new migration and the
--            permission table in code (backend/src/db/queries/access.ts) is the only other place to touch.
--   status : 'pending' (invited, nothing visible yet) | 'accepted' (a member). A decline deletes the row.
-- Forward-only and idempotent: a database built by `drizzle-kit push` from the new schema already has it.
CREATE TABLE IF NOT EXISTS trip_collaborators (
  id          serial PRIMARY KEY,
  trip_id     integer NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  user_id     integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        text NOT NULL,
  invited_by  integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status      text NOT NULL DEFAULT 'pending',
  created_at  timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,
  CONSTRAINT trip_collaborators_role_check CHECK (role IN ('viewer', 'editor')),
  CONSTRAINT trip_collaborators_status_check CHECK (status IN ('pending', 'accepted')),
  CONSTRAINT trip_collaborators_trip_user_unique UNIQUE (trip_id, user_id)
);
--> statement-breakpoint
-- "Trips shared with me" and "my pending invitations" are looked up by the invited user.
CREATE INDEX IF NOT EXISTS trip_collaborators_user_status_idx ON trip_collaborators (user_id, status);
--> statement-breakpoint
-- Invitation quotas are counted per inviter.
CREATE INDEX IF NOT EXISTS trip_collaborators_invited_by_idx ON trip_collaborators (invited_by, created_at);
