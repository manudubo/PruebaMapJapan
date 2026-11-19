-- WP-11 (docs/design/mobile-ux-v2/WP-11-change-queue.md): `Idempotency-Key` on the two creates a phone may send twice
-- (POST /trips/:id/expenses and POST .../activities). The first request with a key writes the row AND the response it
-- sent; a repeat with the same key and the same body returns that response and creates nothing.
--   user_id      : the account that sent it (a key is only ever matched inside one account; cascade on delete)
--   key          : the client's value (a UUID); 8-128 characters of A-Z a-z 0-9 _ -, checked by the route
--   request_hash : SHA-256 (hex) of the method, path and canonical body; the same key with another hash is refused
--   status       : the HTTP status that was answered (201)
--   response     : the JSON body that was answered
--   expires_at   : created_at + 7 days; an expired row is ignored (and replaced) and deleted by the next claims
-- Additive: no existing table or column changes, so an older backend image runs unchanged against the migrated database
-- (rollback = deploy the older image; the table is simply never read). Forward-only and idempotent.
CREATE TABLE IF NOT EXISTS idempotency_keys (
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key varchar(128) NOT NULL,
  request_hash char(64) NOT NULL,
  status smallint,
  response jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  PRIMARY KEY (user_id, key)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idempotency_keys_expires_idx ON idempotency_keys (expires_at);
