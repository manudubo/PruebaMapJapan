/**
 * Build-time switch of "collaboration and trip management made visible" (WP-16,
 * docs/design/mobile-ux-v2/WP-16-collaboration-visible.md): "Added by X" on each place of a shared trip, the access
 * status in words (Owner, You can edit, View only), the dashboard card actions (Share, Duplicate, Delete behind "More"),
 * the one share sheet with its three states, and the retry on the "Shared with me" list.
 *
 * VITE_FEATURE_COLLAB_VISIBLE=false|0|off|no turns it off; unset or anything else means on. Off, the dashboard card has
 * View and Edit only, the editor and the trip page show what they showed before this package, and the "Shared with me"
 * list stays silently hidden when it cannot load. The backend change (activity_authors, 0032) is not behind the switch:
 * it only adds fields to a trip's answer, which an old build ignores. Pure and dependency-free, like changeQueueFlag.ts.
 * There is no runtime flag service in this project (the app reads only build-time settings), so the switch is a
 * rebuild of the frontend: see the doc for the server steps.
 */
export function isCollabVisibleEnabled(
  flag: string | undefined = import.meta.env['VITE_FEATURE_COLLAB_VISIBLE'] as string | undefined,
): boolean {
  const f = (flag ?? '').trim().toLowerCase();
  return !(f === 'false' || f === '0' || f === 'off' || f === 'no');
}
