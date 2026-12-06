/**
 * Build-time switch of the in-document handoff from the trip page to the editor (modules/appRouter.ts,
 * docs/design/FEWER-DOCUMENTS-SESSION-CHECKS.md): opening the editor from the trip page swaps the page inside the same
 * document, so the Keycloak session check does not run a second time.
 *
 * Opt-in: VITE_FEATURE_INDOC_HANDOFF=true|1|on|yes turns it on; unset or anything else means off, and then every link
 * is the normal full navigation it always was. Pure and dependency-free, like changeQueueFlag.ts.
 */
export function isInDocHandoffEnabled(
  flag: string | undefined = import.meta.env.VITE_FEATURE_INDOC_HANDOFF as string | undefined,
): boolean {
  const f = (flag ?? '').trim().toLowerCase();
  return f === 'true' || f === '1' || f === 'on' || f === 'yes';
}
