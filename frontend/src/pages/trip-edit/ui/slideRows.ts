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

export function slideRows(rows: () => readonly HTMLElement[], update: () => void): void {
  const before = rows();
  if (typeof before[0]?.animate !== 'function' || prefersReducedMotion() || before.length === 0 || before.length > MAX_ROWS) {
    update();
    return;
  }
  const from = new Map<HTMLElement, number>();
  for (const el of before) from.set(el, el.getBoundingClientRect().top);
  update();
  for (const el of rows()) {
    const was = from.get(el);
    if (was === undefined || !el.isConnected) continue; // a new row has no old place: it fades in on its own
    const dy = was - el.getBoundingClientRect().top;
    if (Math.abs(dy) < 1) continue;
    el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: SLIDE_MS, easing: 'ease-out' });
  }
}
