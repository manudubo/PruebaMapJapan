-- TRANSIT-01: transit legs (flight, train, bus, car, ferry, other) between two stops of a trip.
--
-- A leg belongs to a trip and names the stop it leaves (from_destination_id) and the stop it
-- reaches (to_destination_id). Deleting the trip, or either stop, deletes the leg (a leg whose end
-- no longer exists means nothing).
--
-- Times are wall-clock times at the place they refer to (timestamp WITHOUT time zone): a flight
-- that leaves Tokyo at 09:00 and lands in Osaka at 10:15 shows exactly those clock times. The
-- arrive >= depart check therefore compares clock readings, like the date rules of 0008 do, and is
-- only meaningful for legs that stay in one time zone; the UI says so. Every column but the trip
-- and the two stops is optional so a half-planned leg ("train, no times yet") can be saved.
--
-- reference_code is user data (a booking reference / PNR): bounded here, never logged by the API
-- and left out of the public share payload.
--
-- Forward-only and idempotent: a database built by `drizzle-kit push` already has the table.

-- Target of the composite foreign keys below: the DB itself guarantees that a leg's stops belong
-- to the leg's trip, so a racing request cannot attach a leg to a stop of another trip.
CREATE UNIQUE INDEX IF NOT EXISTS "destinations_trip_id_id_idx" ON "destinations" ("trip_id", "id");--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "transits" (
  "id" serial PRIMARY KEY NOT NULL,
  "trip_id" integer NOT NULL,
  "from_destination_id" integer NOT NULL,
  "to_destination_id" integer NOT NULL,
  "mode" text NOT NULL,
  "carrier" varchar(100),
  "number" varchar(40),
  "from_place" varchar(255),
  "to_place" varchar(255),
  "depart_at" timestamp,
  "arrive_at" timestamp,
  "reference_code" varchar(64),
  "notes" text,
  "order_index" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "transits_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE,
  CONSTRAINT "transits_from_stop_fk" FOREIGN KEY ("trip_id", "from_destination_id") REFERENCES "destinations"("trip_id", "id") ON DELETE CASCADE,
  CONSTRAINT "transits_to_stop_fk" FOREIGN KEY ("trip_id", "to_destination_id") REFERENCES "destinations"("trip_id", "id") ON DELETE CASCADE,
  CONSTRAINT "transits_mode_check" CHECK ("mode" IN ('flight', 'train', 'bus', 'car', 'ferry', 'other')),
  CONSTRAINT "transits_distinct_stops_check" CHECK ("from_destination_id" <> "to_destination_id"),
  CONSTRAINT "transits_times_order_check" CHECK ("depart_at" IS NULL OR "arrive_at" IS NULL OR "arrive_at" >= "depart_at"),
  CONSTRAINT "transits_notes_length_check" CHECK ("notes" IS NULL OR char_length("notes") <= 2000)
);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "transits_trip_id_idx" ON "transits" ("trip_id", "order_index", "id");
