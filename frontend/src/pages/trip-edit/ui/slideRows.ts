import { prefersReducedMotion } from '../../../modules/motion';

/**
 * Reorder, delete and undo: the rows that stay slide from where they were to where they are (WP-08).
 * First / Last / Invert / Play on the real DOM with the Web Animations API (transform only, on the compositor):
 *   - the change is applied at once and synchronously, so a second tap, the focus code and the tests see the new
 *     list immediately; nothing waits for a frame
 *   - a progressive enhancement: no `Element.animate`, reduced motion, or a very long day, and the rows just change
 * A row that leaves is gone at once (the undo bar says what happened); one that returns fades in (reconcile's
 * `is-entering`). Tried first as a View Transition: it applies the change a frame late and snapshots the page, which
 * added 150-250 ms to a reorder at CPU 6x (docs/design/mobile-ux-v2/WP-08-editor-performance.md).
 */

/** More rows than this and nothing is animated: measuring a long day costs more than the slide is worth. */
const MAX_ROWS = 60;
const SLIDE_MS = 160;

/**
 * Another way to show the change, which the Reorder mode installs while it is on (WP-14, views/reorderMode.ts): a View
 * Transition. It returns true when it ran `update` itself (now or a frame later) and false to leave it to the slide below.
 * It is asked only for a change that comes from dropping a dragged place (`dropMove`): while a transition runs the browser
 * sends touches to the page's snapshot, not to the buttons, so a tap on Move down that lands inside one is lost; a drop is
 * the end of a gesture, so no tap is waiting behind it (measured in tests/e2e/mobile-reorder.spec.ts).
 */
type Runner = (update: () => void) => boolean;
let runner: Runner | null = null;
let dropping = false;
export function setRowTransition(next: Runner | null): void {
  runner = next;
}

/** Run the store call that commits a dragged place's new position, so the change it makes may use a transition. */
export function dropMove(commit: () => void): void {
  dropping = true;
  try { commit(); } finally { dropping = false; }
}

export function slideRows(rows: () => readonly HTMLElement[], update: () => void): void {
  if (dropping && runner?.(update)) return;
  const before = rows();
  if (typeof before[0]?.animate !== 'function' || prefersReducedMotion() || before.length === 0 || before.length > MAX_ROWS) {
    update();
    return;
  }
  const from = new Map<HTMLElement, number>();
  for (const el of before) from.set(el, el.getBoundingClientRect().top);
  update();
  // Read every new place first, then start the slides: an `animate()` between two reads dirties style, so the next
  // read would force a layout again, once per row that moved.
  const slides: Array<[HTMLElement, number]> = [];
  for (const el of rows()) {
    const was = from.get(el);
    if (was === undefined || !el.isConnected) continue; // a new row has no old place: it fades in on its own
    const dy = was - el.getBoundingClientRect().top;
    if (Math.abs(dy) >= 1) slides.push([el, dy]);
  }
  for (const [el, dy] of slides) el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: SLIDE_MS, easing: 'ease-out' });
}
