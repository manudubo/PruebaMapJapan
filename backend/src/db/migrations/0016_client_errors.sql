-- CLIENTERR-01: uncaught browser errors (window.onerror, unhandledrejection) reported by the frontend to
-- POST /api/client-errors. The one table with text written by a browser, so it is narrow: a kind, a message
-- (300 chars), a stack (2000 chars) and the page PATH. The path check refuses '?' and '#', so a query string
-- (an OIDC code, a share slug) cannot be stored even by a bug. No actor, IP, user agent, cookie or token
-- column exists; the API scrubs e-mail addresses, JWTs and one-time codes from the text before the INSERT.
-- Purged after 90 days together with app_events (deploy/selfhost/scripts/purge-events.sh).
-- Forward-only and idempotent: a database built by `drizzle-kit push` from the new schema already has the table.
CREATE TABLE IF NOT EXISTS "client_errors" (
  "id" bigserial PRIMARY KEY NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "kind" text NOT NULL,
  "message" varchar(300) NOT NULL,
  "stack" varchar(2000),
  "path" varchar(200) NOT NULL,
  CONSTRAINT "client_errors_kind_check" CHECK ("kind" IN ('error', 'unhandledrejection')),
  CONSTRAINT "client_errors_path_check" CHECK ("path" LIKE '/%' AND position('?' in "path") = 0 AND position('#' in "path") = 0)
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "client_errors_created_idx" ON "client_errors" USING btree ("created_at");
