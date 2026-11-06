-- COLLAB-02 slice 3: ownership transfer is offered by the owner and accepted by the recipient
-- (docs/design/COLLABORATION.md section 13.3).
-- One row per trip while an offer is open (`trip_id` is the key, so at most one offer per trip; a new offer replaces
-- the old one). `from_user_id` is the owner who made it: the offer is only good while the trip still belongs to them.
-- The offer is deleted when it is accepted, declined or cancelled; an expired one is ignored by every read.
-- The ids cascade from users and trips; the deletion statement (account/deletion.ts) also deletes them explicitly,
-- because the placeholder users row outlives the data for an hour.
-- Forward-only and idempotent: a database built by `drizzle-kit push` from the new schema already has all of it.
CREATE TABLE IF NOT EXISTS trip_transfers (
  trip_id      integer PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
  from_user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user_id   integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  CONSTRAINT trip_transfers_distinct_check CHECK (from_user_id <> to_user_id)
);
--> statement-breakpoint
-- "Transfers offered to me" is read by the recipient; "offers I made" by the owner and when an account is erased.
CREATE INDEX IF NOT EXISTS trip_transfers_to_idx ON trip_transfers (to_user_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS trip_transfers_from_idx ON trip_transfers (from_user_id);
