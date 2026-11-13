/**
 * Hand-off from a transit leg to the Budget step (BUDGET-01 / TRANSIT-01 link). "Add to budget" on a leg stages
 * the parts of an expense that the leg already knows; the Budget step reads it once when it opens and fills the
 * add-expense form: the leg itself (the expense is saved linked to it, migration 0030) and, when the leg has a
 * price, that amount and currency. Without a price the amount is left to the person. Kept in memory only:
 * nothing is stored or sent until the person saves the expense, and the booking reference never travels.
 *
 * Eager and tiny on purpose: the route step (always loaded) stages, the lazy budget chunk takes.
 */

export interface BudgetPrefill {
  kind: 'planned';
  category: 'transport';
  /** At most 255 characters (the API's limit). */
  description: string;
  /** The day the leg departs, or null while its stop has no date. */
  paid_on: string | null;
  /** Server id of the leg, or null while the leg is not saved yet (then there is nothing to link). */
  transit_id: number | null;
  /** The leg's own price in minor units, or null when it has none. */
  price: { minor: number; currency: string } | null;
}

let pending: BudgetPrefill | null = null;

export function stageBudgetPrefill(draft: BudgetPrefill): void {
  pending = { ...draft, description: draft.description.slice(0, 255) };
}

/** The staged draft, once: asking again gives null. */
export function takeBudgetPrefill(): BudgetPrefill | null {
  const draft = pending;
  pending = null;
  return draft;
}
