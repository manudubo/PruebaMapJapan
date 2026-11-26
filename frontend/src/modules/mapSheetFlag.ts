/**
 * Build-time switch and URL opt-in of the anchored list + map sheet (WP-15, docs/design/mobile-ux-v2/WP-15-anchored-sheet.md).
 *
 * VITE_FEATURE_MAP_SHEET=false|0|off|no removes the code path: the editor never reads the URL and never loads the sheet.
 * Unset or anything else means the `layout=sheet` parameter is honoured. The sheet is a prototype with a gate on real
 * devices, so even with the switch on it is OFF unless the address says so: `?layout=sheet` turns it on for this browser
 * session (sessionStorage, so moving inside the editor keeps it), `?layout=tabs` turns it off again. Without the parameter and
 * without a stored choice nothing changes: the Plan | Map tabs. Pure and dependency-free, like reorderModeFlag.ts.
 */
export function isMapSheetEnabled(
  flag: string | undefined = import.meta.env['VITE_FEATURE_MAP_SHEET'] as string | undefined,
): boolean {
  const f = (flag ?? '').trim().toLowerCase();
  return !(f === 'false' || f === '0' || f === 'off' || f === 'no');
}

export const SHEET_LAYOUT_KEY = 'travelmap.editor.layout';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Whether this visit uses the sheet layout. The parameter wins and is remembered for the session; storage may be blocked. */
export function sheetLayoutRequested(search: string, store: Store | null): boolean {
  const asked = new URLSearchParams(search).get('layout');
  try {
    if (asked === 'sheet') { store?.setItem(SHEET_LAYOUT_KEY, 'sheet'); return true; }
    if (asked === 'tabs') { store?.removeItem(SHEET_LAYOUT_KEY); return false; }
    return store?.getItem(SHEET_LAYOUT_KEY) === 'sheet';
  } catch {
    return asked === 'sheet';
  }
}

export function sessionStore(): Store | null {
  try { return window.sessionStorage; } catch { return null; }
}
