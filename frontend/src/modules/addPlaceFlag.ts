/**
 * Build-time switch of "add a place with a default day" in the trip editor (WP-13,
 * docs/design/mobile-ux-v2/WP-13-add-place-default.md): the editor opens a city on the day last edited on this device, an added
 * place shows a confirmation row with Change day and Undo, and the add box offers Near me and Paste a Google Maps link.
 *
 * VITE_FEATURE_ADD_DEFAULT=false|0|off|no turns it off; unset or anything else means on. Off, the editor adds places exactly as
 * it did before this package (no remembered day, no confirmation row, no extra buttons, no new code is loaded). Pure and
 * dependency-free, like changeQueueFlag.ts. There is no runtime flag service in this project, so the switch is a rebuild.
 */
export function isAddDefaultEnabled(
  flag: string | undefined = import.meta.env['VITE_FEATURE_ADD_DEFAULT'] as string | undefined,
): boolean {
  const f = (flag ?? '').trim().toLowerCase();
  return !(f === 'false' || f === '0' || f === 'off' || f === 'no');
}
