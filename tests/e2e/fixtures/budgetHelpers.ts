import { expect, type Page } from '@playwright/test';
import { mockKeycloakLoggedIn } from './mockKeycloak';
import { stubMapThirdParty } from './mockThirdParty';
import { mockTripStore, emptyTrip } from './mockTripStore';
import { mockBudget, type BudgetFake, type BudgetOptions, type FakeExpense } from './mockBudget';

/** Shared by the budget specs (budget, budget-es, budget-a11y): sample data and the way to reach the Budget step. */

export const X = (id: number, o: Partial<FakeExpense> = {}): FakeExpense => ({
  id, kind: 'actual', category: 'food', description: 'Ramen', amount_minor: 1500, currency: 'JPY', paid_on: null, transit_id: null, ...o,
});

/** A spread of everything the page can show: both kinds, several categories, a foreign currency with a rate and one without. */
export const DATA: BudgetOptions = {
  base: 'JPY',
  rates: [{ currency: 'USD', rate_e8: 15_000_000_000, as_of: '2026-03-01' }],
  expenses: [
    X(1, { description: 'Ramen at Ichiran', amount_minor: 1500, paid_on: '2026-03-02' }),
    X(2, { description: 'Hotel Shibuya', kind: 'planned', category: 'lodging', amount_minor: 90000, paid_on: '2026-03-01' }),
    X(3, { description: 'Hotel Shibuya', category: 'lodging', amount_minor: 82000, paid_on: '2026-03-01' }),
    X(4, { description: 'Shinkansen to Kyoto', kind: 'planned', category: 'transport', amount_minor: 14500 }),
    X(5, { description: 'Museum ticket', category: 'leisure', amount_minor: 1250, currency: 'USD' }),
    X(6, { description: 'Souvenir, "tea" set', category: 'other', amount_minor: 4000, currency: 'EUR' }),
  ],
};

export async function openBudget(page: Page, options: BudgetOptions = DATA, trip: unknown = emptyTrip()): Promise<BudgetFake> {
  await mockKeycloakLoggedIn(page);
  await stubMapThirdParty(page);
  await mockTripStore(page, { trips: [trip] });
  const fake = await mockBudget(page, options);
  await page.goto('trip-edit.html?tripId=1#budget');
  await expect(page.locator('#te-workspace')).toBeVisible();
  // Loaded (the currency block is shown) or failed (the banner is): whichever comes.
  await page.waitForFunction(() => {
    const loaded = document.querySelector<HTMLElement>('#budget-currency');
    const failed = document.querySelector<HTMLElement>('#budget-load-error');
    return (loaded !== null && loaded.offsetParent !== null) || (failed !== null && !failed.hidden);
  });
  return fake;
}

export const fold = (page: Page, id: string) => page.locator(`details#${id}`);
