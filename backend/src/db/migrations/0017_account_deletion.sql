-- ACC-01: account deletion that can be resumed (docs/design/ACCOUNT-DELETION.md, section 5).
-- The users row is the marker between the steps of a deletion, so a crash or a Keycloak outage in the
-- middle never loses the request and a sweeper can finish it:
--   deletion_state = NULL        a normal account
--   deletion_state = 'deleting'  the request was accepted and fenced (tokens_valid_after = that instant);
--                                the data may still exist
--   deletion_state = 'erased'    the data and the personal fields are gone (the e-mail is a placeholder);
--                                only the Keycloak user is left to delete
--   deletion_state = 'deleted'   everything is done. The placeholder row stays for an hour, longer than any
--                                access token lives (5 min), so the epoch still refuses a stale token that
--                                would otherwise re-create the account from its claims; then it is purged
-- deletion_attempts counts failed attempts (the sweeper stops after 10 and says so in the log).
-- No other table changes: trips, destinations, hotels, days, activities and email_otp_codes already go
-- with the user (ON DELETE CASCADE). Forward-only and idempotent: a database built by `drizzle-kit push`
-- from the new schema already has the columns and the constraint.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "deletion_state" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "deletion_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "deletion_attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "users" ADD CONSTRAINT "users_deletion_state_check" CHECK ("deletion_state" IS NULL OR "deletion_state" IN ('deleting', 'erased', 'deleted'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "users_deletion_state_idx" ON "users" USING btree ("deletion_requested_at") WHERE "deletion_state" IS NOT NULL;
