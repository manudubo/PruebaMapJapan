import type { Page } from '@playwright/test';
import { collectSideScroll, formatSideScroll } from './sideScroll';

/**
 * Layout assertions for the visual bugs a trained eye catches and a unit test does not (docs/practices/ui-layout-review.md).
 * Each `check*` returns a list of readable failures (empty = pass) so one spec can run them all against a page and report
 * every offender at once, with selectors, boxes and the viewport. Used by `ui-layout-lint.spec.ts`; `controls-consistency.spec.ts`
 * reuses `barBoxes` / `footerBoxes`.
 *
 * All browser-side code lives in one installed probe (`window.__jpLayout`) because `page.evaluate` bodies are serialised and
 * cannot share closures. Nothing here changes the page except scrolling, and `scrollTo` is restored to 0 at the end.
 */

export const LAYOUT_WIDTHS = [390, 768, 1280, 1920] as const;
export const LAYOUT_THEMES = ['light', 'dark'] as const;
export type LayoutTheme = (typeof LAYOUT_THEMES)[number];

/** Words a desktop reader must not meet unless the feature is phone-only (allow-list: deviceWordAllowlist.ts). */
export const DEVICE_WORDS = /\b(phones?|smartphones?|mobile|teléfonos?|telefonos?|celulares?|celular|móviles?|moviles?)\b/i;

interface Probe {
  describe(el: Element): string;
  deepHit(x: number, y: number): Element | null;
  stickyOrFixedOf(el: Element | null): Element | null;
  stickies(): Element[];
}

/** Installs the shared probe. Cheap; call at the start of every check (a reload would drop it). */
async function install(page: Page): Promise<void> {
  await page.evaluate(() => {
    const describe = (el: Element): string => {
      const cls = typeof (el as HTMLElement).className === 'string' ? (el as HTMLElement).className.trim().split(/\s+/).filter(Boolean).slice(0, 3) : [];
      return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${cls.length ? `.${cls.join('.')}` : ''}`;
    };
    const parentOf = (el: Element): Element | null => el.parentElement ?? ((el.getRootNode() as ShadowRoot).host ?? null);
    const deepHit = (x: number, y: number): Element | null => {
      let el = document.elementFromPoint(x, y);
      while (el?.shadowRoot) {
        const inner = el.shadowRoot.elementFromPoint(x, y);
        if (!inner || inner === el) break;
        el = inner;
      }
      return el;
    };
    const isStickyOrFixed = (el: Element): boolean => {
      const p = getComputedStyle(el).position;
      return p === 'sticky' || p === 'fixed';
    };
    const stickyOrFixedOf = (start: Element | null): Element | null => {
      for (let el = start; el; el = parentOf(el)) if (isStickyOrFixed(el)) return el;
      return null;
    };
    const stickies = (): Element[] => {
      const out: Element[] = [];
      const walk = (root: ParentNode): void => {
        for (const el of Array.from(root.querySelectorAll('*'))) {
          if (isStickyOrFixed(el)) out.push(el);
          if (el.shadowRoot) walk(el.shadowRoot);
        }
      };
      walk(document);
      return out;
    };
    (window as unknown as { __jpLayout: Probe }).__jpLayout = { describe, deepHit, stickyOrFixedOf, stickies };
  });
}

// --------------------------------------------------------------------------------------------------------------------
// (i) Overlap and sticky bars
// --------------------------------------------------------------------------------------------------------------------

/**
 * Scrolls through the page (a step of 40 % of the window, plus the offsets that bring every top-level block of the page and of
 * the city view to the middle of the window, plus the very bottom) and at each offset:
 *  - OCCLUDED: for every visible content block (headings, rows, buttons, links, fields, labels) that is not itself part of a
 *    sticky/fixed element, sample its centre with `elementFromPoint`; when the topmost element is inside a sticky/fixed element
 *    that does not contain the block, the sticky element paints over content. Blocks scrolled under a bar stuck to the top or
 *    the bottom edge are skipped (that is what a bar is for); a sticky map pane is not a bar, so nothing may sit under it.
 *  - GAP: a bar stuck at `top: N` (N > 0) must have other stuck bars covering 0..N, otherwise page content scrolls past above it
 *    (the navbar that stopped sticking, a `--jp-nav-h` that no longer matches the nav).
 *  - ANCHOR: `scrollIntoView` of the page's in-page anchor targets and of the last block must land below the stuck top bars
 *    (the `scroll-padding` / `scroll-margin` rule).
 */
export async function checkStickyAndOverlap(page: Page): Promise<string[]> {
  await install(page);
  const vp = page.viewportSize();
  const label = `${vp?.width}x${vp?.height}`;
  const found = await page.evaluate(async () => {
    const P = (window as unknown as { __jpLayout: Probe }).__jpLayout;
    const failures: string[] = [];
    const seen = new Set<string>();
    const add = (key: string, msg: string): void => { if (!seen.has(key)) { seen.add(key); failures.push(msg); } };
    const root = document.documentElement;
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    const goto = (y: number): void => window.scrollTo({ top: y, behavior: 'instant' as ScrollBehavior });
    const maxY = (): number => Math.max(0, root.scrollHeight - vh);
    const text = (el: Element): string => (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);

    // Offsets to visit.
    goto(0);
    const offsets = new Set<number>([0, maxY()]);
    for (let y = 0; y <= maxY(); y += Math.round(vh * 0.4)) offsets.add(y);
    const blocks = Array.from(document.querySelectorAll('main > *, #view-city > *, #trip-card > *, .page-card > *, .container > *, #main-content > *'));
    for (const b of blocks) {
      const r = b.getBoundingClientRect();
      if (!r.height) continue;
      offsets.add(Math.max(0, Math.min(maxY(), Math.round(r.top + window.scrollY - vh * 0.4))));
      offsets.add(Math.max(0, Math.min(maxY(), Math.round(r.bottom + window.scrollY - vh * 0.6))));
    }
    const ys = Array.from(offsets).sort((a, b) => a - b);

    // computed `top`/`bottom` of a fixed box are used values (never 'auto'), so a fixed bar is told by where it sits.
    const isTopBar = (s: Element): boolean => {
      const cs = getComputedStyle(s);
      const r = s.getBoundingClientRect();
      if (r.height >= 200 || r.height <= 0) return false;
      return cs.position === 'fixed' ? r.top < vh / 2 : cs.top !== 'auto' && Math.abs(r.top - parseFloat(cs.top)) <= 1;
    };
    const isBottomBar = (s: Element): boolean => {
      const cs = getComputedStyle(s);
      const r = s.getBoundingClientRect();
      if (r.height >= 200 || r.height <= 0) return false;
      return cs.position === 'fixed' ? r.bottom > vh / 2 : cs.bottom !== 'auto' && Math.abs(vh - r.bottom - parseFloat(cs.bottom)) <= 1;
    };
    const opaque = (e: Element): boolean => {
      const c = getComputedStyle(e).backgroundColor;
      if (!c || c === 'transparent') return false;
      const m = /\/\s*([\d.]+%?)\s*\)$/.exec(c) ?? /^rgba\(([^)]*,\s*)([\d.]+)\)$/.exec(c);
      if (!m) return true;
      const a = parseFloat(m[m.length - 1]!) / (m[m.length - 1]!.endsWith('%') ? 100 : 1);
      return a >= 0.99;
    };
    const CONTENT = 'h1,h2,h3,summary,button,a,input,select,textarea,p,li,label';
    for (const y of ys) {
      goto(y);
      const sticky = P.stickies().filter((s) => {
        const r = s.getBoundingClientRect();
        const cs = getComputedStyle(s);
        return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !s.matches('.skip-link, [hidden]') && r.bottom > 0 && r.top < vh;
      });
      // Bars: short sticky/fixed elements actually pinned to the top or the bottom edge of the window.
      const topBars = sticky.filter((s) => isTopBar(s));
      const bottomBars = sticky.filter((s) => isBottomBar(s));
      const topEdge = Math.max(0, ...topBars.map((s) => s.getBoundingClientRect().bottom));
      const bottomEdge = Math.min(vh, ...bottomBars.map((s) => s.getBoundingClientRect().top));

      // GAP: content must not be able to scroll past above a stuck bar.
      for (const bar of topBars) {
        const r = bar.getBoundingClientRect();
        const need = r.top;
        if (need <= 1) continue;
        const covered = topBars.filter((o) => o !== bar && o.getBoundingClientRect().top < need - 1 && o.getBoundingClientRect().height > 0);
        const reach = Math.max(0, ...covered.map((o) => o.getBoundingClientRect().bottom));
        if (reach < need - 1) {
          add(`gap:${P.describe(bar)}`, `GAP: ${P.describe(bar)} is stuck ${need.toFixed(0)}px from the top but nothing sticky covers 0..${need.toFixed(0)}px (covered up to ${reach.toFixed(0)}px) at scrollY=${y}: page content scrolls past above it. The bar above it is not sticky, or --jp-nav-h does not match the bar's real height.`);
        }
      }

      // OCCLUDED: no sticky/fixed element may paint over, or show through, a content block. Walk the stack of painted layers under
      // sample points of the block (left, middle, right of its row) that lie inside a sticky box: the first opaque layer must not
      // belong to the sticky element. Transparent content above the sticky element (text of a row with no background) does not
      // protect the row: the sticky element is then visible behind the text, which is exactly how the map covered the weather rows.
      const rects = sticky.map((s) => ({ s, r: s.getBoundingClientRect() }));
      for (const el of Array.from(document.body.querySelectorAll(CONTENT))) {
        if (P.stickyOrFixedOf(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.opacity === '0' || el.closest('.sr-only, [hidden], [inert], .skip-link')) continue;
        if (r.top < topEdge - 0.5 || r.bottom > bottomEdge + 0.5 || r.left < 0 || r.right > vw) continue;
        const yy = r.top + r.height / 2;
        for (const f of [0.1, 0.5, 0.9]) {
          const x = r.left + r.width * f;
          const over = rects.filter((o) => !o.s.contains(el) && x >= o.r.left && x <= o.r.right && yy >= o.r.top && yy <= o.r.bottom);
          if (!over.length) continue;
          for (const e of document.elementsFromPoint(x, yy)) {
            const s = P.stickyOrFixedOf(e);
            if (s && over.some((o) => o.s === s)) {
              add(`occ:${P.describe(el)}>${P.describe(s)}`, `OCCLUDED: ${P.describe(el)} ("${text(el)}") has ${P.describe(s)} painted over or behind it, with nothing opaque in between, at scrollY=${y} (point ${x.toFixed(0)},${yy.toFixed(0)}, layer ${P.describe(e)}). A sticky/fixed element must never paint over content: give the covered block an opaque background and a z-index token (--jp-z-raised), or bound the sticky element's travel.`);
              break;
            }
            if (s) continue; // a different sticky layer (a bar): not this check's business
            if (opaque(e)) break; // an opaque layer above the sticky element hides it
          }
        }
      }
      }

    // ANCHOR: scrollIntoView honours scroll-padding / scroll-margin; the target must clear the stuck top bars.
    goto(0);
    const targets: Element[] = [];
    for (const a of Array.from(document.querySelectorAll('a[href^="#"]'))) {
      const id = a.getAttribute('href')!.slice(1);
      const t = id ? document.getElementById(id) : null;
      if (t && t.getBoundingClientRect().height > 0) targets.push(t);
    }
    const last = Array.from(document.querySelectorAll('main h2, main h3, main section, #main-content > *')).filter((e) => e.getBoundingClientRect().height > 0).pop();
    if (last) targets.push(last);
    for (const t of targets.slice(0, 8)) {
      t.scrollIntoView({ block: 'start', behavior: 'instant' as ScrollBehavior });
      const bars = P.stickies().filter((s) => isTopBar(s) && !s.contains(t));
      const edge = Math.max(0, ...bars.map((s) => s.getBoundingClientRect().bottom));
      const r = t.getBoundingClientRect();
      const atEnd = Math.abs(window.scrollY - maxY()) <= 1; // a target near the page end cannot be scrolled further
      if (!atEnd && r.top < edge - 1) {
        add(`anchor:${P.describe(t)}`, `ANCHOR: ${P.describe(t)} scrolled into view starts at ${r.top.toFixed(0)}px, under the sticky bars that end at ${edge.toFixed(0)}px. Add scroll-padding-top / scroll-margin-top built from --jp-nav-h and the bar's token height.`);
      }
    }
    goto(0);
    return failures;
  });
  return found.map((f) => `[${label}] ${f}`);
}

// --------------------------------------------------------------------------------------------------------------------
// (ii) Edges
// --------------------------------------------------------------------------------------------------------------------

/** Every visible selector's left and right edge must match the first one's, within `tol` px. Missing or hidden = failure. */
export async function checkEdges(page: Page, selectors: string[], tol = 1, sides: 'both' | 'left' | 'right' = 'both'): Promise<string[]> {
  const boxes = await page.evaluate((sels) => sels.map((sel) => {
    const el = Array.from(document.querySelectorAll(sel)).find((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
    if (!el) return { sel, left: NaN, right: NaN };
    const r = el.getBoundingClientRect();
    return { sel, left: r.left, right: r.right };
  }), selectors);
  const out: string[] = [];
  const missing = boxes.filter((b) => Number.isNaN(b.left));
  for (const m of missing) out.push(`EDGES: ${m.sel} is not on the page (or has no size); the page changed or the fixture is wrong`);
  const there = boxes.filter((b) => !Number.isNaN(b.left));
  if (there.length < 2) return out;
  const lefts = there.map((b) => b.left);
  const rights = there.map((b) => b.right);
  if ((sides !== 'right' && Math.max(...lefts) - Math.min(...lefts) > tol) || (sides !== 'left' && Math.max(...rights) - Math.min(...rights) > tol)) {
    out.push(`EDGES: sections do not share one left and right edge (tolerance ${tol}px). Every top-level block must sit on the page container's edges: ${there.map((b) => `${b.sel} ${b.left.toFixed(1)}..${b.right.toFixed(1)}`).join(' | ')}`);
  }
  return out;
}

// --------------------------------------------------------------------------------------------------------------------
// (iii) Control groups (shared with controls-consistency.spec.ts)
// --------------------------------------------------------------------------------------------------------------------

export interface Box { what: string; h: number; mid: number; top: number; bottom: number }

/** Boxes of the controls of the top bar (inside travel-nav's shadow root) plus the search button. */
export async function barBoxes(page: Page): Promise<Box[]> {
  return page.evaluate(() => {
    const out: { what: string; h: number; mid: number; top: number; bottom: number }[] = [];
    const root = document.querySelector('travel-nav')?.shadowRoot;
    const push = (el: Element | null | undefined, what: string): void => {
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      out.push({ what, h: r.height, mid: r.top + r.height / 2, top: r.top, bottom: r.bottom });
    };
    root?.querySelectorAll('.nav-link, .nav-auth-user, .nav-auth-btn, .theme-toggle').forEach((el) => push(el, String(el.className)));
    push(document.querySelector('search-bar'), 'search-bar');
    return out;
  });
}

/** Boxes of the links and selects of the page footer. */
export async function footerBoxes(page: Page): Promise<Box[]> {
  return page.evaluate(() => {
    const out: { what: string; h: number; mid: number; top: number; bottom: number }[] = [];
    document.querySelectorAll('.site-footer a, .site-footer select').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width && r.height) out.push({ what: el.tagName + (el.id ? '#' + el.id : ''), h: r.height, mid: r.top + r.height / 2, top: r.top, bottom: r.bottom });
    });
    return out;
  });
}

/** One height for every box and, among boxes on the same row, one vertical centre. */
export function uniformBoxes(group: string, boxes: Box[], tol = 1): string[] {
  const out: string[] = [];
  if (!boxes.length) return [`CONTROLS: no controls found in the ${group}`];
  const h0 = boxes[0]!.h;
  for (const b of boxes) if (Math.abs(b.h - h0) > tol) out.push(`CONTROLS: in the ${group}, ${b.what} is ${b.h.toFixed(1)}px tall but ${boxes[0]!.what} is ${h0.toFixed(1)}px (every control uses --jp-control-h)`);
  for (const b of boxes) {
    const sameRow = boxes.filter((o) => o !== b && Math.min(o.bottom, b.bottom) - Math.max(o.top, b.top) > Math.min(o.h, b.h) / 2);
    for (const o of sameRow) if (Math.abs(o.mid - b.mid) > tol) out.push(`CONTROLS: in the ${group}, ${b.what} (centre ${b.mid.toFixed(1)}) and ${o.what} (centre ${o.mid.toFixed(1)}) share a row but not a centre line`);
  }
  return [...new Set(out)];
}

/** The top bar is collapsed on purpose up to 640 px (phone shell), so it is only measured above that. */
export async function checkControlGroups(page: Page, expectBar: boolean): Promise<string[]> {
  const out: string[] = [];
  const width = page.viewportSize()?.width ?? 0;
  if (width > 640 && expectBar) out.push(...uniformBoxes('top bar', await barBoxes(page)));
  const foot = await footerBoxes(page);
  if (foot.length) out.push(...uniformBoxes('footer', foot));
  return out;
}

// --------------------------------------------------------------------------------------------------------------------
// (iv) Selects, (v) overflow, (vii) clipped labels
// --------------------------------------------------------------------------------------------------------------------

/** Every visible `select` keeps room for its arrow: computed padding-right >= `min` px. Looks inside shadow roots too. */
export async function checkSelects(page: Page, min = 28): Promise<string[]> {
  await install(page);
  return page.evaluate((limit) => {
    const P = (window as unknown as { __jpLayout: Probe }).__jpLayout;
    const out: string[] = [];
    const walk = (root: ParentNode): void => {
      for (const el of Array.from(root.querySelectorAll('*'))) {
        if (el instanceof HTMLSelectElement && el.getBoundingClientRect().width > 0 && !el.multiple && el.size <= 1) {
          const pr = parseFloat(getComputedStyle(el).paddingRight);
          if (pr < limit) out.push(`SELECT: ${P.describe(el)} has padding-right ${pr}px (< ${limit}px): its arrow touches the box edge. Use the global select chevron rule (controls.md), not a local appearance reset.`);
        }
        if (el.shadowRoot) walk(el.shadowRoot);
      }
    };
    walk(document);
    return out;
  }, min);
}

/** No sideways page scroll: reuses the report of fixtures/sideScroll.ts (names every element past the edge). */
export async function checkNoHorizontalOverflow(page: Page, step: string): Promise<string[]> {
  const r = await collectSideScroll(page, step);
  return r.overflow > 1 ? [`OVERFLOW: ${formatSideScroll(r)}`] : [];
}

/** Buttons, button-like links and summaries whose label runs past the box that holds it. */
export async function checkClippedLabels(page: Page): Promise<string[]> {
  await install(page);
  return page.evaluate(() => {
    const P = (window as unknown as { __jpLayout: Probe }).__jpLayout;
    const out: string[] = [];
    const sel = 'button, [role="button"], a.btn, .btn, summary, [class*="btn-"], .nav-link';
    const check = (el: Element): void => {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || el.closest('.sr-only, [hidden]')) return;
      // Union of the boxes of the VISIBLE text nodes (screen-reader-only text is clipped to 1px on purpose).
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let l = Infinity, tp = Infinity, rt = -Infinity, bt = -Infinity;
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const host = n.parentElement;
        if (!host || !(n.textContent ?? '').trim() || host.closest('.sr-only, [hidden], [aria-hidden="true"]')) continue;
        const hb = host.getBoundingClientRect();
        if (hb.width <= 2 || hb.height <= 2) continue; // visually hidden text (any clip technique) is 1px
        const range = document.createRange();
        range.selectNodeContents(n);
        const b = range.getBoundingClientRect();
        if (!b.width || !b.height) continue;
        l = Math.min(l, b.left); tp = Math.min(tp, b.top); rt = Math.max(rt, b.right); bt = Math.max(bt, b.bottom);
      }
      if (!Number.isFinite(l)) return;
      const t = { left: l, top: tp, right: rt, bottom: bt, width: rt - l, height: bt - tp };
      const over = Math.max(t.right - r.right, r.left - t.left, t.bottom - r.bottom, r.top - t.top);
      if (over > 1.5) out.push(`CLIPPED: the label of ${P.describe(el)} ("${(el.textContent ?? '').trim().slice(0, 30)}") overflows its box by ${over.toFixed(1)}px (box ${r.width.toFixed(0)}x${r.height.toFixed(0)}, text ${t.width.toFixed(0)}x${t.height.toFixed(0)})`);
    };
    const walk = (root: ParentNode): void => {
      for (const el of Array.from(root.querySelectorAll(sel))) check(el);
      for (const el of Array.from(root.querySelectorAll('*'))) if (el.shadowRoot) walk(el.shadowRoot);
    };
    walk(document);
    return out;
  });
}

// --------------------------------------------------------------------------------------------------------------------
// (vi) Copy by viewport
// --------------------------------------------------------------------------------------------------------------------

/** Visible text lines of the page (body text plus the shadow roots of the nav), plus the visible placeholders and aria-labels. */
export async function visibleLines(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const lines: string[] = [];
    const push = (s: string): void => { for (const l of s.split('\n')) if (l.trim()) lines.push(l.trim()); };
    push(document.body.innerText);
    // innerText does not enter shadow roots: read the visible text nodes of the nav and the search field (never <style> text).
    document.querySelectorAll('travel-nav, search-bar').forEach((h) => {
      if (!h.shadowRoot) return;
      const walker = document.createTreeWalker(h.shadowRoot, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const host = n.parentElement;
        if (!host || ['STYLE', 'SCRIPT'].includes(host.tagName)) continue;
        const b = host.getBoundingClientRect();
        if (b.width > 2 && b.height > 2) push(n.textContent ?? '');
      }
    });
    document.querySelectorAll('[placeholder], [aria-label], [title]').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      for (const a of ['placeholder', 'aria-label', 'title']) { const v = el.getAttribute(a); if (v) lines.push(v); }
    });
    return lines;
  });
}

export interface AllowEntry { match: RegExp; reason: string }

/** Lines that carry a device word and are not on the allow-list. Only meaningful at >= 1024 px. */
export async function checkDeviceWords(page: Page, allow: AllowEntry[]): Promise<string[]> {
  const width = page.viewportSize()?.width ?? 0;
  if (width < 1024) return [];
  const bad = (await visibleLines(page)).filter((l) => DEVICE_WORDS.test(l) && !allow.some((a) => a.match.test(l)));
  return [...new Set(bad)].map((l) => `COPY: "${l.slice(0, 120)}" names a device at ${width}px. Say "device" (es: "dispositivo"), or add the line to fixtures/deviceWordAllowlist.ts with the reason it is truly phone-only.`);
}
