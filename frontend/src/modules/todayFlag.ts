/**
 * Build-time switch of the in-trip "Today" view (WP-09, docs/design/mobile-ux-v2/PLAN.md).
 *
 * VITE_FEATURE_TODAY=false|0|off|no turns it off; unset or anything else means on. Off, the dashboard link goes
 * to the trip overview as before, the trip page keeps the plain "Today in <city>" card, the manifest has no
 * "Hoy" shortcut (build/todayManifestPlugin.ts) and no clock, "Done" mark or Apple Maps link is built.
 * Pure and dependency-free: shared by the app and the build.
 */
export function isTodayEnabled(flag: string | undefined = import.meta.env['VITE_FEATURE_TODAY'] as string | undefined): boolean {
  const f = (flag ?? '').trim().toLowerCase();
  return !(f === 'false' || f === '0' || f === 'off' || f === 'no');
}
