import { expect, type Page, type TestInfo } from '@playwright/test';

/**
 * Shared pieces of the mobile specs (mobile-*.spec.ts): the viewport matrix and an in-page audit
 * of the things that routinely break on phones. The audit runs inside the page so it sees the
 * layout the browser really computed (no guessing from CSS).
 */

/** Phone widths in CSS px: iPhone SE 1st gen / small Android, Galaxy S, iPhone mini, 13/14, Plus, Pro Max. */
export const PHONE_WIDTHS = [320, 360, 375, 390, 414, 430] as const;
/** Landscape phone (iPhone SE/8-class) and the two common tablet widths. */
export const LANDSCAPE = { width: 667, height: 375 } as const;
export const TABLETS = [768, 1024] as const;

/** A phone is tall: 2.1:1 is typical for current devices, so heights follow the width. */
export const phoneViewport = (width: number) => ({ width, height: Math.round(width * 2.05) });

/**
 * Strict thresholds (computed text contrast, CLS, per-element overflow, the color-scheme declaration, the
 * --jp-kb keyboard contract, uncaught errors with storage blocked) gate by default. `MOBILE_STRICT=0` turns
 * them back into annotations (`strict:<name>` in the report) only, to read the numbers on a machine or a
 * branch that is known to be behind.
 */
export const STRICT = process.env.MOBILE_STRICT !== '0';
/**
 * Numbered markers, legend chips, the hotel button and the directions action reach 4.5:1 since their
 * foreground tokens (`--jp-marker-N-fg`, core.css) landed; gated by default. `MOBILE_STRICT_MARKERS=0`
 * switches only this group back to an annotation.
 */
export const STRICT_MARKERS = STRICT && process.env.MOBILE_STRICT_MARKERS !== '0';

/** WCAG 2.5.5 (AAA) and the iOS HIG / Material guidance: a finger needs 44x44 CSS px. */
export const MIN_TARGET = 44;
/** WCAG 2.5.8 (AA) hard floor: nothing interactive below 24x24 CSS px, whatever the 44px design target says. */
export const HARD_MIN_TARGET = 24;
/** WCAG 1.4.3: 4.5:1 for body text, 3:1 for large text (>= 24px, or >= 18.66px bold). */
export const MIN_CONTRAST = 4.5;
export const MIN_CONTRAST_LARGE = 3;
/** Cumulative Layout Shift budget per screen (research/05 section 5; the official threshold is 0.1). */
export const CLS_BUDGET = 0.05;
/** Safari zooms the page into any focused field whose font-size is below 16px. */
export const MIN_INPUT_FONT = 16;

export interface Offender {
  /** CSS-ish path to find the element (tag#id.class), plus its text for readability. */
  el: string;
  detail: string;
}

export interface AuditOptions {
  /** Extra selectors to ignore (e.g. an element the spec has proven is intentionally small). */
  ignore?: string[];
  /** Skip the target-size rule (e.g. a map, whose tiles/markers are not tap targets). */
  targets?: boolean;
  /** Also compute text contrast and per-element overflow (slower). Default: only under MOBILE_STRICT. */
  deep?: boolean;
}

export interface AuditResult {
  hscroll: { scrollWidth: number; clientWidth: number } | null;
  smallTargets: Offender[];
  smallInputs: Offender[];
  clipped: Offender[];
  /** Interactive elements under the hard 24x24 floor (WCAG 2.5.8). Always computed. */
  belowFloor: Offender[];
  /** Deep (only filled when `deep` is on): visible text under its WCAG 1.4.3 ratio; map markers apart. */
  lowContrast: Offender[];
  lowContrastMarkers: Offender[];
  /** Deep: visible, non-scrolling elements whose box ends past the viewport (what a scrollWidth check can miss). */
  wide: Offender[];
  /** Deep: body.scrollWidth beyond the viewport (html may clip it with overflow-x). */
  bodyScroll: { scrollWidth: number; clientWidth: number } | null;
}

/**
 * Walk the DOM and report: horizontal page scroll, interactive elements under 44x44, text inputs
 * under 16px (iOS focus-zoom) and interactive elements pushed outside the viewport.
 *
 * Deliberate exemptions (kept here, in one place, so they are reviewable):
 *  - links that sit inside running text (WCAG 2.5.8 "inline" exception),
 *  - the skip link while it is off-screen,
 *  - elements inside a scroll container are only checked against that container's own bounds,
 *  - the Leaflet attribution links (legal text, inline with the attribution sentence),
 *  - visually hidden native inputs whose styled label is the target (the label is measured).
 */
export async function audit(page: Page, options: AuditOptions = {}): Promise<AuditResult> {
  // Entrance fades (landing hero, weather/news widgets) are still running right after load: computed
  // colour is then mid-transition (the same text read 1.2:1 to 3.1:1 between runs). Measure the settled
  // state: wait for every finite animation, infinite ones (spinners, skeletons) are left alone.
  await page.evaluate(async () => {
    const finite = () => document.getAnimations()
      .filter((a) => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity));
    // A fade can start while the previous one ends (a widget inserted meanwhile): repeat until none is left.
    for (let i = 0; i < 8 && finite().length; i++) await Promise.all(finite().map((a) => a.finished.catch(() => undefined)));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  return page.evaluate(
    ({ ignore, targets, min, minFont, floor, deep, minContrast, minContrastLarge }) => {
      const describe = (e: Element): string => {
        const h = e as HTMLElement;
        const id = h.id ? `#${h.id}` : '';
        const cls = typeof h.className === 'string' && h.className.trim() ? `.${h.className.trim().split(/\s+/).slice(0, 2).join('.')}` : '';
        const txt = (h.innerText || h.getAttribute('aria-label') || h.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 30);
        return `${e.tagName.toLowerCase()}${id}${cls}${txt ? ` "${txt}"` : ''}`;
      };
      const ignored = (e: Element) => ignore.some((s) => e.closest(s));
      const visible = (e: Element): boolean => {
        const r = e.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return false;
        for (let n: Element | null = e; n; n = n.parentElement) {
          const cs = getComputedStyle(n);
          if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
          if (n.hasAttribute('hidden') || n.getAttribute('aria-hidden') === 'true') return false;
          if (cs.clip !== 'auto' && /rect\(0(px)?,? 0(px)?,? 0(px)?,? 0(px)?\)/.test(cs.clip)) return false;
        }
        return true;
      };
      const scrollParent = (e: Element): Element | null => {
        for (let n = e.parentElement; n && n !== document.body; n = n.parentElement) {
          const o = getComputedStyle(n).overflowX;
          if (o === 'auto' || o === 'scroll') return n;
        }
        return null;
      };
      const isInlineText = (e: Element): boolean => {
        if (e.tagName !== 'A') return false;
        if (getComputedStyle(e).display !== 'inline') return false;
        const parent = e.parentElement;
        if (!parent) return false;
        const own = Array.from(parent.childNodes).some((c) => c.nodeType === 3 && (c.textContent ?? '').trim().length > 2);
        return own;
      };

      const root = document.scrollingElement!;
      const hscroll = root.scrollWidth > root.clientWidth + 1 ? { scrollWidth: root.scrollWidth, clientWidth: root.clientWidth } : null;

      const sel = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab], [role=option], [role=menuitem], [role=link], [tabindex="0"]';
      const smallTargets: { el: string; detail: string }[] = [];
      const belowFloor: { el: string; detail: string }[] = [];
      const lowContrast: { el: string; detail: string }[] = [];
      const lowContrastMarkers: { el: string; detail: string }[] = [];
      const wide: { el: string; detail: string }[] = [];
      const smallInputs: { el: string; detail: string }[] = [];
      const clipped: { el: string; detail: string }[] = [];
      const vw = document.documentElement.clientWidth;

      // <travel-nav> and <search-bar> keep their controls in open shadow roots: walk into them.
      const collect = (root: ParentNode): Element[] => {
        const out = Array.from(root.querySelectorAll(sel));
        for (const host of Array.from(root.querySelectorAll('*'))) {
          if (host.shadowRoot) out.push(...collect(host.shadowRoot));
        }
        return out;
      };
      for (const e of collect(document)) {
        if (ignored(e) || e.closest('.leaflet-control-attribution')) continue;
        if (e.classList.contains('skip-link')) continue;
        // A "stretched link": its ::after covers the whole card, so the card is the target.
        if (e.tagName === 'A' && getComputedStyle(e, '::after').position === 'absolute') continue;
        const isNativeCheck = e instanceof HTMLInputElement && (e.type === 'checkbox' || e.type === 'radio');
        // A native check/radio is measured through its label (the bigger, tappable thing).
        const target: Element = isNativeCheck ? e.closest('label') ?? e : e;
        if (!visible(target)) continue;
        const r = target.getBoundingClientRect();

        // Leaflet markers: the map is pannable, so a marker outside the viewport is not clipped,
        // and the glyph (28px) is smaller than the finger target the CSS gives it as a hit area.
        const marker = e.classList.contains('leaflet-marker-icon');
        if (marker) {
          const cx = r.left + r.width / 2;
          const cy = r.top + r.height / 2;
          const mapBox = e.closest('.leaflet-container')!.getBoundingClientRect();
          const vh = window.innerHeight;
          const inView = (x: number, y: number) => x >= 0 && x < vw - 1 && y >= 0 && y < vh - 1
            && x >= mapBox.left && x <= mapBox.right && y >= mapBox.top && y <= mapBox.bottom;
          // Probe the four edges of a 44x44 box centred on the marker; each probe must land on
          // a marker (this one or a neighbour that legitimately overlaps), not on the bare map.
          // Probes that fall off-screen, outside the map, onto a map control, or under other page chrome
          // (the fixed bottom bar, a toast) are not testable: only bare map counts as a miss.
          const half = min / 2 - 2;
          const probes: Array<[number, number]> = [[cx - half, cy], [cx + half, cy], [cx, cy - half], [cx, cy + half]];
          const miss = probes.filter(([x, y]) => {
            if (!inView(x, y)) return false;
            const hit = document.elementFromPoint(x, y);
            if (!hit?.closest('.leaflet-container')) return false;
            return !hit.closest('.leaflet-marker-icon, .leaflet-control, .leaflet-popup, .leaflet-interactive');
          });
          if (targets && miss.length) smallTargets.push({ el: describe(e), detail: `hit area ${Math.round(r.width)}px, ${miss.length}/4 edge probes land on the map` });
          continue;
        }

        const sp = scrollParent(target);
        const box = sp ? sp.getBoundingClientRect() : { left: 0, right: vw };
        if (r.left < box.left - 1 || r.right > box.right + 1) {
          if (!sp) clipped.push({ el: describe(e), detail: `x ${Math.round(r.left)}..${Math.round(r.right)} of ${vw}` });
        }
        if (sp) {
          const spr = sp.getBoundingClientRect();
          if (spr.left < -1 || spr.right > vw + 1) clipped.push({ el: describe(sp), detail: `scroller x ${Math.round(spr.left)}..${Math.round(spr.right)} of ${vw}` });
        }

        if (targets && !isInlineText(e) && (r.width < min - 0.5 || r.height < min - 0.5)) {
          smallTargets.push({ el: describe(e), detail: `${Math.round(r.width)}x${Math.round(r.height)}` });
        }
        // Hard floor: same elements and exemptions, but no design-target slack.
        if (targets && !isInlineText(e) && (r.width < floor - 0.5 || r.height < floor - 0.5)) {
          belowFloor.push({ el: describe(e), detail: `${Math.round(r.width)}x${Math.round(r.height)}` });
        }
        if (e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement || e instanceof HTMLSelectElement) {
          const t = e instanceof HTMLInputElement ? e.type : '';
          if (!['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'file', 'color', 'image'].includes(t)) {
            const fs = parseFloat(getComputedStyle(e).fontSize);
            if (fs < minFont) smallInputs.push({ el: describe(e), detail: `${fs}px` });
          }
        }
      }
      let bodyScroll: { scrollWidth: number; clientWidth: number } | null = null;
      if (deep) {
        bodyScroll = document.body.scrollWidth > vw + 1 ? { scrollWidth: document.body.scrollWidth, clientWidth: vw } : null;

        // --- computed contrast: colours are normalised through a 1x1 canvas so any CSS syntax works ---
        const cv = document.createElement('canvas');
        cv.width = cv.height = 1;
        const c2 = cv.getContext('2d', { willReadFrequently: true })!;
        const cache = new Map<string, [number, number, number, number]>();
        const rgba = (c: string): [number, number, number, number] => {
          let v = cache.get(c);
          if (!v) {
            c2.clearRect(0, 0, 1, 1);
            c2.fillStyle = '#000';
            c2.fillStyle = c;
            c2.fillRect(0, 0, 1, 1);
            const d = c2.getImageData(0, 0, 1, 1).data;
            v = [d[0]!, d[1]!, d[2]!, d[3]! / 255];
            cache.set(c, v);
          }
          return v;
        };
        const lum = (r: number, g: number, b: number): number => {
          const f = (x: number) => { const s = x / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
          return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
        };
        const over = (top: [number, number, number, number], bot: [number, number, number]): [number, number, number] => [
          top[0] * top[3] + bot[0] * (1 - top[3]),
          top[1] * top[3] + bot[1] * (1 - top[3]),
          top[2] * top[3] + bot[2] * (1 - top[3]),
        ];
        const parentOf = (n: Node): Element | null => {
          const p = (n as Element).parentElement;
          if (p) return p;
          const rn = n.getRootNode();
          return rn instanceof ShadowRoot ? rn.host : null;
        };
        // Background behind an element: stack translucent layers down to the first opaque one.
        // null when styles alone cannot tell (gradient, image, canvas or video behind it).
        const backdrop = (el: Element): [number, number, number] | null => {
          const layers: Array<[number, number, number, number]> = [];
          let opaque: [number, number, number] | null = null;
          for (let n: Element | null = el; n; n = parentOf(n)) {
            const cs = getComputedStyle(n);
            if (cs.backgroundImage !== 'none') return null;
            const c = rgba(cs.backgroundColor);
            if (c[3] > 0) layers.push(c);
            if (c[3] >= 1) { opaque = [c[0], c[1], c[2]]; break; }
          }
          if (!opaque) {
            // Nothing opaque in the ancestry: the page canvas, whose colour follows the used color-scheme.
            const declared = getComputedStyle(document.documentElement).colorScheme;
            const dark = matchMedia('(prefers-color-scheme: dark)').matches && /dark/.test(declared);
            opaque = dark ? [18, 18, 18] : [255, 255, 255];
            const r0 = el.getBoundingClientRect();
            const hits = document.elementsFromPoint(r0.left + r0.width / 2, r0.top + r0.height / 2);
            if (hits.some((h) => /^(IMG|VIDEO|CANVAS|PICTURE)$/.test(h.tagName) && !el.contains(h))) return null;
          }
          let acc: [number, number, number] = opaque;
          for (let i = layers.length - 1; i >= 0; i--) {
            const l = layers[i]!;
            if (l[3] < 1) acc = over(l, acc);
          }
          return acc;
        };
        const opacityOf = (el: Element): number => {
          let o = 1;
          for (let n: Element | null = el; n; n = parentOf(n)) o *= parseFloat(getComputedStyle(n).opacity);
          return o;
        };

        const texts: Element[] = [];
        const gather = (root: ParentNode) => {
          const w = document.createTreeWalker(root as Node, NodeFilter.SHOW_ELEMENT);
          for (let n = w.nextNode() as Element | null; n; n = w.nextNode() as Element | null) {
            if (n.shadowRoot) gather(n.shadowRoot);
            if (/^(SCRIPT|STYLE|NOSCRIPT|OPTION)$/i.test(n.tagName)) continue;
            if (Array.from(n.childNodes).some((c) => c.nodeType === 3 && (c.textContent ?? '').trim().length > 0)) texts.push(n);
          }
        };
        gather(document);
        const seenKeys = new Set<string>();
        for (const el of texts) {
          if (ignored(el) || el.closest('.leaflet-tile-pane') || !visible(el)) continue;
          if (el.closest('[disabled], [aria-disabled="true"]')) continue; // 1.4.3 exempts inactive controls
          const cs = getComputedStyle(el);
          const bg = backdrop(el);
          if (!bg) continue;
          const fg = rgba(cs.color);
          const alpha = fg[3] * opacityOf(el);
          if (alpha === 0) continue;
          const f = over([fg[0], fg[1], fg[2], alpha], bg);
          const l1 = lum(f[0], f[1], f[2]);
          const l2 = lum(bg[0], bg[1], bg[2]);
          const cr = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
          const px = parseFloat(cs.fontSize);
          const need = px >= 24 || (parseInt(cs.fontWeight, 10) >= 700 && px >= 18.66) ? minContrastLarge : minContrast;
          if (cr + 0.005 < need) {
            // One finding per element class and ratio ("1", "2", "3" legend markers are the same defect).
            const key = `${el.tagName}.${typeof (el as HTMLElement).className === 'string' ? (el as HTMLElement).className : ''}|${cr.toFixed(2)}`;
            if (seenKeys.has(key)) continue;
            seenKeys.add(key);
            const o = { el: describe(el), detail: `${cr.toFixed(2)}:1 < ${need}:1 (${cs.color} on rgb(${bg.map(Math.round).join(',')}), ${px}px)` };
            // Coloured marker chips (map markers, legend chips, hotel button): owner's colour decision.
            (el.closest('.leaflet-marker-icon, .legend-marker, .marker, .hotel-btn') ? lowContrastMarkers : lowContrast).push(o);
          }
        }

        // --- per-element overflow: skips anything inside a scroller or a horizontally clipping box ---
        for (const el of Array.from(document.body.querySelectorAll('*'))) {
          if (el.closest('.leaflet-container, .sr-only, .skip-link') || ignored(el) || scrollParent(el)) continue;
          if (getComputedStyle(el).position === 'fixed') continue;
          let clips = false;
          for (let n = parentOf(el); n && n !== document.documentElement; n = parentOf(n)) {
            const o = getComputedStyle(n).overflowX;
            if (o === 'hidden' || o === 'clip' || o === 'auto' || o === 'scroll') { clips = true; break; }
          }
          if (clips || !visible(el)) continue;
          const r = el.getBoundingClientRect();
          if (r.right > vw + 1 || r.left < -1) wide.push({ el: describe(el), detail: `x ${Math.round(r.left)}..${Math.round(r.right)} of ${vw}` });
        }
      }
      return { hscroll, smallTargets, smallInputs, clipped, belowFloor, lowContrast, lowContrastMarkers, wide, bodyScroll };
    },
    {
      ignore: options.ignore ?? [], targets: options.targets ?? true, min: MIN_TARGET, minFont: MIN_INPUT_FONT, floor: HARD_MIN_TARGET,
      deep: options.deep ?? STRICT, minContrast: MIN_CONTRAST, minContrastLarge: MIN_CONTRAST_LARGE,
    },
  );
}

/** Human-readable failure message for expect(...).toEqual([]) on an offender list. */
export const lines = (o: Offender[]): string[] => o.map((x) => `${x.el} (${x.detail})`);

/** Wait until the page has painted its main content and Leaflet (if any) has laid out. */
export async function settle(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** Resolve after `n` animation frames: style/layout work queued by a handler has been applied (no fixed sleep). */
export async function frames(page: Page, n = 2): Promise<void> {
  await page.evaluate((count) => new Promise<void>((resolve) => {
    const step = (left: number) => (left <= 0 ? resolve() : requestAnimationFrame(() => step(left - 1)));
    step(count);
  }), n);
}

/**
 * Wait until the page has gone quiet: fonts loaded, `load` fired and no layout shift for `quietMs`
 * (capped at `maxMs`). The signal is a PerformanceObserver inside the page, not a sleep in the test:
 * late fonts, widgets and tiles each produce an entry that restarts the quiet window.
 */
export async function layoutQuiet(page: Page, quietMs = 1000, maxMs = 15000): Promise<void> {
  await page.evaluate(({ quiet, max }) => new Promise<void>((resolve) => {
    const start = performance.now();
    let timer = 0;
    const done = () => { po?.disconnect(); resolve(); };
    const arm = () => {
      window.clearTimeout(timer);
      const left = Math.min(quiet, Math.max(0, max - (performance.now() - start)));
      timer = window.setTimeout(done, left);
    };
    let po: PerformanceObserver | undefined;
    try {
      po = new PerformanceObserver(() => arm());
      po.observe({ type: 'layout-shift', buffered: false });
    } catch { /* engine without layout-shift: the quiet window alone applies */ }
    const go = () => document.fonts.ready.then(arm);
    if (document.readyState === 'complete') void go(); else window.addEventListener('load', () => void go(), { once: true });
  }), { quiet: quietMs, max: maxMs });
}

/**
 * Report a measurement that only gates under MOBILE_STRICT. Always attaches the finding to the test
 * report (annotation), so a non-strict run still shows the numbers; asserts only when `strict` is on.
 */
export function gate(info: TestInfo, type: string, found: string[], strict: boolean = STRICT): void {
  if (found.length) info.annotations.push({ type: `strict:${type}`, description: found.slice(0, 20).join(' | ') });
  if (strict) expect.soft(found, type).toEqual([]);
}

/**
 * Layout-shift observer. Install with `await page.addInitScript(CLS_INIT)` BEFORE navigation (the
 * buffered observer then also sees the earliest shifts), read with `readCls(page)`. The value is the
 * largest session window (gap < 1s, window <= 5s), which is how CLS is defined for Core Web Vitals.
 */
export const CLS_INIT = `(() => {
  const w = window;
  w.__cls = { shifts: [] };
  try {
    new PerformanceObserver((l) => l.getEntries().forEach((e) => {
      if (e.hadRecentInput) return;
      w.__cls.shifts.push({ t: e.startTime, v: e.value, n: (e.sources || []).map((s) => s.node && (s.node.nodeName + '.' + String(s.node.className || '').slice(0, 30))).filter(Boolean) });
    })).observe({ type: 'layout-shift', buffered: true });
  } catch (e) { /* no layout-shift entries in this engine */ }
})();`;

export interface ClsResult { cls: number; shifts: Array<{ t: number; v: number; n: string[] }>; supported: boolean }

export async function readCls(page: Page): Promise<ClsResult> {
  const data = await page.evaluate(() => {
    const m = (window as unknown as { __cls?: { shifts: Array<{ t: number; v: number; n: string[] }> } }).__cls;
    return { shifts: m?.shifts ?? [], supported: typeof PerformanceObserver !== 'undefined' && (PerformanceObserver.supportedEntryTypes ?? []).includes('layout-shift') };
  });
  let cls = 0;
  let cur = 0;
  let first = 0;
  let last = 0;
  for (const s of data.shifts) {
    if (cur && (s.t - last > 1000 || s.t - first > 5000)) cur = 0;
    if (!cur) first = s.t;
    cur += s.v;
    last = s.t;
    cls = Math.max(cls, cur);
  }
  return { cls: +cls.toFixed(4), shifts: data.shifts, supported: data.supported };
}

/**
 * Simulated on-screen keyboard: Chromium emulation never shrinks `visualViewport`, so this replaces it
 * with a controllable stand-in (init script, before navigation). `window.__setKeyboard(px)` then
 * shrinks it and fires `resize` / `scroll`, the same signals iOS Safari and Android Chrome send.
 * Layout viewport (innerHeight) stays put, as with `interactive-widget=resizes-visual`.
 */
export const KEYBOARD_INIT = `(() => {
  const real = window.visualViewport;
  const et = new EventTarget();
  const vv = Object.assign(et, {
    width: window.innerWidth, height: window.innerHeight, offsetTop: 0, offsetLeft: 0, pageTop: 0, pageLeft: 0, scale: 1,
  });
  Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => vv });
  window.__setKeyboard = (px) => {
    vv.width = window.innerWidth;
    vv.height = window.innerHeight - px;
    et.dispatchEvent(new Event('resize'));
    et.dispatchEvent(new Event('scroll'));
  };
  window.__realVisualViewport = real;
})();`;

export async function setKeyboard(page: Page, px: number): Promise<void> {
  await page.evaluate((h) => (window as unknown as { __setKeyboard: (n: number) => void }).__setKeyboard(h), px);
}

export interface SchemeReport {
  /** Computed `color-scheme` of <html>. */
  computed: string;
  /** <meta name="color-scheme"> content, if any. */
  meta: string | null;
  /** Every <meta name="theme-color"> as `media=content`. */
  themeColors: string[];
  /** Colour the root actually paints (canvas follows color-scheme when the page sets no background). */
  rootBackground: string;
  bodyBackground: string;
}

/** What the page declares about colour scheme: the root property, the meta and the theme-color metas. */
export async function colorSchemeReport(page: Page): Promise<SchemeReport> {
  return page.evaluate(() => ({
    computed: getComputedStyle(document.documentElement).colorScheme,
    meta: document.querySelector('meta[name="color-scheme"]')?.getAttribute('content') ?? null,
    themeColors: Array.from(document.querySelectorAll('meta[name="theme-color"]')).map((m) => `${m.getAttribute('media') ?? ''}=${m.getAttribute('content')}`),
    rootBackground: getComputedStyle(document.documentElement).backgroundColor,
    bodyBackground: getComputedStyle(document.body).backgroundColor,
  }));
}
