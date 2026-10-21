-- Trip countries are chosen by the owner (Trip tab), not only derived from the destinations.
-- ISO 3166-1 alpha-2 codes, upper case; the API validates (max 30, ^[A-Z]{2}$, deduplicated).
-- An empty array means "not chosen": clients then fall back to the countries of the destinations,
-- so every existing trip keeps working untouched. Forward-only and idempotent: a database built by
-- `drizzle-kit push` from the new schema already has the column.
ALTER TABLE trips ADD COLUMN IF NOT EXISTS countries text[] NOT NULL DEFAULT '{}';
