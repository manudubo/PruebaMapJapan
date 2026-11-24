/**
 * Documents on the Today card (WP-19): ONE entry, "Documents (N)", only when this trip has documents on the phone. It opens a
 * sheet with the documents tagged for today first, then the rest. There is no Add button here: adding is done once, in the
 * Documents section at the end of the page.
 *
 * The entry joins the quick-action row of the change queue (WP-11) when that row is drawn, and makes its own row otherwise
 * (the queue is off, not loaded yet, or the viewer may not change the trip). The card removes every `.cq-tools` element
 * before it draws the extras again (todayNowCard.ts), so the entry carries that class and is never drawn twice.
 */
import '@/i18n/areas/tripDocs';
import '@/styles/trip-docs.css';
import { t } from '@/i18n';
import { openSheet } from '@/modules/sheet';
import type { TodayExtras, TodayOverlay } from '@/modules/todayExtras';
import type { DocsController } from './controller';
import type { DocMeta } from './store';
import { metaText } from './view';

const NO_OVERLAY: TodayOverlay = { waitingLabel: '', places: [], notes: {} };

/** The documents for the day first (same date), the others after them, each group in the order they were added. */
export function splitForDay(docs: readonly DocMeta[], today: string): { forToday: DocMeta[]; others: DocMeta[] } {
  return { forToday: docs.filter((d) => d.day === today), others: docs.filter((d) => d.day !== today) };
}

export interface TodayDocsDeps {
  controller: DocsController;
  /** Open one document; runs inside the tap that asked for it. `report` says in words why it could not be opened. */
  open(doc: DocMeta, opener: HTMLElement, report: (message: string) => void): void;
}

function list(docs: readonly DocMeta[], deps: TodayDocsDeps, report: (message: string) => void): HTMLElement {
  const ul = document.createElement('ul');
  ul.className = 'trip-docs-list';
  for (const doc of docs) {
    const li = document.createElement('li');
    li.className = 'trip-docs-row';
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'btn btn-secondary trip-docs-open';
    const label = document.createElement('span');
    label.className = 'trip-docs-label';
    label.textContent = doc.label;
    const meta = document.createElement('span');
    meta.className = 'trip-docs-meta';
    meta.textContent = metaText(doc);
    open.append(label, meta);
    open.addEventListener('click', () => { deps.open(doc, open, report); });
    li.append(open);
    ul.append(li);
  }
  return ul;
}

export function openTodaySheet(deps: TodayDocsDeps, today: string, opener: HTMLElement): void {
  const { forToday, others } = splitForDay(deps.controller.snapshot().docs, today);
  const body = document.createElement('div');
  body.className = 'td-today-body';
  const note = document.createElement('p');
  note.className = 'td-note';
  note.textContent = t('docs.privacy');
  const problem = document.createElement('p');
  problem.className = 'td-note td-problem';
  problem.setAttribute('role', 'alert');
  const report = (message: string): void => { problem.textContent = message; };
  body.append(note, problem);
  if (forToday.length > 0) {
    const h = document.createElement('h3');
    h.textContent = t('docs.today.forToday');
    body.append(h, list(forToday, deps, report));
  }
  if (others.length > 0) {
    if (forToday.length > 0) {
      const h = document.createElement('h3');
      h.textContent = t('docs.today.others');
      body.append(h);
    }
    body.append(list(others, deps, report));
  }
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'btn btn-secondary td-close';
  close.textContent = t('docs.viewer.close');
  const sheet = openSheet({ title: t('docs.today.title'), body, footer: close, opener, className: 'td-sheet', initialFocus: () => body.querySelector<HTMLElement>('button') ?? close });
  close.addEventListener('click', () => sheet.close());
}

/** The extras of the Today card with the Documents entry added to whatever `base` (the change queue) draws. */
export function withDocuments(base: TodayExtras | undefined, deps: TodayDocsDeps): TodayExtras | undefined {
  const count = deps.controller.snapshot().docs.length;
  if (count === 0) return base;
  return {
    overlay: (draw) => (base ? base.overlay(draw) : NO_OVERLAY),
    render(draw) {
      const node = base?.render(draw) ?? null;
      const n = deps.controller.snapshot().docs.length;
      if (n === 0) return node; // the last document was removed since this wrapper was made
      const group = node instanceof HTMLElement ? node : document.createElement('div');
      if (!(node instanceof HTMLElement)) group.className = 'cq-tools td-today';
      const entry = document.createElement('button');
      entry.type = 'button';
      entry.className = 'btn btn-secondary cq-tool td-today-entry';
      entry.dataset['cqTool'] = 'docs'; // the page puts focus back here when it redraws the card
      entry.textContent = t('docs.today.entry', { n });
      entry.addEventListener('click', () => { openTodaySheet(deps, draw.today, entry); });
      group.append(entry);
      return group;
    },
  };
}
