-- Trip budget (BUDGET-01 slice 1): the trip's main currency, its expenses and the manual exchange rates.
-- Money is an integer in the currency's minor unit (JPY 1500 = 1500, USD 12.50 = 1250); a float or numeric
-- never carries an amount. Rates are scaled by 1e8: 0.0061 base units per 1 JPY is 610000.
-- The base currency lives in its own table (not on trips) so no existing trip query or the public share
-- payload can ever return it. Forward-only and idempotent, like 0014.
-- Number 0016: 0015 and 0017 belong to other changes.
CREATE TABLE IF NOT EXISTS trip_budgets (
  trip_id       integer PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
  base_currency char(3) NOT NULL CHECK (base_currency ~ '^[A-Z]{3}$'),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS trip_expenses (
  id           serial PRIMARY KEY,
  trip_id      integer NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('planned', 'actual')),
  category     text NOT NULL CHECK (category IN ('lodging', 'transport', 'food', 'leisure', 'other')),
  description  varchar(255) NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor >= 0 AND amount_minor <= 1000000000000),
  currency     char(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  paid_on      date,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS trip_expenses_trip_idx ON trip_expenses (trip_id);

CREATE TABLE IF NOT EXISTS trip_fx_rates (
  trip_id  integer NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  currency char(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  -- base-currency units per ONE major unit of `currency`, times 1e8
  rate_e8  bigint NOT NULL CHECK (rate_e8 > 0 AND rate_e8 <= 1000000000000000),
  as_of    date NOT NULL,
  PRIMARY KEY (trip_id, currency)
);
