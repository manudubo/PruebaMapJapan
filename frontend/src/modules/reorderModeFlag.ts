/**
 * Build-time switch of the place reorder mode (WP-14, docs/design/mobile-ux-v2/WP-14-reorder.md): a labelled handle on each
 * place, a "Reorder" mode where the row actions collapse to move up, move down and the handle, edge scrolling while
 * dragging, keyboard pick-up with spoken positions, and animated moves.
 *
 * VITE_FEATURE_REORDER_MODE=false|0|off|no turns it off; unset or anything else means on. Off, the editor is exactly as it
 * was before this package: the same grip, the same menu, the same drag and the same arrow keys. Pure and dependency-free,
 * like changeQueueFlag.ts. There is no runtime flag service in this project (the app reads only build-time settings), so
 * the switch is a rebuild of the frontend: see the doc for the server steps.
 */
export function isReorderModeEnabled(
  flag: string | undefined = import.meta.env['VITE_FEATURE_REORDER_MODE'] as string | undefined,
): boolean {
  const f = (flag ?? '').trim().toLowerCase();
  return !(f === 'false' || f === '0' || f === 'off' || f === 'no');
}
