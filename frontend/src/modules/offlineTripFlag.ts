/**
 * Build-time switch of "Save for the trip" and the offline reads that come with it (WP-10,
 * docs/design/mobile-ux-v2/WP-10-save-for-the-trip.md).
 *
 * VITE_FEATURE_OFFLINE_TRIP=false|0|off|no turns it off; unset or anything else means on. Off, the trip page is as
 * before this package: no Save panel, no saved copy, no install prompt, no "Map not available offline" state, and the
 * service worker is never asked for the trip's files. Pure and dependency-free, like todayFlag.ts.
 */
export function isOfflineTripEnabled(
  flag: string | undefined = import.meta.env['VITE_FEATURE_OFFLINE_TRIP'] as string | undefined,
): boolean {
  const f = (flag ?? '').trim().toLowerCase();
  return !(f === 'false' || f === '0' || f === 'off' || f === 'no');
}
