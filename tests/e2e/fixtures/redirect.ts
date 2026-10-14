import type { Route } from '@playwright/test';

/**
 * Answer a navigation with a redirect to `location`.
 *
 * Playwright's WebKit cannot `route.fulfill` a 3xx ("Cannot fulfill with redirect status"), so
 * there the redirect is a tiny page that replaces itself; the browser lands on the same URL
 * (fragment included) and the app cannot tell the difference. Other engines get a real 302.
 */
export async function fulfillRedirect(route: Route, location: string): Promise<void> {
  const engine = route.request().frame().page().context().browser()?.browserType().name();
  if (engine !== 'webkit') {
    await route.fulfill({ status: 302, headers: { location } });
    return;
  }
  const target = JSON.stringify(location);
  await route.fulfill({
    status: 200,
    contentType: 'text/html',
    body: `<!doctype html><meta charset="utf-8"><script>location.replace(${target})</script>`,
  });
}
