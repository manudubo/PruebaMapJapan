-- F5 / ID-D01: claims are applied in issue order, not arrival order. users.claims_issued_at holds the `iat` of the
-- token whose e-mail and name were stored last; a token issued earlier (still valid after the address changed in
-- Keycloak, A to B) can no longer put the old values back. NULL = none recorded yet (the next change records it).
-- Forward-only and idempotent: a database built by `drizzle-kit push` from the new schema already has the column.
ALTER TABLE users ADD COLUMN IF NOT EXISTS claims_issued_at timestamptz;
