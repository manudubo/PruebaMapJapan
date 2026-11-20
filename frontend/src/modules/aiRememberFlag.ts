/**
 * Build-time switch of the mobile AI planner (WP-17, docs/design/mobile-ux-v2/WP-17-ai-planner-mobile.md): the short
 * first step (key, trip description, number of days; the rest behind "More options") and the opt-in "Remember my key on
 * this device".
 *
 * VITE_FEATURE_AI_REMEMBER=false|0|off|no turns it off; unset or anything else means on. Off, the dialog is as it was
 * before this package: the provider, key, model and dates sit in the one "AI provider, key and dates" fold, the key lives
 * in this tab's memory only and nothing is written to the browser's storage (a key left by a build that had the switch on
 * is deleted the next time the dialog opens). Pure and dependency-free, like changeQueueFlag.ts. There is no runtime flag
 * service in this project (the app reads only build-time settings), so the switch is a rebuild of the frontend.
 */
export function isAiRememberEnabled(
  flag: string | undefined = import.meta.env['VITE_FEATURE_AI_REMEMBER'] as string | undefined,
): boolean {
  const f = (flag ?? '').trim().toLowerCase();
  return !(f === 'false' || f === '0' || f === 'off' || f === 'no');
}
