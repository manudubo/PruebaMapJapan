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
// (viii) MULTILINE, DIALOG, ROWRHYTHM
// --------------------------------------------------------------------------------------------------------------------

/** Widths a dialog or sheet panel may have (docs/practices/dialogs.md): the whole window (phone bottom sheet) or a capped card. */
export const DIALOG_CARD_WIDTHS = [520] as const;

/**
 * MULTILINE: in any button, link or summary that shows more than one line of text (a title above a help line, a label that wraps),
 * every line starts on the same edge: the left edge, or the right edge when the element is right-to-left, within `tol` px.
 * Why: `.btn` centres its content; a block of start-aligned lines inside it shifted with the width of the longest line, so three
 * stacked buttons had three different left edges (the "Manage trip" sheet). Icon + label on one row is one line and is ignored;
 * a single wrapped text node that is deliberately centred (`text-align: center`) is allowed.
 */
export async function checkMultilineEdges(page: Page, tol = 1): Promise<string[]> {
  await install(page);
  return page.evaluate((limit) => {
    const P = (window as unknown as { __jpLayout: Probe }).__jpLayout;
    const out: string[] = [];
    const sel = 'button, [role="button"], a, summary, .btn, label.share-option, [class*="btn-"]';
    const check = (el: Element): void => {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || el.closest('.sr-only, [hidden]')) return;
      const lines: { left: number; right: number; top: number; bottom: number }[] = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const hosts = new Set<Element>();
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const host = n.parentElement;
        if (!host || !(n.textContent ?? '').trim() || host.closest('.sr-only, [hidden], [aria-hidden="true"], style, script')) continue;
        const hb = host.getBoundingClientRect();
        if (hb.width <= 2 || hb.height <= 2) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        for (const b of Array.from(range.getClientRects())) {
          if (b.width < 1 || b.height < 1) continue;
          lines.push({ left: b.left, right: b.right, top: b.top, bottom: b.bottom });
          hosts.add(host);
        }
      }
      if (lines.length < 2) return;
      // Group the rectangles into visual rows (an icon + label, or text split across inline children, is one row).
      const rows: { top: number; bottom: number; left: number; right: number }[] = [];
      for (const l of lines.sort((a, b) => a.top - b.top || a.left - b.left)) {
        const mid = (l.top + l.bottom) / 2;
        const row = rows.find((x) => mid >= x.top && mid <= x.bottom);
        if (row) { row.left = Math.min(row.left, l.left); row.right = Math.max(row.right, l.right); row.top = Math.min(row.top, l.top); row.bottom = Math.max(row.bottom, l.bottom); }
        else rows.push({ ...l });
      }
      if (rows.length < 2) return;
      const rtl = getComputedStyle(el).direction === 'rtl';
      // One wrapped, deliberately centred text node is a centred paragraph, not a ragged block.
      if (hosts.size === 1 && getComputedStyle(Array.from(hosts)[0]!).textAlign === 'center') return;
      const edges = rows.map((x) => (rtl ? x.right : x.left));
      const spread = Math.max(...edges) - Math.min(...edges);
      // (2) The content starts where the button's own start padding says it does. A block centred by `.btn` (justify-content:
      // center) starts further in from the edge the shorter its longest line is, so each stacked button gets its own edge. The
      // content is every visible descendant box and text line, so a badge or icon before the lines is the start, not a defect.
      if (el.matches('button, .btn, [role="button"], summary')) {
        const cs = getComputedStyle(el);
        const boxes = Array.from(el.querySelectorAll('*')).filter((d) => !d.closest('.sr-only, [hidden]')).map((d) => d.getBoundingClientRect()).filter((b) => b.width > 1 && b.height > 1);
        const start = rtl ? Math.max(...edges, ...boxes.map((b) => b.right)) : Math.min(...edges, ...boxes.map((b) => b.left));
        const inset = rtl ? r.right - start : start - r.left;
        const expected = parseFloat(rtl ? cs.paddingRight : cs.paddingLeft) + parseFloat(rtl ? cs.borderRightWidth : cs.borderLeftWidth);
        if (Math.abs(inset - expected) > limit) {
          out.push(`MULTILINE: ${P.describe(el)} ("${(el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 30)}") starts its ${rows.length}-line content ${inset.toFixed(1)}px from its ${rtl ? 'right' : 'left'} edge but its padding says ${expected.toFixed(1)}px: the block is centred, not at the start. Stacked buttons then start their text at different x. Make the button a stretched column (grid-template-columns: minmax(0,1fr); justify-items: start).`);
        }
        const parent = el.parentElement;
        if (parent) groups.set(parent, [...(groups.get(parent) ?? []), { el, box: rtl ? r.right : r.left, start }]);
      }
      if (spread > limit) {
        out.push(`MULTILINE: ${P.describe(el)} ("${(el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 30)}") has ${rows.length} text lines whose ${rtl ? 'right' : 'left'} edges differ by ${spread.toFixed(1)}px (${edges.map((e) => e.toFixed(0)).join(', ')}): the lines of one button or link start on one edge. Make the content a stretched column with items at the start (grid-template-columns: minmax(0,1fr); justify-items: start), not a block centred by .btn.`);
      }
    };
    const groups = new Map<Element, { el: Element; box: number; start: number }[]>();
    const walk = (root: ParentNode): void => {
      for (const el of Array.from(root.querySelectorAll(sel))) check(el);
      for (const el of Array.from(root.querySelectorAll('*'))) if (el.shadowRoot) walk(el.shadowRoot);
    };
    walk(document);
    // (3) Multi-line buttons stacked in one parent (same start edge of the box) start their text on one edge too.
    for (const [parent, items] of groups) {
      for (const a of items) {
        const same = items.filter((b) => Math.abs(b.box - a.box) <= limit);
        const starts = same.map((b) => b.start);
        if (same.length > 1 && Math.max(...starts) - Math.min(...starts) > limit) {
          out.push(`MULTILINE: the stacked buttons of ${P.describe(parent)} (${same.map((b) => P.describe(b.el)).join(', ')}) start their text at different x (${starts.map((s) => s.toFixed(0)).join(', ')}): one start edge for all of them.`);
          break;
        }
      }
    }
    return [...new Set(out)];
  }, tol);
}

/**
 * DIALOG: for every open dialog or sheet panel (`.jp-sheet__panel`):
 *  - the close button sits on the centre line of the first line of the title (within 1 px);
 *  - the panel is the window wide (phone bottom sheet) or one of DIALOG_CARD_WIDTHS (capped card, never wider than the window);
 *  - padding is equal on both sides in the header, the body and the footer, and the three share one start inset (so the title,
 *    the fields and the footer buttons line up).
 */
export async function checkDialogs(page: Page, tol = 1): Promise<string[]> {
  await install(page);
  const widths = [...DIALOG_CARD_WIDTHS] as number[];
  return page.evaluate(({ limit, cards }) => {
    const P = (window as unknown as { __jpLayout: Probe }).__jpLayout;
    const out: string[] = [];
    const vw = document.documentElement.clientWidth;
    const panels = Array.from(document.querySelectorAll('.jp-sheet__panel')).filter((p) => { const r = p.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
    for (const panel of panels) {
      const name = P.describe(panel);
      const pr = panel.getBoundingClientRect();
      const allowed = [vw, ...cards.map((w) => Math.min(w, vw - 32))];
      if (!allowed.some((w) => Math.abs(pr.width - w) <= limit)) out.push(`DIALOG: ${name} is ${pr.width.toFixed(0)}px wide; allowed ${[...new Set(allowed.map((w) => Math.round(w)))].join(' or ')}px at a ${vw}px window (dialogs.md)`);
      const header = panel.querySelector('.jp-sheet__header');
      const title = header?.querySelector('.jp-sheet__title');
      const close = header?.querySelector('.jp-sheet__close');
      if (title && close) {
        const range = document.createRange();
        range.selectNodeContents(title);
        const first = Array.from(range.getClientRects()).sort((a, b) => a.top - b.top)[0];
        const cb = close.getBoundingClientRect();
        if (first) {
          const dy = (cb.top + cb.height / 2) - (first.top + first.height / 2);
          if (Math.abs(dy) > limit) out.push(`DIALOG: in ${name} the close button's centre is ${dy.toFixed(1)}px off the first line of the title (close ${(cb.top + cb.height / 2).toFixed(1)}, title ${(first.top + first.height / 2).toFixed(1)}); align them (dialogs.md)`);
        }
      }
      const parts = (['.jp-sheet__header', '.jp-sheet__body', '.jp-sheet__footer'] as const)
        .map((s) => panel.querySelector(s)).filter((e): e is Element => !!e);
      const insets = parts.map((e) => { const cs = getComputedStyle(e); return { e, l: parseFloat(cs.paddingLeft), r: parseFloat(cs.paddingRight) }; });
      for (const i of insets) if (Math.abs(i.l - i.r) > limit) out.push(`DIALOG: ${P.describe(i.e)} in ${name} has padding ${i.l}px left and ${i.r}px right; both sides are equal (dialogs.md)`);
      if (insets.length > 1 && Math.max(...insets.map((i) => i.l)) - Math.min(...insets.map((i) => i.l)) > limit) out.push(`DIALOG: header, body and footer of ${name} do not share one inset (${insets.map((i) => `${P.describe(i.e)} ${i.l}px`).join(', ')})`);
    }
    return [...new Set(out)];
  }, { limit: tol, cards: widths });
}

/**
 * ROWRHYTHM: sibling controls that sit on one row (buttons, button-links, inputs, selects that share a parent) have one height
 * and, from three controls up, one gap between neighbours, within `tol` px. Controls the author sized on purpose (`.btn-small`,
 * `[data-row-free]`) are skipped.
 */
export async function checkRowRhythm(page: Page, tol = 1): Promise<string[]> {
  await install(page);
  return page.evaluate((limit) => {
    const P = (window as unknown as { __jpLayout: Probe }).__jpLayout;
    const out: string[] = [];
    const CONTROL = 'button, a.btn, [role="button"], input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]), select';
    const visible = (e: Element): boolean => {
      const r = e.getBoundingClientRect();
      const cs = getComputedStyle(e);
      return r.width > 1 && r.height > 1 && cs.visibility !== 'hidden' && cs.display !== 'none' && !e.closest('.sr-only, [hidden], [inert]') && cs.position !== 'absolute' && cs.position !== 'fixed';
    };
    const checkParent = (parent: Element): void => {
      const kids = Array.from(parent.children).filter((c) => c.matches(CONTROL) && visible(c) && !c.matches('.btn-small, [data-row-free]'));
      if (kids.length < 2) return;
      const rows: { items: Element[]; top: number; bottom: number }[] = [];
      for (const k of kids) {
        const r = k.getBoundingClientRect();
        const mid = r.top + r.height / 2;
        const row = rows.find((x) => mid >= x.top && mid <= x.bottom);
        if (row) { row.items.push(k); row.top = Math.min(row.top, r.top); row.bottom = Math.max(row.bottom, r.bottom); } else rows.push({ items: [k], top: r.top, bottom: r.bottom });
      }
      for (const row of rows) {
        if (row.items.length < 2) continue;
        const rects = row.items.map((e) => e.getBoundingClientRect());
        const hs = rects.map((r) => r.height);
        if (Math.max(...hs) - Math.min(...hs) > limit) out.push(`ROWRHYTHM: in ${P.describe(parent)} controls of one row have different heights: ${row.items.map((e, i) => `${P.describe(e)} ${hs[i]!.toFixed(1)}px`).join(' | ')}`);
        if (row.items.length >= 3) {
          const sorted = rects.map((r) => r).sort((a, b) => a.left - b.left);
          const gaps = sorted.slice(1).map((s, i) => s.left - sorted[i]!.right);
          if (Math.max(...gaps) - Math.min(...gaps) > limit) out.push(`ROWRHYTHM: in ${P.describe(parent)} the gaps between neighbouring controls differ: ${gaps.map((g) => g.toFixed(1)).join(', ')}px`);
        }
      }
    };
    const walk = (root: ParentNode): void => {
      const seen = new Set<Element>();
      for (const c of Array.from(root.querySelectorAll(CONTROL))) { const p = c.parentElement; if (p && !seen.has(p)) { seen.add(p); checkParent(p); } }
      for (const el of Array.from(root.querySelectorAll('*'))) if (el.shadowRoot) walk(el.shadowRoot);
    };
    walk(document);
    return [...new Set(out)];
  }, tol);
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
