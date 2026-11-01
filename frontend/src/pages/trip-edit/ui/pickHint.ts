import { t } from '@/i18n';
/** Wording for "drop a pin" that matches how the person is pointing (evaluated when shown, not at load). */
export function isCoarsePointer(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
}

export function pickHintText(coarse: boolean = isCoarsePointer()): string {
  return t(coarse ? 'editor.pick.coarse' : 'editor.pick.banner');
}
