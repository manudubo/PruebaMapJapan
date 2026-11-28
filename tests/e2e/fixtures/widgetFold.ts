import type { Page } from '@playwright/test';

/**
 * News and events are disclosures (`<details class="widget-fold">`) that start closed (on the trip page at every width: they are secondary information)
 * (frontend/src/modules/widgetFold.ts). A person opens them by tapping the summary; the specs that read their content do the same.
 */
export async function unfoldWidgets(page: Page): Promise<void> {
  const closed = page.locator('details.widget-fold:not([open]) > summary:visible'); // a card whose section is hidden (no weather for this stop) has nothing to open
  for (let n = await closed.count(); n > 0; n = await closed.count()) await closed.first().click();
}
