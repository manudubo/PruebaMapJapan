import { expect, test } from '@playwright/test';
import { probe, probeReport } from './fixtures/probe';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { CLIENT_ID, KEYCLOAK_URL, REALM, REDIRECT_URI, REQUIRE_KC, authorizeUrl, pkce } from './fixtures/realStack';

/**
 * CONTRACT: the Keycloak page snapshots (tests/e2e/fixtures/idp-theme/*.html, rendered offline by
 * idp-theme-render.spec.ts and friends) still describe what the REAL Keycloak 26.6.1 renders with
 * this checkout's theme. A snapshot is a fake of a page; nothing else notices when a Keycloak
 * upgrade or a template change makes it stale (capture.mjs is run by hand).
 *
 * The check is structural: the set of element ids (the hooks the theme CSS/JS and the specs use)
 * of the live page must equal the snapshot's. Three snapshots can be reproduced without creating
 * users: the sign-in page and the "invalid redirect uri" and "unknown client" error pages. The others (password, passkey, update-password, expired-session, logged-out info pages) are a
 * residual gap listed in docs/design/TEST-FIDELITY.md.
 *
 * Needs the throwaway Keycloak of keycloak-flow.yml with this checkout's theme; fixme without it
 * (CI_KEYCLOAK=1 makes it required).
 */

const SNAPSHOTS = path.resolve(__dirname, 'fixtures/idp-theme');

/** Sorted ids of the elements of an HTML document (script bodies and the resources hash are ignored). */
function idsOf(html: string): string[] {
  const body = html.replace(/<script[\s\S]*?<\/script>/g, '');
  return [...new Set([...body.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]!))].sort();
}

test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ request }) => {
  const realm = await probe(request, `${KEYCLOAK_URL}/realms/${REALM}`);
  test.fixme(!realm?.ok() && !REQUIRE_KC, 'needs Keycloak with realm japan-trip and the japan-trip theme (keycloak-flow.yml)');
  expect(realm?.ok(), `realm ${REALM}: ${probeReport(`${KEYCLOAK_URL}/realms/${REALM}`)}`).toBe(true);
});

const cases: Array<{ name: string; url: () => string }> = [
  { name: 'username', url: () => authorizeUrl({ challenge: pkce().challenge, responseMode: 'query' }) },
  { name: 'error', url: () => authorizeUrl({ challenge: pkce().challenge, redirectUri: 'https://evil.example/' }) },
  { name: 'error-client', url: () => authorizeUrl({ challenge: pkce().challenge, clientId: 'no-such-client' }) },
];

for (const { name, url } of cases) {
  test(`snapshot ${name}.html has the element ids the real page has`, async ({ browser }) => {
    expect(CLIENT_ID).toBe('japan-trip-frontend');
    const context = await browser.newContext({ locale: 'en-US' });
    try {
      const page = await context.newPage();
      await page.goto(url());
      await page.waitForLoadState('domcontentloaded');
      const live = idsOf(await page.content());
      const snapshot = idsOf(readFileSync(path.join(SNAPSHOTS, `${name}.html`), 'utf8'));
      expect(live.length, 'a rendered page with ids').toBeGreaterThan(3);
      expect(live, `ids of the live page vs fixtures/idp-theme/${name}.html (regenerate with capture.mjs)`).toEqual(snapshot);
    } finally {
      await context.close();
    }
  });
}
