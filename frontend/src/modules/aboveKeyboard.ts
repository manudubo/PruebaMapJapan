/**
 * Keeps a dropdown (the place-search results) above the on-screen keyboard.
 *
 * The keyboard height is `--jp-kb` on <html> (modules/viewportKeyboard.ts, 0 when there is none). When the list would end
 * under the keyboard, the page scrolls up by the missing amount (never past the point where the field itself would slide
 * under the pinned header), and what still does not fit is taken off the list's height so it scrolls inside itself.
 * Pure geometry in `planFit`; the caller decides when to run it (a result arrived, the keyboard moved).
 */

/** Room kept between the end of the list and the top of the keyboard. */
const GAP = 8;
/** The list is never squeezed below this: about one whole result. */
export const MIN_LIST_PX = 52;

export function keyboardHeight(): number {
  return parseFloat(document.documentElement.style.getPropertyValue('--jp-kb')) || 0;
}

export interface FitInput {
  /** Viewport height and keyboard height, px. */
  viewport: number;
  keyboard: number;
  /** Top and bottom of the open list, top of its field, bottom of whatever is pinned above, px (viewport coordinates). */
  listTop: number;
  listBottom: number;
  fieldTop: number;
  pinnedBottom: number;
}

export interface Fit {
  /** How far to scroll the page down (px, 0 or more). */
  scrollBy: number;
  /** Height to give the list, or null to leave it alone. */
  maxHeight: number | null;
}

export function planFit(i: FitInput): Fit {
  if (i.keyboard <= 0) return { scrollBy: 0, maxHeight: null };
  const limit = i.viewport - i.keyboard - GAP;
  let over = i.listBottom - limit;
  if (over <= 0) return { scrollBy: 0, maxHeight: null };
  const room = Math.max(0, i.fieldTop - i.pinnedBottom - GAP);
  const scrollBy = Math.min(over, room);
  over -= scrollBy;
  const height = i.listBottom - i.listTop;
  return { scrollBy, maxHeight: over > 0 ? Math.max(MIN_LIST_PX, height - over) : null };
}

/** Bottom edge of what is pinned at the top of the editor (title row, step bar), 0 when nothing is sticky. */
export function pinnedBottom(): number {
  let bottom = 0;
  for (const el of document.querySelectorAll<HTMLElement>('.te-bar, .te-steps')) {
    if (getComputedStyle(el).position !== 'sticky') continue;
    bottom += el.getBoundingClientRect().height;
  }
  return bottom + (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--jp-safe-top')) || 0);
}

/** Scroll and size `list` so it ends above the keyboard while `field` stays visible. No-op without a keyboard. */
export function fitAboveKeyboard(list: HTMLElement, field: HTMLElement): void {
  list.style.maxHeight = '';
  if (list.hidden) return;
  const kb = keyboardHeight();
  if (kb <= 0) return;
  const rect = list.getBoundingClientRect();
  const fit = planFit({
    viewport: window.innerHeight, keyboard: kb,
    listTop: rect.top, listBottom: rect.bottom,
    fieldTop: field.getBoundingClientRect().top, pinnedBottom: pinnedBottom(),
  });
  if (fit.scrollBy > 0) window.scrollBy(0, fit.scrollBy);
  if (fit.maxHeight !== null) list.style.maxHeight = `${Math.round(fit.maxHeight)}px`;
}
