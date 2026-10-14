import { expect, type Page, type TestInfo } from '@playwright/test';

/**
 * Deterministic "no sideways page scroll" check with a readable failure.
 *
 * The verdict is the document itself: `documentElement.scrollWidth` must not exceed
 * `clientWidth`. Nothing is excluded from that (a clipped Leaflet pane that sits outside the map
 * does not widen the page, an unclipped one does, and only the browser knows which).
 *
 * When the page does overflow, EVERY element whose box ends beyond the viewport is reported, with
 * its geometry, position/transform and the ancestor chain with the `overflow` values that did (or
 * did not) clip it, so the culprit and the missing clip are named instead of guessed. The report is
 * attached to the test (`testInfo.attach`) and put in the failure message.
 *
 * Stability: call it after the thing it follows has settled (an awaited response, a visible
 * element); for the map use `settleMap` first, so zoom/fitBounds animation has ended.
 */

interface Link {
  el: string;
  position: string;
  overflowX: string;
  overflowY: string;
  contain: string;
  rect: string;
}

interface Offender {
  el: string;
  rect: string;
  position: string;
  transform: string;
  /** First ancestor whose overflow-x is not `visible` (or whose `contain` clips): the box that should have kept it in. */
  clippedBy: string;
  chain: Link[];
}

export interface SideScrollReport {
  step: string;
  viewport: { innerWidth: number; clientWidth: number; scrollWidth: number; bodyScrollWidth: number };
  overflow: number;
  offenders: Offender[];
  totalOffenders: number;
}

const MAX_OFFENDERS = 40;

export async function collectSideScroll(page: Page, step: string): Promise<SideScrollReport> {
  return page.evaluate(
    ({ step: label, max }) => {
      const de = document.documentElement;
      const describe = (el: Element): string => {
        const cls = typeof (el as HTMLElement).className === 'string' ? (el as HTMLElement).className.trim().split(/\s+/).filter(Boolean) : [];
        return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${cls.length ? `.${cls.join('.')}` : ''}`;
      };
      const box = (r: DOMRect): string => `x=${r.left.toFixed(1)}..${r.right.toFixed(1)} w=${r.width.toFixed(1)} y=${r.top.toFixed(1)} h=${r.height.toFixed(1)}`;
      const vw = de.clientWidth;
      const report = {
        step: label,
        viewport: { innerWidth: window.innerWidth, clientWidth: vw, scrollWidth: de.scrollWidth, bodyScrollWidth: document.body.scrollWidth },
        overflow: de.scrollWidth - vw,
        offenders: [] as Offender[],
        totalOffenders: 0,
      };
      if (report.overflow <= 0) return report;
      const all: Offender[] = [];
      for (const el of Array.from(document.body.querySelectorAll('*'))) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        if (r.right <= vw + 0.5) continue;
        const cs = getComputedStyle(el);
        const chain: Link[] = [];
        let clippedBy = 'none (nothing between it and the viewport clips it)';
        for (let p: Element | null = el.parentElement; p; p = p.parentElement) {
          const ps = getComputedStyle(p);
          chain.push({ el: describe(p), position: ps.position, overflowX: ps.overflowX, overflowY: ps.overflowY, contain: ps.contain, rect: box(p.getBoundingClientRect()) });
          const clips = ps.overflowX !== 'visible' || /paint|strict|content/.test(ps.contain);
          if (clips && clippedBy.startsWith('none')) clippedBy = `${describe(p)} (overflow-x: ${ps.overflowX}, contain: ${ps.contain}) but the page still scrolls`;
        }
        all.push({ el: describe(el), rect: box(r), position: cs.position, transform: cs.transform, clippedBy, chain });
      }
      report.totalOffenders = all.length;
      report.offenders = all.slice(0, max);
      return report;
    },
    { step, max: MAX_OFFENDERS },
  );
}

export function formatSideScroll(r: SideScrollReport): string {
  const head = `${r.step}: page scrolls sideways by ${r.overflow}px (scrollWidth ${r.viewport.scrollWidth} > clientWidth ${r.viewport.clientWidth}, innerWidth ${r.viewport.innerWidth}, body.scrollWidth ${r.viewport.bodyScrollWidth})`;
  const lines = r.offenders.map((o, i) => {
    const chain = o.chain.slice(0, 8).map((c) => `${c.el}[${c.position}; overflow-x:${c.overflowX}]`).join(' < ');
    return `  ${i + 1}. ${o.el}\n     ${o.rect}; position:${o.position}; transform:${o.transform}\n     clipped by: ${o.clippedBy}\n     ancestors: ${chain}`;
  });
  const more = r.totalOffenders > r.offenders.length ? `\n  ... and ${r.totalOffenders - r.offenders.length} more` : '';
  return `${head}\n${r.totalOffenders} element(s) end beyond the viewport:\n${lines.join('\n')}${more}`;
}

/** Fail, with the full report attached and in the message, when the page scrolls sideways. */
export async function expectNoSideScroll(page: Page, testInfo: TestInfo, step: string): Promise<void> {
  const report = await collectSideScroll(page, step);
  if (report.overflow <= 0) return;
  const text = formatSideScroll(report);
  await testInfo.attach(`side-scroll: ${step}`, { body: JSON.stringify(report, null, 2), contentType: 'application/json' });
  expect.soft(report.overflow, text).toBeLessThanOrEqual(0);
  expect(report.overflow, `${step}: scrollWidth - clientWidth`).toBeLessThanOrEqual(0);
}

/**
 * Wait until the Leaflet map is in its final state: no zoom/pan animation class, and the pane
 * transforms plus the tile count unchanged for `rounds` consecutive polls (fitBounds/flyTo done,
 * tiles laid out). Polling, not a fixed sleep.
 */
export async function settleMap(page: Page, selector = '#map', rounds = 6): Promise<void> {
  let last = '';
  let same = 0;
  await expect
    .poll(
      async () => {
        const now = await page.evaluate((sel) => {
          const m = document.querySelector(sel);
          if (!m) return 'no-map';
          const animating = m.classList.contains('leaflet-zoom-anim') || !!m.querySelector('.leaflet-zoom-anim');
          const pane = m.querySelector<HTMLElement>('.leaflet-map-pane');
          const tiles = m.querySelectorAll('.leaflet-tile').length;
          return `${animating ? 'anim' : 'idle'}|${pane?.style.transform ?? ''}|${m.querySelector<HTMLElement>('.leaflet-tile-pane')?.style.transform ?? ''}|${tiles}|${m.clientWidth}x${m.clientHeight}`;
        }, selector);
        same = now === last ? same + 1 : 0;
        last = now;
        return same;
      },
      { intervals: [100], timeout: 20_000, message: 'map settles (no animation, panes and tiles unchanged)' },
    )
    .toBeGreaterThanOrEqual(rounds);
}
