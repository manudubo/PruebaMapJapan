/**
 * Hand-off from a transit leg to the Budget step (BUDGET-01 / TRANSIT-01 link). "Add to budget" on a leg stages
 * the parts of an expense that the leg already knows; the Budget step reads it once when it opens and fills the
 * add-expense form, leaving the amount to the person (a leg has no price, so there is no price column and no
 * migration). Kept in memory only: nothing is stored, nothing is sent, and the booking reference never travels.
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
