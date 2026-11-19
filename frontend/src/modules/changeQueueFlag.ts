/**
 * Build-time switch of the change queue (WP-11, docs/design/mobile-ux-v2/WP-11-change-queue.md): changes made on the
 * trip page are kept on the phone and sent when the network answers, with "Add here", the quick expense, Keep screen on
 * and Share pin on the Today card.
 *
 * VITE_FEATURE_CHANGE_QUEUE=false|0|off|no turns it off; unset or anything else means on. Off, the trip page is as it
 * was before this package: no queue, no quick actions, no geolocation, no Wake Lock, writes (there are none from this
 * page) go straight to the server. The editor never used the queue, so it is the same either way. Pure and
 * dependency-free, like offlineTripFlag.ts. There is no runtime flag service in this project (the app reads only
 * build-time settings), so the switch is a rebuild of the frontend: see the doc for the server steps.
 */
export function isChangeQueueEnabled(
  flag: string | undefined = import.meta.env['VITE_FEATURE_CHANGE_QUEUE'] as string | undefined,
): boolean {
  const f = (flag ?? '').trim().toLowerCase();
  return !(f === 'false' || f === '0' || f === 'off' || f === 'no');
}
