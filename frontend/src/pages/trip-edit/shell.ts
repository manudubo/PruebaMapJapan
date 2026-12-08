/**
 * The editor's first paint (walkthrough finding 2). Before the trip exists or has arrived, the page shows what is already known:
 * the trip name in the heading, its dates, and the route as static grey blocks (no animation, square corners). When the editor
 * mounts, `removeEditorShell` takes it away and the real plan is drawn in its place.
 */
import { t } from '@/i18n';
import { datesLine } from './pendingCreate';

export interface ShellTrip { name: string; start_date: string | null; end_date: string | null }

export interface EditorShell {
  /** Where a one-line status ("Creating your trip") can go. */
  statusHost: HTMLElement;
}

function el(tag: string, className: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

/** Fill the heading, the dates and the route skeleton. Safe to call twice (the second call updates the name and dates). */
export function paintEditorShell(trip: ShellTrip | null): EditorShell | null {
  const workspace = document.getElementById('te-workspace');
  const view = document.getElementById('te-view');
  if (!workspace || !view) return null;
  if (trip) {
    const heading = document.getElementById('trip-name-heading');
    if (heading) heading.textContent = trip.name;
    document.title = t('editor.docTitle', { name: trip.name });
  }
  let shell = view.querySelector<HTMLElement>('.te-shell');
  if (!shell) {
    shell = el('div', 'te-shell');
    shell.id = 'te-shell';
    shell.append(el('div', 'te-shell-status'), el('p', 'te-shell-dates'));
    const rows = el('div', 'te-shell-rows');
    rows.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 3; i += 1) rows.append(el('span', 'te-shell-row skeleton'));
    shell.append(rows);
    view.prepend(shell);
  }
  const dates = shell.querySelector<HTMLElement>('.te-shell-dates')!;
  const line = trip ? datesLine({ name: trip.name, description: null, start_date: trip.start_date, end_date: trip.end_date }) : '';
  dates.textContent = line;
  dates.hidden = line === '';
  workspace.dataset['shell'] = '1';
  workspace.removeAttribute('hidden');
  return { statusHost: shell.querySelector<HTMLElement>('.te-shell-status')! };
}

export function removeEditorShell(): void {
  document.getElementById('te-shell')?.remove();
  document.getElementById('te-workspace')?.removeAttribute('data-shell');
}

export function hideEditorShell(): void {
  removeEditorShell();
  document.getElementById('te-workspace')?.setAttribute('hidden', '');
}
