import type { Page } from '@playwright/test';

/**
 * News and events are disclosures (`<details class="widget-fold">`) that start closed on a phone
 * (frontend/src/modules/widgetFold.ts). A person opens them by tapping the summary; the specs that read their content do the same.
 */
export async function unfoldWidgets(page: Page): Promise<void> {
  const closed = page.locator('details.widget-fold:not([open]) > summary');
  for (let n = await closed.count(); n > 0; n = await closed.count()) await closed.first().click();
}
