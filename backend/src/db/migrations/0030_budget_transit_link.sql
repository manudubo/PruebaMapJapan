-- BUDGET-01 follow-up: tie the budget to the transit legs (docs/design/BUDGET-CURRENCY.md section 8).
-- 1) A leg may carry an optional price, in the same shape and with the same limits as a budget expense:
--    an integer in the currency's minor unit plus an ISO 4217 code. Both are set or both are NULL.
--    It is the owner's private data like the budget itself: the API drops it for collaborators, and the public
--    payload and the calendar feed project it out.
-- 2) A budget expense may point at the leg it pays for. Deleting the leg keeps the expense (SET NULL).
--    That the leg belongs to the expense's own trip is checked by the route (a composite foreign key cannot
--    use SET NULL on one column before PostgreSQL 15).
-- Adding nullable columns is a metadata change. Forward-only and idempotent: a database built by
-- `drizzle-kit push` from the new schema already has all of it, so the check constraint is added only when absent.
ALTER TABLE transits ADD COLUMN IF NOT EXISTS price_minor bigint;
--> statement-breakpoint
ALTER TABLE transits ADD COLUMN IF NOT EXISTS price_currency char(3);
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transits_price_check' AND conrelid = 'transits'::regclass) THEN
    ALTER TABLE transits ADD CONSTRAINT transits_price_check CHECK (
      (price_minor IS NULL AND price_currency IS NULL)
      OR (price_minor IS NOT NULL AND price_currency IS NOT NULL
          AND price_minor >= 0 AND price_minor <= 1000000000000
          AND price_currency ~ '^[A-Z]{3}$')
    );
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE trip_expenses ADD COLUMN IF NOT EXISTS transit_id integer REFERENCES transits(id) ON DELETE SET NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS trip_expenses_transit_idx ON trip_expenses (transit_id) WHERE transit_id IS NOT NULL;
