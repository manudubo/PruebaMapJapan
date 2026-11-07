-- COLLAB-02 slice 1: a pending invitation expires (docs/design/COLLABORATION.md section 13.1).
-- `expires_at` is set when an invitation is created or resent and read lazily (`expires_at > now()`), so there is
-- no timer and no cleanup job. NULL on an accepted row. A pending row that existed before this migration gets the
-- default lifetime counted from its creation, so an old invitation that nobody answered becomes "expired" and the
-- owner can resend it. The 14 days are INVITATION_TTL_DAYS in backend/src/db/queries/collaborators.ts.
-- Forward-only and idempotent: a database built by `drizzle-kit push` already has the column and no NULL pending row.
ALTER TABLE trip_collaborators ADD COLUMN IF NOT EXISTS expires_at timestamptz;
--> statement-breakpoint
UPDATE trip_collaborators
   SET expires_at = created_at + interval '14 days'
 WHERE status = 'pending' AND expires_at IS NULL;
