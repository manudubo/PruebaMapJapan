-- COLLAB-02 slice 2: "stop inviting me" (docs/design/COLLABORATION.md section 13.2).
--   invitation_blocks : `user_id` refuses invitations from `blocked_user_id` (an owner). One row per pair.
--   users.block_all_invitations : `true` refuses invitations from everyone.
-- Dedicated columns, not users.preferences: that JSON is replaced wholesale by PATCH /api/users/me, so an unrelated
-- save from an older client would silently switch a block off.
-- Both ids cascade from users. The deletion statement (account/deletion.ts) also deletes these rows explicitly,
-- because the placeholder users row outlives the data for an hour.
-- Forward-only and idempotent: a database built by `drizzle-kit push` from the new schema already has all of it.
CREATE TABLE IF NOT EXISTS invitation_blocks (
  id              serial PRIMARY KEY,
  user_id         integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT invitation_blocks_pair_unique UNIQUE (user_id, blocked_user_id),
  CONSTRAINT invitation_blocks_not_self CHECK (user_id <> blocked_user_id)
);
--> statement-breakpoint
-- "Who blocked this owner" is read when an account is erased.
CREATE INDEX IF NOT EXISTS invitation_blocks_blocked_idx ON invitation_blocks (blocked_user_id);
--> statement-breakpoint
ALTER TABLE users ADD COLUMN IF NOT EXISTS block_all_invitations boolean NOT NULL DEFAULT false;
