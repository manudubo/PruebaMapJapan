/**
 * The Reorder mode of a day's places (WP-14, docs/design/mobile-ux-v2/WP-14-reorder.md). A lazy chunk: cityView loads it
 * when someone taps "Reorder mode", so a person who never does pays nothing for it (code, styles and words).
 *
 * What the mode is: the rows shrink to one line (handle, number, name, move up, move down, every target 44 px), the name
 * is read-only so a tap or a drag cannot start typing, the rest of a row's actions (time, details, More, delete) step out of
 * the way, and a bar at the bottom of the list says "Reorder mode" with Undo move and Done. Moves keep going through the
 * store (`moveActivity`), the same call the menu buttons make, so autosave, the preview and the existing buttons are
 * untouched; the mode is a view over them (WCAG 2.5.7 keeps the single-pointer alternative to dragging).
 *
 * A drag dropped while the mode is on is animated with a View Transition (the named rows move from where they were to where
 * they are); a move made with the buttons keeps the slide of ui/slideRows.ts, because a transition swallows the touches that
 * land while it runs and the buttons are tapped in quick succession. Without the API, or with reduced motion, the slide
 * does it all.
 */

import '@/i18n/areas/reorder';
import '@/styles/trip-edit-reorder.css';
import { t as tr } from '@/i18n';
import { prefersReducedMotion } from '@/modules/motion';
import { announce, h } from '../ui/h';
import { setRowTransition } from '../ui/slideRows';
import type { StoreEvent } from '../store';

export interface ReorderHost {
  /** The `<ul>` of places and the day panel around it. */
  list: HTMLElement;
  panel: HTMLElement;
  /** The shown day: an id and the keys of its places in order, read from the store (not the DOM). */
  day(): { id: string; keys: string[] } | null;
  nameOf(key: string): string;
  /** Move a place within the shown day (the store call and its spoken answer are the owner's). */
  move(key: string, to: number): void;
  /** The mode ended with Done: restore the toggle and the focus. */
  onDone(): void;
}

export interface ReorderMode {
  /** Call after the list was updated for a store event. */
  sync(event: StoreEvent): void;
  stop(): void;
}

/** More rows than this and the move is not animated with a transition (every row is a named snapshot). */
const MAX_ROWS = 60;
const MAX_UNDO = 50;

const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((k, i) => k === b[i]);
const sameMembers = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((k) => b.includes(k));

/** The order of `target` reached by moving as few places as possible: one, when one place was moved. Pure; unit-tested. */
export function plan(current: readonly string[], target: readonly string[]): Array<{ key: string; to: number }> {
  if (same(current, target) || !sameMembers(current, target)) return [];
  for (const k of current) {
    const a = current.filter((x) => x !== k);
    const b = target.filter((x) => x !== k);
    if (same(a, b)) return [{ key: k, to: target.indexOf(k) }];
  }
  const steps: Array<{ key: string; to: number }> = [];
  const work = [...current];
  for (let i = 0; i < target.length; i++) {
    if (work[i] === target[i]) continue;
    const k = target[i]!;
    work.splice(work.indexOf(k), 1);
    work.splice(i, 0, k);
    steps.push({ key: k, to: i });
  }
  return steps;
}

interface ViewTransitionLike { finished: Promise<void>; ready: Promise<void>; updateCallbackDone: Promise<void> }

/** Transitions in flight: the class `te-vt` (which scopes the transition's CSS) stays on <html> until the last one ends. */
let active = 0;

export function startReorderMode(host: ReorderHost): ReorderMode {
  const { list, panel } = host;
  const stack: string[][] = [];
  let snap = host.day();
  let undoing = false;

  const undoBtn = h('button', { type: 'button', class: 'btn btn-secondary te-reorder-undo', id: 'reorder-undo', disabled: true, text: tr('reorder.undo') });
  const done = h('button', { type: 'button', class: 'btn btn-primary te-reorder-done', id: 'reorder-done', text: tr('reorder.done') });
  const bar = h('div', { class: 'te-reorder-bar', id: 'reorder-bar', attrs: { role: 'group', 'aria-label': tr('reorder.bar') } },
    h('p', { class: 'te-reorder-hint' }, h('strong', { text: tr('reorder.bar') }), h('span', { text: tr('reorder.hint') })),
    undoBtn, done);

  const rows = (): HTMLElement[] => Array.from(list.querySelectorAll<HTMLElement>(':scope > .te-act'));
  /** The names are read-only while the mode is on: a tap on a row is for moving, not for opening the keyboard. */
  const lock = (on: boolean): void => {
    for (const row of rows()) {
      const name = row.querySelector<HTMLInputElement>('[data-role="name"]');
      if (!name) continue;
      name.readOnly = on;
      if (on) name.tabIndex = -1; else name.removeAttribute('tabindex');
      // one name per row for the View Transition (a CSSOM property, so the CSP's style rule is not involved)
      if (on) row.style.setProperty('view-transition-name', `te-r-${(row.dataset['key'] ?? '').replace(/[^a-zA-Z0-9_-]/g, '_')}`);
      else row.style.removeProperty('view-transition-name');
    }
  };

  const paint = (): void => {
    const focusWasOnUndo = document.activeElement === undoBtn;
    undoBtn.disabled = stack.length === 0;
    if (focusWasOnUndo && undoBtn.disabled) done.focus(); // a disabled button cannot keep the focus
  };

  const run = (update: () => void): boolean => {
    const doc = document as unknown as { startViewTransition?: (cb: () => void) => ViewTransitionLike };
    if (typeof doc.startViewTransition !== 'function' || prefersReducedMotion() || document.visibilityState === 'hidden') return false;
    const n = rows().length;
    if (!list.isConnected || n === 0 || n > MAX_ROWS) return false;
    lock(true);
    // The change applies a frame later: whoever had the focus gets it back if the move took it (a moved node blurs).
    const had = document.activeElement as HTMLElement | null;
    let ran = false;
    const once = (): void => {
      if (ran) return;
      ran = true;
      update();
      if (had && had !== document.body && document.activeElement !== had && had.isConnected) had.focus({ preventScroll: true });
    };
    const root = document.documentElement;
    try {
      const t = doc.startViewTransition(once);
      active += 1;
      root.classList.add('te-vt');
      const end = (): void => {
        active = Math.max(0, active - 1);
        if (active === 0) root.classList.remove('te-vt');
      };
      t.finished.then(end, end);
      t.ready.catch(() => undefined);
      t.updateCallbackDone.catch(() => undefined);
    } catch {
      once(); // startViewTransition threw: the callback may or may not have run, never run it twice
    }
    return true;
  };

  list.classList.add('is-reordering');
  panel.classList.add('is-reordering');
  list.after(bar);
  // The bar is sticky over the list: publish its height so the page keeps scroll room for it (trip-edit-reorder.css), and the row a
  // person is acting on is never left under it.
  const root = document.documentElement;
  const sizeBar = (): void => { root.style.setProperty('--te-reorder-h', `${Math.ceil(bar.getBoundingClientRect().height)}px`); };
  sizeBar();
  const barWatch = typeof ResizeObserver === 'function' ? new ResizeObserver(() => requestAnimationFrame(sizeBar)) : null;
  barWatch?.observe(bar);
  lock(true);
  setRowTransition(run);
  announce(tr('reorder.on'));
  list.querySelector<HTMLElement>('[data-role="grip"]')?.focus();

  undoBtn.addEventListener('click', () => {
    const target = stack.pop();
    const now = host.day();
    if (!target || !now) { paint(); return; }
    undoing = true;
    try {
      let last: string | undefined;
      for (const step of plan(now.keys, target)) { host.move(step.key, step.to); last = step.key; }
      const after = host.day();
      if (last && after) announce(tr('reorder.undone', { name: host.nameOf(last), n: after.keys.indexOf(last) + 1, total: after.keys.length }));
    } finally {
      undoing = false;
    }
    snap = host.day();
    paint();
  });

  let stopped = false;
  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    setRowTransition(null);
    lock(false);
    list.classList.remove('is-reordering');
    panel.classList.remove('is-reordering');
    barWatch?.disconnect();
    root.style.removeProperty('--te-reorder-h');
    bar.remove();
  };
  done.addEventListener('click', () => {
    stop();
    announce(tr('reorder.off'));
    host.onDone();
  });

  return {
    sync(event) {
      if (stopped) return;
      lock(true); // a row that came back (undo of a delete) or was built since
      const now = host.day();
      if (!now) { stack.length = 0; snap = null; paint(); return; }
      if (snap && snap.id === now.id && sameMembers(snap.keys, now.keys)) {
        if (event.kind === 'structure' && event.cause === 'reorder' && !undoing && !same(snap.keys, now.keys)) {
          stack.push(snap.keys);
          if (stack.length > MAX_UNDO) stack.shift();
        }
      } else {
        stack.length = 0; // another day, or places came or went: what was recorded no longer describes this list
      }
      snap = now;
      paint();
    },
    stop,
  };
}
