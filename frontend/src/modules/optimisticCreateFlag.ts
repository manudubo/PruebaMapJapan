/**
 * Build-time switch of the optimistic "Create trip" (V4-05, docs/design/ux-redesign-v4/V4-05-fluidity.md): the dashboard hands
 * the typed values to the editor and navigates at once; the editor creates the trip in the background and opens it, or shows a
 * designed error with Retry that keeps what was typed.
 *
 * VITE_FEATURE_OPTIMISTIC_CREATE=false|0|off|no turns it off; unset or anything else means on. Off, the dashboard waits for the
 * API and then navigates, as before. Pure and dependency-free, like addPlaceFlag.ts.
 */
export function isOptimisticCreateEnabled(
  flag: string | undefined = import.meta.env.VITE_FEATURE_OPTIMISTIC_CREATE as string | undefined,
): boolean {
  const f = (flag ?? '').trim().toLowerCase();
  return !(f === 'false' || f === '0' || f === 'off' || f === 'no');
}
