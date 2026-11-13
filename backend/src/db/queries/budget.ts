import { and, asc, count, eq } from 'drizzle-orm';
import { asPgDatabase, type Db } from '../index';
import { withConcurrencyRetry } from '../retry';
import { tripBudgets, tripExpenses, tripFxRates } from '../schema';

// ---------------------------------------------------------------------------
// Trip budget queries. Every function takes a trip id the CALLER has already
// resolved through the ownership cascade (resolveTrip): nothing here knows
// about users, and every statement is also scoped by trip_id so an expense id
// from another trip can never be touched (SEC-22).
// ---------------------------------------------------------------------------

export type Expense = typeof tripExpenses.$inferSelect;
export type FxRate = Pick<typeof tripFxRates.$inferSelect, 'currency' | 'rate_e8' | 'as_of'>;

export interface Budget {
  /** NULL until the owner picks the trip's main currency. */
  base_currency: string | null;
  rates: FxRate[];
}

export type ExpenseData = {
  kind: Expense['kind'];
  category: Expense['category'];
  description: string;
  amount_minor: number;
  currency: string;
  paid_on?: string | null;
  /** Leg of the same trip this expense pays for; the caller has checked it belongs to the trip. */
  transit_id?: number | null;
};

export async function getBudget(db: Db, tripId: number): Promise<Budget> {
  const [budget] = await db.select().from(tripBudgets).where(eq(tripBudgets.trip_id, tripId));
  const rates = await db
    .select({ currency: tripFxRates.currency, rate_e8: tripFxRates.rate_e8, as_of: tripFxRates.as_of })
    .from(tripFxRates)
    .where(eq(tripFxRates.trip_id, tripId))
    .orderBy(asc(tripFxRates.currency));
  return { base_currency: budget?.base_currency ?? null, rates };
}

/**
 * Set the trip's main currency. Rates are "base units per one unit of X", so changing the base makes
 * every stored rate meaningless: they are deleted (the UI says so before it asks). Choosing the same
 * currency again keeps them. Returns the resulting budget.
 */
export async function setBaseCurrency(db: Db, tripId: number, currency: string): Promise<Budget> {
  const [previous] = await db.select().from(tripBudgets).where(eq(tripBudgets.trip_id, tripId));
  await withConcurrencyRetry('setBaseCurrency', () =>
    asPgDatabase(db)
      .insert(tripBudgets)
      .values({ trip_id: tripId, base_currency: currency })
      .onConflictDoUpdate({
        target: tripBudgets.trip_id,
        set: { base_currency: currency, updated_at: new Date() },
      }),
  );
  if (previous && previous.base_currency !== currency) {
    await db.delete(tripFxRates).where(eq(tripFxRates.trip_id, tripId));
  }
  return getBudget(db, tripId);
}

export async function upsertRate(
  db: Db,
  tripId: number,
  currency: string,
  rateE8: number,
  asOf: string,
): Promise<FxRate> {
  const [row] = await withConcurrencyRetry('upsertRate', () =>
    asPgDatabase(db)
      .insert(tripFxRates)
      .values({ trip_id: tripId, currency, rate_e8: rateE8, as_of: asOf })
      .onConflictDoUpdate({
        target: [tripFxRates.trip_id, tripFxRates.currency],
        set: { rate_e8: rateE8, as_of: asOf },
      })
      .returning({ currency: tripFxRates.currency, rate_e8: tripFxRates.rate_e8, as_of: tripFxRates.as_of }),
  );
  if (!row) throw new Error('upsertRate: no row returned');
  return row;
}

/** True when a rate was removed. */
export async function deleteRate(db: Db, tripId: number, currency: string): Promise<boolean> {
  const removed = await asPgDatabase(db)
    .delete(tripFxRates)
    .where(and(eq(tripFxRates.trip_id, tripId), eq(tripFxRates.currency, currency)))
    .returning({ currency: tripFxRates.currency });
  return removed.length > 0;
}

export async function listExpenses(db: Db, tripId: number): Promise<Expense[]> {
  return db
    .select()
    .from(tripExpenses)
    .where(eq(tripExpenses.trip_id, tripId))
    .orderBy(asc(tripExpenses.created_at), asc(tripExpenses.id));
}

export async function countExpenses(db: Db, tripId: number): Promise<number> {
  const [row] = await db.select({ n: count() }).from(tripExpenses).where(eq(tripExpenses.trip_id, tripId));
  return row?.n ?? 0;
}

export async function createExpense(db: Db, tripId: number, data: ExpenseData): Promise<Expense> {
  const [created] = await withConcurrencyRetry('createExpense', () =>
    asPgDatabase(db)
      .insert(tripExpenses)
      .values({ trip_id: tripId, ...data, paid_on: data.paid_on ?? null, transit_id: data.transit_id ?? null })
      .returning(),
  );
  if (!created) throw new Error('createExpense: insert returned no rows');
  return created;
}

/** The updated row, or undefined when the expense is not in this trip. */
export async function updateExpense(
  db: Db,
  tripId: number,
  expenseId: number,
  data: Partial<ExpenseData>,
): Promise<Expense | undefined> {
  const [updated] = await withConcurrencyRetry('updateExpense', () =>
    asPgDatabase(db)
      .update(tripExpenses)
      .set({ ...data, updated_at: new Date() })
      .where(and(eq(tripExpenses.id, expenseId), eq(tripExpenses.trip_id, tripId)))
      .returning(),
  );
  return updated;
}

/** True when an expense was removed. */
export async function deleteExpense(db: Db, tripId: number, expenseId: number): Promise<boolean> {
  const removed = await asPgDatabase(db)
    .delete(tripExpenses)
    .where(and(eq(tripExpenses.id, expenseId), eq(tripExpenses.trip_id, tripId)))
    .returning({ id: tripExpenses.id });
  return removed.length > 0;
}
