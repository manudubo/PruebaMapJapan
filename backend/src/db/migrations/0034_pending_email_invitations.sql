-- V4-10: an invitation to an address that has no verified account yet (docs/design/ux-redesign-v4/V4-10-invite-by-email.md).
-- Until now such an invitation inserted nothing and was lost. It is kept here, keyed by the lower-cased address, and turned
-- into a normal pending trip_collaborators row at the moment that address is first PROVEN (markEmailVerified): so the app
-- never writes to an address it has not verified, a forwarded message grants nothing, and the invitee still accepts in-app.
--   expires_at : same 14-day lifetime as a live invitation; an expired row is never turned into anything and is purged
--                on the next insert for the same trip.
--   email      : lower-cased and trimmed by the writer; CHECK keeps it that way. Erased with the owner (invited_by) and
--                with the trip (cascade); account deletion also erases rows that name the deleted address.
-- Forward-only and additive: an older backend image ignores the table, which is the rollback. Idempotent.
CREATE TABLE IF NOT EXISTS pending_email_invitations (
  id         serial PRIMARY KEY,
  trip_id    integer NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  invited_by integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email      text NOT NULL CHECK (email = lower(btrim(email)) AND email <> '' AND length(email) <= 320),
  role       text NOT NULL CHECK (role IN ('viewer', 'editor')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CONSTRAINT pending_email_invitations_trip_email_unique UNIQUE (trip_id, email)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS pending_email_invitations_email_idx ON pending_email_invitations (email);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS pending_email_invitations_owner_idx ON pending_email_invitations (invited_by, expires_at);
