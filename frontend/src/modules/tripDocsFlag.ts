/**
 * Build-time switch of the trip documents (WP-19, docs/design/mobile-ux-v2/WP-19-trip-documents.md): tickets, QR codes and PDFs
 * the person attaches to a trip, kept only on this phone.
 *
 * VITE_FEATURE_TRIP_DOCS=false|0|off|no turns it off; unset or anything else means on. Off, the trip page has no Documents
 * section, the Today card has no Documents entry and a sign-out does not mention documents. Documents already stored on the
 * phone are NOT touched: they stay in the database (stores `documents` and `docblobs`) and come back when the switch is on
 * again; a voluntary sign-out still deletes the whole database. Pure and dependency-free, like reorderModeFlag.ts: the app
 * reads only build-time settings, so the switch is a rebuild of the frontend.
 */
export function isTripDocsEnabled(
  flag: string | undefined = import.meta.env['VITE_FEATURE_TRIP_DOCS'] as string | undefined,
): boolean {
  const f = (flag ?? '').trim().toLowerCase();
  return !(f === 'false' || f === '0' || f === 'off' || f === 'no');
}
