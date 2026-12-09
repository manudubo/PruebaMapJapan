import type { Page } from '@playwright/test';

/**
 * Make the dashboard's optimistic "Create trip" (V4-05) fall back to its direct path: the hand-over to the editor needs
 * sessionStorage, and when that is blocked the panel waits for the API and shows the answer inside the dialog (the same
 * path a build with VITE_FEATURE_OPTIMISTIC_CREATE=off takes). Specs about server answers in the dialog call this first.
 */
export async function forceDirectCreate(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === 'travelmap.pendingTrip') return;
      return set.call(this, key, value);
    };
  });
}
