/**
 * The anchored day list over the map (WP-15, docs/design/mobile-ux-v2/WP-15-anchored-sheet.md). A lazy chunk: the editor
 * loads it only when the build switch is on AND the address asked for it (`?layout=sheet`, modules/mapSheetFlag.ts), on a
 * portrait phone, in a city view. Anywhere else nothing of this file is fetched.
 *
 * What it does: the map pane becomes the area under the pinned title and steps and above the bottom bar, and the day's list
 * (the editor's own `#te-view`, moved, not rebuilt) becomes a NON-MODAL sheet anchored to the bottom of that area with three
 * positions: closed (only the handle row), half and full. Full stops under the map's zoom buttons so +/- stay reachable.
 *
 * Gesture rules (the gate): only the handle row takes a drag (`touch-action: none`, pointer events, capture only once the
 * finger moved); the list scrolls only at full; touches on the map go to Leaflet untouched (one finger pans: the map is in
 * its "full interaction" mode because the page does not scroll in this layout); Up and Down are the single-pointer
 * alternative to the drag (WCAG 2.5.7); the handle's tap toggles open and closed; arrows step, Escape lowers one step.
 * Browser Back: opening pushes one history entry per position above closed; Back lowers one position and only then leaves.
 */

import '@/i18n/areas/mapsheet';
import '@/styles/trip-edit-sheet.css';
import { plural, t as tr } from '@/i18n';
import { getMapGestures } from '@/modules/mapGestures';
import { announce, h, icon } from './h';
import type { PreviewMap } from './previewMap';

export type SheetPos = 'closed' | 'half' | 'full';
export const POSITIONS: readonly SheetPos[] = ['closed', 'half', 'full'];

export interface Heights { closed: number; half: number; full: number }

/**
 * The three heights for a stage `avail` px tall: closed is the handle row, full leaves `strip` px of map on top (the zoom
 * buttons), half is about half the stage but never below a handle row plus a usable slice. Pure; unit-tested.
 */
export function heightsFor(avail: number, head: number, strip: number): Heights {
  const full = Math.max(head + 1, avail - strip);
  const half = Math.min(full, Math.max(head + 96, Math.round(avail / 2)));
  return { closed: head, half, full };
}

/**
 * Where a drag released at `height` with `velocity` (px per ms, negative = moving up) lands: the nearest position, but a fling
 * goes at least one position its way. Pure; unit-tested.
 */
export function snapTo(height: number, velocity: number, from: SheetPos, heights: Heights): SheetPos {
  const i = POSITIONS.indexOf(from);
  let nearest = 0;
  for (let k = 1; k < POSITIONS.length; k++) if (Math.abs(heights[POSITIONS[k]!] - height) < Math.abs(heights[POSITIONS[nearest]!] - height)) nearest = k;
  if (Math.abs(velocity) > 0.6) nearest = velocity < 0 ? Math.max(nearest, Math.min(2, i + 1)) : Math.min(nearest, Math.max(0, i - 1));
  return POSITIONS[nearest]!;
}

export interface SheetHost {
  planPane: HTMLElement;
  previewPane: HTMLElement;
  /** The editor's `#te-view`: moved into the sheet, back on destroy. */
  planHost: HTMLElement;
  stepsNav: HTMLElement;
  /** Everything above the steps whose height moves them (title bar, banners): the stage starts under the steps. */
  above: HTMLElement[];
  map: PreviewMap;
  /** Open at half (a fresh visit) or closed (arriving by Back or Forward without a sheet entry). */
  initial: SheetPos;
}

export interface MapSheet {
  readonly el: HTMLElement;
  position(): SheetPos;
  set(pos: SheetPos): void;
  /** At least half: a tapped marker brings its row into view. */
  atLeastHalf(): void;
  /** A place chosen in the list: the marker must be visible, so full comes down to half. */
  revealMap(): void;
  /** "Drop a pin": the whole map is tappable; `restoreAfterPick` puts the sheet back. */
  hideForPick(): void;
  restoreAfterPick(): void;
  /** Called from the editor's popstate handler: true when the event was the sheet's own. */
  onPopState(currentHash: string): boolean;
  /** The editor pushed a history entry of its own (a new view): the sheet's entries are behind it now. */
  resetHistory(): void;
  /** After the editor took an arrival by Back or Forward: follow the position the entry remembers. */
  adopt(): void;
  destroy(): void;
}

const FIELD = 'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="button"]), textarea, select';
const DRAG_START_PX = 6;
const STRIP_FALLBACK = 104;

function entryDepth(): number | null {
  const s = history.state as { teSheet?: unknown } | null;
  return s && typeof s.teSheet === 'number' ? s.teSheet : null;
}

export function mountMapSheet(host: SheetHost): MapSheet {
  const { planPane, previewPane, planHost, stepsNav, map } = host;
  const html = document.documentElement;

  // ---- elements ------------------------------------------------------------------------------------------
  const label = h('span', { class: 'te-sheet-label', id: 'te-sheet-label' });
  const handle = h('button', { type: 'button', class: 'te-sheet-handle', id: 'te-sheet-handle', attrs: { 'aria-expanded': 'false', 'aria-controls': 'te-sheet-body' } }, label);
  const up = h('button', { type: 'button', class: 'te-sheet-step', id: 'te-sheet-up' }, icon('up', 18), h('span', { text: tr('mapsheet.up') }), h('span', { class: 'sr-only', text: ` ${tr('mapsheet.upSr')}` }));
  const down = h('button', { type: 'button', class: 'te-sheet-step', id: 'te-sheet-down' }, icon('down', 18), h('span', { text: tr('mapsheet.down') }), h('span', { class: 'sr-only', text: ` ${tr('mapsheet.downSr')}` }));
  const head = h('div', { class: 'te-sheet-head' }, handle, up, down);
  const body = h('div', { class: 'te-sheet-body', id: 'te-sheet-body', attrs: { role: 'region', 'aria-label': tr('mapsheet.region') } });
  const el = h('section', { class: 'te-sheet', id: 'te-sheet', attrs: { 'data-pos': 'closed' } }, head, body);

  // ---- mount: the stage is the map pane; the plan pane keeps the steps ---------------------------------------
  const parent = planHost.parentElement;
  const nextSibling = planHost.nextSibling;
  html.classList.add('te-sheet-on');
  planPane.classList.add('is-active');
  previewPane.classList.add('is-active');
  body.append(planHost);
  previewPane.append(el);
  getMapGestures(map.map)?.setFullInteraction(true);
  window.scrollTo?.({ top: 0 });

  // ---- geometry ----------------------------------------------------------------------------------------------
  let pos: SheetPos = 'closed';
  let heights: Heights = { closed: 56, half: 200, full: 400 };
  let prePick: SheetPos | null = null;

  function measure(): void {
    // The stage starts under the pinned steps (the page cannot scroll in this layout, so this is its place for good).
    const top = Math.max(0, Math.round(stepsNav.getBoundingClientRect().bottom));
    previewPane.style.setProperty('--te-stage-top', `${top}px`);
    const avail = previewPane.clientHeight;
    if (avail <= 0) return;
    const zoom = previewPane.querySelector<HTMLElement>('.leaflet-control-zoom');
    const strip = zoom ? Math.ceil(zoom.getBoundingClientRect().bottom - previewPane.getBoundingClientRect().top) + 8 : STRIP_FALLBACK;
    heights = heightsFor(avail, head.offsetHeight + 1, strip);
  }

  function setHeight(px: number): void {
    previewPane.style.setProperty('--te-sheet-h', `${Math.round(px)}px`);
  }

  function apply(next: SheetPos): void {
    pos = next;
    el.dataset['pos'] = next;
    handle.setAttribute('aria-expanded', String(next !== 'closed'));
    up.setAttribute('aria-disabled', String(next === 'full'));
    down.setAttribute('aria-disabled', String(next === 'closed'));
    body.inert = next === 'closed';
    setHeight(heights[next]);
    // A popup that opens (or a marker that centres) must land in the part of the map the sheet does not cover.
    map.setBottomInset(next === 'closed' ? 0 : heights[next]);
    refreshLabel();
  }

  // ---- the handle's words: day, count and position ------------------------------------------------------------
  function refreshLabel(): void {
    const dayTitle = planHost.querySelector('#day-title')?.textContent?.trim() || planHost.querySelector('#city-title')?.textContent?.trim() || tr('mapsheet.noDay');
    const hasDay = !planHost.querySelector('#day-panel')?.hasAttribute('hidden');
    const n = planHost.querySelectorAll('#activity-list > .te-act').length;
    const summary = hasDay ? `${dayTitle} · ${n > 0 ? plural('editor.count.places', n) : tr('mapsheet.empty')}` : dayTitle;
    if (label.textContent !== summary) label.textContent = summary;
    handle.setAttribute('aria-label', tr('mapsheet.handle', { summary, position: tr(`mapsheet.pos.${pos}`) }));
    el.dataset['empty'] = String(n === 0);
  }
  let labelQueued = false;
  const mo = new MutationObserver(() => {
    if (labelQueued) return;
    labelQueued = true;
    requestAnimationFrame(() => { labelQueued = false; refreshLabel(); });
  });
  mo.observe(planHost, { childList: true, subtree: true, characterData: true });

  // ---- history: one entry per position above closed ------------------------------------------------------------
  let depth = 0;
  let expectedPops = 0;

  function set(next: SheetPos, silent = false): void {
    if (next === pos) return;
    const to = POSITIONS.indexOf(next);
    if (to > depth) {
      for (let i = depth; i < to; i++) history.pushState({ teSheet: i + 1 }, '', location.href);
    } else if (to < depth) {
      expectedPops++;
      history.go(to - depth);
    }
    depth = to;
    apply(next);
    if (!silent) announce(tr('mapsheet.said', { position: tr(`mapsheet.pos.${next}`) }));
  }

  const step = (dir: 1 | -1): void => {
    const i = POSITIONS.indexOf(pos) + dir;
    if (i >= 0 && i <= 2) set(POSITIONS[i]!);
  };

  // ---- the controls --------------------------------------------------------------------------------------------
  up.addEventListener('click', () => step(1));
  down.addEventListener('click', () => step(-1));
  let suppressClick = false;
  handle.addEventListener('click', () => {
    if (suppressClick) { suppressClick = false; return; }
    set(pos === 'closed' ? 'half' : pos === 'full' ? 'half' : 'closed');
  });
  head.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); step(-1); }
    else if (e.key === 'Escape' && !map.isPicking()) { e.preventDefault(); step(-1); }
  });
  body.addEventListener('keydown', (e) => {
    // Escape in a field belongs to the field (it closes its suggestions); anywhere else in the list it lowers one step.
    if (e.key === 'Escape' && !e.defaultPrevented && !map.isPicking() && !(e.target as HTMLElement).closest(FIELD)) { e.preventDefault(); step(-1); }
  });
  // A field that takes focus (a place name, the search box) needs the room above the keyboard: the sheet goes to full.
  body.addEventListener('focusin', (e) => {
    const t = e.target as HTMLElement;
    if (map.isPicking() || !t.matches(FIELD)) return;
    if (pos !== 'full') set('full', true);
    requestAnimationFrame(() => t.scrollIntoView?.({ block: 'nearest' }));
  });

  // ---- the drag: the handle row only ---------------------------------------------------------------------------
  interface Drag { id: number; y0: number; h0: number; from: SheetPos; moved: boolean; y: number; t: number; v: number }
  let drag: Drag | null = null;
  head.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as Element).closest('.te-sheet-step')) return;
    measure();
    drag = { id: e.pointerId, y0: e.clientY, h0: heights[pos], from: pos, moved: false, y: e.clientY, t: e.timeStamp, v: 0 };
  });
  head.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dy = drag.y0 - e.clientY;
    if (!drag.moved && Math.abs(dy) < DRAG_START_PX) return;
    if (!drag.moved) {
      drag.moved = true;
      try { head.setPointerCapture(e.pointerId); } catch { /* the pointer is gone: the end handler cleans up */ }
      el.classList.add('is-dragging');
    }
    const dt = Math.max(1, e.timeStamp - drag.t);
    drag.v = 0.7 * drag.v + 0.3 * ((e.clientY - drag.y) / dt);
    drag.y = e.clientY;
    drag.t = e.timeStamp;
    setHeight(Math.max(heights.closed, Math.min(heights.full, drag.h0 + dy)));
  });
  const endDrag = (e: PointerEvent, cancelled: boolean): void => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    el.classList.remove('is-dragging');
    if (!d.moved) return; // a tap: the button's click toggles
    suppressClick = true;
    window.setTimeout(() => { suppressClick = false; }, 0);
    const current = parseFloat(previewPane.style.getPropertyValue('--te-sheet-h')) || heights[pos];
    const target = cancelled ? pos : snapTo(current, d.v, d.from, heights);
    if (target === pos) apply(pos); else set(target);
  };
  head.addEventListener('pointerup', (e) => endDrag(e, false));
  head.addEventListener('pointercancel', (e) => endDrag(e, true));
  // Taking the capture ourselves releases the browser's implicit one on the child: that first event is not the end of the drag.
  head.addEventListener('lostpointercapture', (e) => { if (e.target === head) endDrag(e, true); });

  // ---- layout changes: keyboard, rotation, a banner above, the 200 % zoom -------------------------------------
  const relayout = (): void => {
    // Not a snap: the stage itself changed size, so the sheet follows at once (a slide would leave the field in focus under the keyboard).
    el.classList.add('is-resizing');
    measure();
    apply(pos);
    map.invalidate();
    // A phone scrolls the field in focus above its keyboard by itself; the sheet's own list does it here too, and again when the keyboard comes later.
    const field = document.activeElement;
    if (field instanceof HTMLElement && body.contains(field) && field.matches(FIELD) && pos === 'full') field.scrollIntoView?.({ block: 'nearest' });
    requestAnimationFrame(() => el.classList.remove('is-resizing'));
  };
  // Relaid out on the next frame, outside the observer callback (the sheet's own move changes what is observed).
  const ro = new ResizeObserver(() => requestAnimationFrame(relayout));
  ro.observe(previewPane);
  for (const node of [stepsNav, ...host.above]) ro.observe(node);

  // ---- start ----------------------------------------------------------------------------------------------------
  measure();
  const remembered = entryDepth();
  if (remembered !== null && remembered >= 0 && remembered <= 2) {
    depth = remembered;
    apply(POSITIONS[remembered]!);
  } else {
    apply('closed');
    if (host.initial !== 'closed') set(host.initial, true);
  }
  map.invalidate();

  const api: MapSheet = {
    el,
    position: () => pos,
    set: (p) => set(p),
    atLeastHalf: () => { if (pos === 'closed') set('half'); },
    revealMap: () => { if (pos === 'full') set('half'); },
    hideForPick() {
      if (prePick === null && pos !== 'closed') prePick = pos;
      // While the sheet slides down it still covers the map and the attribution it lifted rides along: a tap on the map during the slide must
      // reach the map (neither the sheet nor the attribution link), so the sheet ignores touches and the attribution jumps to its place.
      previewPane.classList.add('is-sheet-picking');
      set('closed', true);
    },
    restoreAfterPick() {
      previewPane.classList.remove('is-sheet-picking');
      const back = prePick;
      prePick = null;
      if (back && pos === 'closed') set(back, true);
    },
    onPopState(currentHash) {
      if (expectedPops > 0) { expectedPops--; return true; }
      if (location.hash !== currentHash) return false; // another view: the editor's own handling
      const d = entryDepth();
      const to = d !== null && d >= 0 && d <= 2 ? d : 0;
      if (to === depth && POSITIONS[to] === pos) return false;
      depth = to;
      apply(POSITIONS[to]!);
      return true;
    },
    resetHistory() { depth = 0; },
    adopt() {
      const d = entryDepth();
      if (d === null || d < 0 || d > 2) return;
      depth = d;
      apply(POSITIONS[d]!);
    },
    destroy() {
      mo.disconnect();
      ro.disconnect();
      getMapGestures(map.map)?.setFullInteraction(false);
      map.setBottomInset(0);
      html.classList.remove('te-sheet-on');
      previewPane.classList.remove('is-sheet-picking');
      previewPane.style.removeProperty('--te-stage-top');
      previewPane.style.removeProperty('--te-sheet-h');
      if (parent) parent.insertBefore(planHost, nextSibling && nextSibling.parentNode === parent ? nextSibling : null);
      el.remove();
      previewPane.classList.remove('is-active');
      map.invalidate();
    },
  };
  return api;
}
