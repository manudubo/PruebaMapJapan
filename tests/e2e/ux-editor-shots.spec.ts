import { test } from '@playwright/test';
import { openEditorAt, mobileTrip } from './fixtures/mobileScreens';
import { layoutQuiet } from './fixtures/mobile';

// Evidence for docs/design/ux-redesign-v2/06-editor.md: screenshots and a target audit of the editor with fake data.
//   SHOTS_DIR=../docs/design/ux-redesign-v2/editor SKIP_REAL_AUTH=1 npx playwright test ux-editor-shots --project=chromium
test.use({ storageState: { cookies: [], origins: [] } });
const OUT = process.env['SHOTS_DIR'] ?? '/tmp/shots';

const trip = () => ({ ...mobileTrip(), name: 'Madrid, Barcelona, Lisbon and Porto: the long spring trip' });

const sizes = [
  { w: 390, h: 844, tag: '390x844' },
  { w: 1280, h: 800, tag: '1280x800' },
] as const;

for (const s of sizes) {
  for (const [name, hash] of [['route', '#route'], ['city', '#city/11']] as const) {
    test(`${name} ${s.tag}`, async ({ page }, info) => {
      await page.setViewportSize({ width: s.w, height: s.h });
      await openEditorAt(page, hash, trip());
      await layoutQuiet(page, 300);
      await page.screenshot({ path: `${OUT}/${name}-${s.tag}.png` });
      // every visible interactive control under 44px
      const small = await page.evaluate(() => {
        const out: string[] = [];
        document.querySelectorAll<HTMLElement>('#te-plan button, #te-plan a, #te-plan input:not([type=hidden]), #te-plan select, .te-bar a, .te-bar button, .te-tab').forEach((el) => {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) return;
          if (r.width < 44 || r.height < 44) out.push(`${el.tagName.toLowerCase()}.${el.className.toString().split(' ')[0]}[${el.getAttribute('data-role') ?? el.id ?? ''}] ${Math.round(r.width)}x${Math.round(r.height)}`);
        });
        return out;
      });
      const rows = await page.locator('.te-act').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
      const bar = await page.locator('.te-bar').evaluate((e) => Math.round(e.getBoundingClientRect().height));
      const title = await page.locator('#trip-name-heading').evaluate((e) => ({ clipped: e.scrollHeight > e.clientHeight + 1, h: Math.round(e.getBoundingClientRect().height) }));
      console.log(`ROWS ${name} ${s.tag} ${rows.join(',')} bar=${bar} title=${JSON.stringify(title)}`);
      info.annotations.push({ type: 'under-44', description: `${small.length}: ${small.join(' | ')}` });
      console.log(`UNDER44 ${name} ${s.tag} ${small.length}: ${small.join(' | ')}`);
    });
  }
}
