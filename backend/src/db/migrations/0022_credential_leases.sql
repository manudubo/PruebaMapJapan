-- ID-D05: a short lease per user so two requests that change the account's credentials (deleting a passkey,
-- docs/design/PASSKEY-LAST-DELETE.md) never run at the same time. The rule "never the last passkey" reads the
-- credentials from Keycloak and then deletes one: two parallel requests could each see two passkeys and both
-- delete. The check and the delete are separate HTTP calls to Keycloak, so a transaction-scoped advisory lock
-- cannot span them on the Neon HTTP driver (no interactive transactions); a row with an expiry works on both drivers.
--   held_until : the lease ends by itself, so a crash between the two calls never blocks the account for long.
-- The row is taken with one INSERT ... ON CONFLICT DO UPDATE ... WHERE held_until < now() and deleted when the
-- request ends. Own table (not a column on users) so no user row query changes.
-- Forward-only and idempotent: a database built by `drizzle-kit push` from the new schema already has the table.
CREATE TABLE IF NOT EXISTS credential_leases (
  user_id    integer PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  held_until timestamptz NOT NULL
);
