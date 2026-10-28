-- APPEV-01: privacy-first product events (sign-up verified, trip created / shared / deleted, failed
-- one-time code, rate limit hit). Only a closed event type, a timestamp and a pseudonymous actor are kept:
-- no IP, e-mail, user agent, ids or free text. `actor` is HMAC-SHA256(server secret, Keycloak subject) as
-- 64 lower-case hex characters, or NULL (no secret configured, or an unauthenticated flow). Both shapes are
-- CHECK constraints so the database itself refuses anything wider. No foreign key to users on purpose:
-- events must not tie a row to an account, and are purged after 90 days (deploy/selfhost/scripts/purge-events.sh).
-- Forward-only and idempotent: a database built by `drizzle-kit push` from the new schema already has the table.
CREATE TABLE IF NOT EXISTS "app_events" (
  "id" bigserial PRIMARY KEY NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "event_type" text NOT NULL,
  "actor" varchar(64),
  CONSTRAINT "app_events_event_type_check" CHECK ("event_type" IN ('signup_verified', 'trip_created', 'trip_shared', 'trip_deleted', 'otp_failed', 'ratelimit')),
  CONSTRAINT "app_events_actor_check" CHECK ("actor" IS NULL OR "actor" ~ '^[0-9a-f]{64}$')
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "app_events_created_idx" ON "app_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "app_events_type_created_idx" ON "app_events" USING btree ("event_type","created_at");
