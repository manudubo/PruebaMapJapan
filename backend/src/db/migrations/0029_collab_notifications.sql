-- COLLAB-02 slice 5: optional notification e-mail about invitations (docs/design/COLLABORATION.md section 13.5).
--   users.collab_emails                       : the person's switch; false = no invitation e-mail, either direction. Default on.
--   trip_collaborators.invite_notified_at     : when the invitation e-mail was claimed; the per-owner and per-recipient
--                                               caps are counted from it, in the database, so they hold across isolates.
--   trip_collaborators.accepted_notified_at   : when the "accepted" e-mail to the owner was claimed; claimed once per row.
-- A dedicated column, not users.preferences, for the same reason as the block switch (0025).
-- Forward-only and idempotent: a database built by `drizzle-kit push` from the new schema already has all of it.
ALTER TABLE users ADD COLUMN IF NOT EXISTS collab_emails boolean NOT NULL DEFAULT true;
--> statement-breakpoint
ALTER TABLE trip_collaborators ADD COLUMN IF NOT EXISTS invite_notified_at timestamptz;
--> statement-breakpoint
ALTER TABLE trip_collaborators ADD COLUMN IF NOT EXISTS accepted_notified_at timestamptz;
--> statement-breakpoint
-- The recipient cap counts by invited user and time.
CREATE INDEX IF NOT EXISTS trip_collaborators_notified_user_idx ON trip_collaborators (user_id, invite_notified_at);
