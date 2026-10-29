-- EXPORT-02: a private calendar subscription feed per trip (GET /api/calendar/<token>.ics), so the owner can
-- add the trip to Google Calendar, Apple Calendar or Outlook instead of importing a file.
-- A row exists exactly while the feed is ON: "Turn off" deletes it and "Reset link" replaces `token`, so an old
-- link has no row to match and answers the same 404 as a token that never existed.
-- The feed has its own table (not columns on trips) because trip rows are selected whole and spread into API
-- responses in several places: a credential on that row would reach the browser by accident.
--   token        : 43 URL-safe characters = 256 random bits (crypto.getRandomValues). Stored as is, not hashed, so the
--                  owner can copy the link again after a reload; it is never logged and only the owner's routes return it.
--   content_hash : sha256 of the feed body built with a fixed DTSTAMP; `modified_at` moves only when it changes.
--                  Together they give the feed an honest ETag, Last-Modified and DTSTAMP (child rows of a trip do not
--                  bump trips.updated_at).
-- Number 0020: 0017-0019 belong to other changes; the journal `when` is greater than the newest one already applied.
-- Forward-only and idempotent: a database built by `drizzle-kit push` from the new schema already has the table.
CREATE TABLE IF NOT EXISTS trip_calendar_feeds (
  trip_id      integer PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
  token        varchar(64) NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  rotated_at   timestamptz NOT NULL DEFAULT now(),
  content_hash varchar(64),
  modified_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT trip_calendar_feeds_token_check CHECK (token ~ '^[A-Za-z0-9_-]{43}$')
);
--> statement-breakpoint
-- The public feed finds its row by token.
CREATE UNIQUE INDEX IF NOT EXISTS trip_calendar_feeds_token_idx ON trip_calendar_feeds (token);
