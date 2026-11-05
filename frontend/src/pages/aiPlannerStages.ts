/**
 * DOM pieces of the staged "Plan with AI" dialog after the questions: the route timeline and the calm
 * per-stop drafting list (pages/aiPlanner.ts holds the flow and the state; aiPlannerCards.ts the
 * question cards). Everything that came from a model reaches the page through textContent / value only.
 * State is always a word, never colour alone.
 */

import type { Outline } from '@/modules/ai/outline';
import { MAX_ROUTE_NOTE_CHARS, MAX_STOP_NOTE_CHARS } from '@/modules/ai/outline';
import type { StopFailure, StopState, StopStatus } from '@/modules/ai/staged';
import { daysBetween } from '@/modules/dates';
import { buildTech } from './aiPlannerTech';
import { el, field } from './aiPlannerView';

// ---------------------------------------------------------------------------
// Route checkpoint: a vertical timeline of stop cards
// ---------------------------------------------------------------------------

export function buildRoutePane(): HTMLElement {
  const note = el('textarea', { rows: '2', maxlength: String(MAX_ROUTE_NOTE_CHARS), name: 'ai-route-note' });
  note.setAttribute('placeholder', 'e.g. I want 3 days in Kyoto and fewer in Osaka');
  return el(
    'section',
    { 'data-pane': 'route', hidden: true },
    el('h2', { tabindex: '-1', 'data-heading': true, id: 'ai-route-title', class: 'ai-question' }, 'Check the route'),
    el('p', { id: 'ai-route-summary', class: 'ai-hint' }),
    el('ol', { id: 'ai-route-list', class: 'ai-route ai-timeline', 'aria-label': 'Route' }),
    el(
      'details',
      { class: 'ai-adjust', id: 'ai-route-adjust-box' },
      el('summary', {}, 'Adjust'),
      field({ id: 'ai-route-note', label: 'Anything to change about the route?', control: note, hint: 'Sent to your AI provider only if you press Ask the AI to adjust the route.' }),
      el('p', { id: 'ai-route-adjust-hint', class: 'ai-hint' }),
      el('div', { class: 'form-actions' }, el('button', { type: 'button', class: 'btn btn-secondary', id: 'ai-route-adjust' }, 'Ask the AI to adjust the route')),
    ),
    el('p', { id: 'ai-route-status', class: 'sr-only', role: 'status', 'aria-live': 'polite' }),
    el('p', { class: 'field-error', id: 'ai-route-error', role: 'alert', hidden: true }),
    el(
      'div',
      { class: 'form-actions ai-actions' },
      el('button', { type: 'button', class: 'btn btn-secondary', id: 'ai-route-back' }, 'Back'),
      el('button', { type: 'button', class: 'btn btn-primary', id: 'ai-route-go' }, 'Looks good'),
    ),
  );
}

export interface RouteHandlers {
  onRemove(index: number): void;
  /** Returns the reason the dates were refused, or null when they were accepted. */
  onDates(index: number, start: string, end: string): string | null;
  onNote(index: number, note: string): void;
}

/** "2026-04-01 to 2026-04-04 - 3 nights". */
export function stopDatesText(start: string, end: string): string {
  const n = daysBetween(start, end);
  const nights = n === null || n < 0 ? '' : n === 0 ? ' - day trip' : ` - ${n} ${n === 1 ? 'night' : 'nights'}`;
  return `${start} to ${end}${nights}`;
}

export function renderRoute(list: HTMLElement, outline: Outline, h: RouteHandlers): void {
  list.replaceChildren(
    ...outline.stops.map((s, i) => {
      const start = el('input', { type: 'date' });
      start.value = s.start_date;
      const end = el('input', { type: 'date' });
      end.value = s.end_date;
      const note = el('input', { type: 'text', maxlength: String(MAX_STOP_NOTE_CHARS), autocomplete: 'off' });
      note.value = s.note ?? '';
      const startField = field({ id: `ai-route-start-${i}`, label: `First day in ${s.city_name}`, control: start });
      const endField = field({ id: `ai-route-end-${i}`, label: `Last day in ${s.city_name}`, control: end });
      const dates = el('p', { class: 'ai-stop-dates' }, stopDatesText(s.start_date, s.end_date));
      const dateChanged = (): void => {
        const msg = h.onDates(i, start.value, end.value);
        for (const [f, c] of [[startField, start], [endField, end]] as const) {
          const err = f.querySelector<HTMLElement>('.field-error')!;
          err.textContent = msg ?? '';
          err.toggleAttribute('hidden', !msg);
          if (msg) c.setAttribute('aria-invalid', 'true');
          else c.removeAttribute('aria-invalid');
        }
        if (!msg) dates.textContent = stopDatesText(start.value, end.value);
      };
      start.addEventListener('change', dateChanged);
      end.addEventListener('change', dateChanged);
      note.addEventListener('input', () => h.onNote(i, note.value));
      const remove = el('button', { type: 'button', class: 'btn-link ai-remove', 'aria-label': `Remove ${s.city_name} from the route` }, 'Remove');
      remove.addEventListener('click', () => h.onRemove(i));
      return el(
        'li',
        { class: 'ai-route-stop ai-stop-card', 'data-stop': String(i) },
        el('div', { class: 'ai-stop-line' }, el('div', { class: 'ai-stop-main' }, el('h3', {}, `${s.city_name}, ${s.country}`), dates), remove),
        el(
          'details',
          { class: 'ai-edit' },
          el('summary', {}, el('span', {}, 'Edit dates'), el('span', { class: 'sr-only' }, ` for ${s.city_name}`)),
          el('div', { class: 'form-row' }, startField, endField),
          field({ id: `ai-route-stopnote-${i}`, label: `Notes for ${s.city_name} (optional)`, control: note }),
        ),
      );
    }),
  );
}

// ---------------------------------------------------------------------------
// Drafting: a calm list of stops
// ---------------------------------------------------------------------------

export function buildBuildingPane(): HTMLElement {
  return el(
    'section',
    { 'data-pane': 'building', hidden: true, 'aria-busy': 'true' },
    el('h2', { tabindex: '-1', 'data-heading': true, id: 'ai-build-title', class: 'ai-question' }, 'Drafting your trip'),
    el('p', { id: 'ai-build-status', class: 'ai-hint', role: 'status', 'aria-live': 'polite' }),
    el('p', { id: 'ai-build-announce', class: 'sr-only', role: 'status', 'aria-live': 'polite' }),
    el('p', { class: 'ai-hint', id: 'ai-build-detail' }),
    el('progress', { id: 'ai-build-progress', max: '1', value: '0', 'aria-label': 'Stops drafted' }),
    el('ol', { id: 'ai-build-list', class: 'ai-route ai-timeline', 'aria-label': 'Stops' }),
    buildTech('ai-build'),
    el(
      'div',
      { class: 'form-actions ai-actions' },
      el('button', { type: 'button', class: 'btn btn-secondary', id: 'ai-build-cancel' }, 'Cancel'),
      el('button', { type: 'button', class: 'btn btn-primary', id: 'ai-build-use', hidden: true }, 'Use what I have'),
    ),
  );
}

export const STATUS_WORDS: Record<StopStatus, string> = {
  waiting: 'Waiting',
  drafting: 'Drafting',
  done: 'Done',
  failed: 'Needs a decision',
  skipped: 'Skipped',
};

export interface BuildHandlers {
  onRetry(index: number): void;
  onSkip(index: number): void;
}

export function renderBuildList(list: HTMLElement, stops: readonly StopState[], h: BuildHandlers): void {
  list.replaceChildren(
    ...stops.map((s) => {
      const retry = el('button', { type: 'button', class: 'btn btn-primary btn-small', 'data-act': 'retry', hidden: true, 'aria-label': `Retry this stop: ${s.stop.city_name}` }, 'Retry this stop');
      retry.addEventListener('click', () => h.onRetry(s.index));
      const skip = el('button', { type: 'button', class: 'btn btn-secondary btn-small', 'data-act': 'skip', hidden: true, 'aria-label': `Skip this stop: ${s.stop.city_name}` }, 'Skip this stop');
      skip.addEventListener('click', () => h.onSkip(s.index));
      return el(
        'li',
        { class: 'ai-route-stop ai-stop-card', 'data-stop': String(s.index), tabindex: '-1' },
        el(
          'div',
          { class: 'ai-stop-line' },
          el('div', { class: 'ai-stop-main' }, el('h3', {}, `${s.stop.city_name}, ${s.stop.country}`), el('p', { class: 'ai-stop-dates' }, stopDatesText(s.stop.start_date, s.stop.end_date))),
          el('span', { class: 'ai-stop-status ai-tag' }),
        ),
        el('div', { class: 'ai-skeletons', 'aria-hidden': 'true', hidden: true }, el('span', { class: 'ai-skeleton' }), el('span', { class: 'ai-skeleton ai-skeleton-short' })),
        el('p', { class: 'ai-stop-error', role: 'alert', hidden: true }),
        el('div', { class: 'ai-actions-inline' }, retry, skip),
        el('div', { class: 'ai-stop-days' }),
      );
    }),
  );
  stops.forEach((s) => updateBuildStop(list, s));
}

/** Plain-words reason for a failed stop; the caller supplies the provider error wording. */
export function failureText(f: StopFailure | null, describe: (err: Error) => string): string {
  if (!f) return '';
  if (f.kind === 'provider') return describe(f.error);
  return `The answer was not a usable plan for this stop: ${f.errors.slice(0, 3).join(' ')}`;
}

function summaryText(s: StopState): string {
  const places = s.days.reduce((n, d) => n + d.activities.length, 0);
  return `${s.days.length} ${s.days.length === 1 ? 'day' : 'days'}, ${places} ${places === 1 ? 'place' : 'places'}`;
}

/** Compact rows: time and name; the tip sits behind a disclosure. */
function dayBlock(d: StopState['days'][number]): HTMLElement {
  return el(
    'div',
    { class: 'ai-day' },
    el('h4', {}, d.label ? `${d.date}: ${d.label}` : d.date),
    d.activities.length > 0
      ? el(
          'ul',
          { class: 'ai-rows' },
          ...d.activities.map((a) =>
            el(
              'li',
              { class: 'ai-row' },
              el('span', { class: 'ai-time' }, a.time ?? ''),
              a.notes
                ? el('details', { class: 'ai-row-notes' }, el('summary', {}, a.name), el('p', { class: 'ai-notes' }, a.notes))
                : el('span', { class: 'ai-row-name' }, a.name),
            ),
          ),
        )
      : el('p', { class: 'ai-empty' }, 'No activities planned.'),
  );
}

export function updateBuildStop(list: HTMLElement, s: StopState, describe: (err: Error) => string = (e) => e.message): void {
  const li = list.querySelector<HTMLElement>(`li[data-stop="${s.index}"]`);
  if (!li) return;
  const part = s.status === 'drafting' && s.chunks.length > 1 ? ` (part ${Math.min(s.chunkDone + 1, s.chunks.length)} of ${s.chunks.length})` : '';
  li.dataset['status'] = s.status;
  li.querySelector('.ai-stop-status')!.textContent = `${STATUS_WORDS[s.status]}${part}`;
  li.querySelector<HTMLElement>('.ai-skeletons')!.toggleAttribute('hidden', s.status !== 'drafting' && s.status !== 'waiting');
  const err = li.querySelector<HTMLElement>('.ai-stop-error')!;
  const text = s.status === 'failed' ? failureText(s.failure, describe) : '';
  err.textContent = text;
  err.toggleAttribute('hidden', text === '');
  li.querySelector<HTMLElement>('[data-act="retry"]')!.toggleAttribute('hidden', s.status !== 'failed');
  li.querySelector<HTMLElement>('[data-act="skip"]')!.toggleAttribute('hidden', s.status !== 'failed');
  const days = li.querySelector<HTMLElement>('.ai-stop-days')!;
  if (s.status !== 'done') {
    days.replaceChildren();
    return;
  }
  days.replaceChildren(
    el('p', { class: 'ai-stop-summary' }, summaryText(s)),
    ...(s.hotel ? [el('p', { class: 'ai-hotel' }, el('strong', {}, 'Hotel: '), s.hotel.name)] : []),
    el('details', { class: 'ai-expand' }, el('summary', {}, el('span', {}, 'Show days'), el('span', { class: 'sr-only' }, ` for ${s.stop.city_name}`)), ...s.days.map(dayBlock)),
  );
}
