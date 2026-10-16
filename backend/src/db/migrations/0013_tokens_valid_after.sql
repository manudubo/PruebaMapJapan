-- RI-01: a per-user security epoch. Access tokens are verified offline (signature, exp), so a token
-- issued before an account recovery would keep working, and for an account that was never verified it
-- would even gain access when recovery marks the address verified. The API now rejects a token whose
-- iat is earlier than users.tokens_valid_after (set on every successful recovery; free for password
-- change or admin events). NULL = no epoch (nothing was ever revoked), so existing rows are untouched.
-- Idempotent: a database built by `drizzle-kit push` from the new schema already has the column.
ALTER TABLE users ADD COLUMN IF NOT EXISTS tokens_valid_after timestamptz;
