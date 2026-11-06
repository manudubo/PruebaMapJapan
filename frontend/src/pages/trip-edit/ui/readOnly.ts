/**
 * View-only mode of the editor (COLLAB-01): a Viewer can look at every step but not change the plan.
 *
 * The server refuses the writes anyway (403 insufficient_role); this makes that visible instead of
 * letting a person type into a field that will not save. Controls are DISABLED (not hidden), each points
 * at one visible sentence that says why (`aria-describedby`), so the state is never colour alone.
 */

import { t } from '@/i18n';
import { h } from './h';

export const READONLY_NOTE_ID = 'te-readonly-note';

/** Controls that only move around or reveal information stay usable. */
const KEEP = [
  '[data-allow-readonly]',
  '[data-role="toggle"]', // "Details" of a place: reading its notes is not editing
  '[data-role="more"]',
  '[data-role="open"]', // open a destination
  '#day-chips button',
  '#city-back',
  '#route-next',
  '#copy-link',
  '#pick-hint-cancel',
].join(',');

const CONTROLS = 'input, select, textarea, button';

export function readOnlyNote(text: string): HTMLElement {
  const lead = t('editor.readonly.lead');
  return h('div', { class: 'te-readonly-note', id: READONLY_NOTE_ID, attrs: { role: 'note' } },
    h('strong', { text: `${lead} ` }),
    h('span', { text: text.startsWith(lead) ? text.slice(lead.length).trimStart() : text }));
}

/** Disable every editing control under `root` and tie it to the note. Safe to call again on new content. */
export function lockControls(root: HTMLElement, noteId = READONLY_NOTE_ID): void {
  for (const el of root.querySelectorAll<HTMLElement>(CONTROLS)) {
    if (el.matches(KEEP) || el.closest(`#${noteId}`)) continue;
    if (el instanceof HTMLInputElement && el.readOnly) continue; // e.g. the public link box
    (el as HTMLInputElement | HTMLButtonElement).disabled = true;
    el.setAttribute('aria-describedby', noteId);
  }
}

/**
 * Show the note at the top of `host` and keep every control added later (a row, the details of a place)
 * locked too. Returns a function that stops watching.
 */
export function enforceReadOnly(host: HTMLElement, reason: string): () => void {
  host.prepend(readOnlyNote(reason));
  lockControls(host);
  const observer = new MutationObserver(() => lockControls(host));
  observer.observe(host, { childList: true, subtree: true });
  return () => observer.disconnect();
}
