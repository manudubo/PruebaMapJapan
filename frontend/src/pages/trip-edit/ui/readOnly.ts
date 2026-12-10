/**
 * View-only mode of the editor (COLLAB-01): a Viewer can look at every step but not change the plan.
 *
 * The server refuses the writes anyway (403 insufficient_role). What a Viewer cannot use is not shown (V4-01): action
 * buttons (add, delete, move, undo) and the move-to-day select are hidden. Fields stay as DISABLED values so the plan
 * can still be read, each pointing at the one visible sentence that says why (`aria-describedby`); the state is never
 * colour alone. Navigation and reading controls (KEEP) stay.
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
  '#trip-details-toggle', // open the trip card to read it
  '#te-back-route',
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

/** Controls that are an action, not a value: hidden for a Viewer instead of shown disabled. */
const ACTION = 'button, [data-role="move-day"]';

/** Hide the actions and disable the fields under `root`, and tie the fields to the note. Safe to call again on new content. */
export function lockControls(root: HTMLElement, noteId = READONLY_NOTE_ID): void {
  for (const el of root.querySelectorAll<HTMLElement>(CONTROLS)) {
    if (el.matches(KEEP) || el.closest(`#${noteId}`)) continue;
    if (el instanceof HTMLInputElement && el.readOnly) continue; // e.g. the public link box
    if (el.matches(ACTION)) { el.hidden = true; continue; }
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

/**
 * WP-16: what the signed-in person may do on a trip somebody else is on, in words. An Editor: "You can edit...", the
 * Owner of a shared trip: "Owner...". Null for a private trip of one person (no noise) and for a Viewer, whose note
 * above ("View only.") already says it.
 */
export function accessNote(trip: { role?: 'owner' | 'editor' | 'viewer'; shared_with_others?: boolean }): HTMLElement | null {
  const role = trip.role ?? 'owner';
  if (role === 'viewer') return null;
  if (role === 'owner' && !trip.shared_with_others) return null;
  return h('p', { class: 'te-access-note', id: 'te-access-note', attrs: { role: 'note' }, text: t(role === 'editor' ? 'editor.access.editor' : 'editor.access.owner') });
}
