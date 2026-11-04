/**
 * DOM pieces of the staged "Plan with AI" dialog: the questions form, the route checkpoint and the live
 * per-stop view (pages/aiPlanner.ts holds the flow and the state). Everything that came from a model
 * reaches the page through textContent / value only. State is always a word, never colour alone.
 */

import type { Answers, Question } from '@/modules/ai/questions';
import { QUESTION_LIMITS } from '@/modules/ai/questions';
import type { Outline } from '@/modules/ai/outline';
import { MAX_ROUTE_NOTE_CHARS, MAX_STOP_NOTE_CHARS } from '@/modules/ai/outline';
import type { StopFailure, StopState, StopStatus } from '@/modules/ai/staged';
import { buildTech } from './aiPlannerTech';
import { el, field } from './aiPlannerView';

// ---------------------------------------------------------------------------
// Questions
// ---------------------------------------------------------------------------

export function buildQuestionsPane(): HTMLElement {
  return el(
    'section',
    { 'data-pane': 'questions', hidden: true },
    el('h2', { tabindex: '-1', 'data-heading': true, id: 'ai-questions-title' }, 'A few questions'),
    el(
      'p',
      { class: 'ai-hint', id: 'ai-questions-intro' },
      'Optional. Your answers help the AI plan a better trip. They are sent only to your AI provider, never to TravelMap. Skip any question you like.',
    ),
    el('p', { class: 'ai-hint', id: 'ai-questions-status', role: 'status', 'aria-live': 'polite' }),
    el(
      'form',
      { id: 'ai-questions-form', novalidate: true, 'aria-describedby': 'ai-questions-intro' },
      el('div', { id: 'ai-questions-fields' }),
      el(
        'div',
        { class: 'form-actions' },
        el('button', { type: 'button', class: 'btn btn-secondary', id: 'ai-q-skip' }, 'Skip questions'),
        el('button', { type: 'submit', class: 'btn btn-primary', id: 'ai-q-continue' }, 'Continue'),
      ),
    ),
  );
}

export function renderQuestions(container: HTMLElement, questions: readonly Question[]): void {
  container.replaceChildren(
    ...questions.map((q, qi) => {
      const base = `ai-q-${qi}`;
      if (q.type === 'text') {
        const area = el('textarea', { rows: '2', maxlength: String(QUESTION_LIMITS.answer), 'data-q': q.id });
        return field({ id: base, label: q.text, control: area });
      }
      const kind = q.type === 'single' ? 'radio' : 'checkbox';
      const fs = el('fieldset', { class: 'ai-q', 'data-q': q.id, 'data-type': q.type }, el('legend', {}, q.text));
      q.options.forEach((opt, oi) => {
        const id = `${base}-${oi}`;
        const input = el('input', { type: kind, id, name: base, value: opt });
        fs.append(el('div', { class: 'ai-q-option' }, input, el('label', { for: id }, opt)));
      });
      return fs;
    }),
  );
}

export function readAnswers(container: HTMLElement, questions: readonly Question[]): Answers {
  const out: Answers = {};
  const nodes = Array.from(container.querySelectorAll<HTMLElement>('[data-q]'));
  for (const q of questions) {
    const node = nodes.find((n) => n.dataset['q'] === q.id);
    if (!node) continue;
    if (q.type === 'text') {
      const v = (node as HTMLTextAreaElement).value.trim();
      if (v) out[q.id] = [v];
    } else {
      const picked = Array.from(node.querySelectorAll<HTMLInputElement>('input:checked')).map((i) => i.value);
      if (picked.length > 0) out[q.id] = picked;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Route checkpoint
// ---------------------------------------------------------------------------

export function buildRoutePane(): HTMLElement {
  const note = el('textarea', { rows: '2', maxlength: String(MAX_ROUTE_NOTE_CHARS), name: 'ai-route-note' });
  note.setAttribute('placeholder', 'e.g. I want 3 days in Kyoto and fewer in Osaka');
  return el(
    'section',
    { 'data-pane': 'route', hidden: true },
    el('h2', { tabindex: '-1', 'data-heading': true, id: 'ai-route-title' }, 'Check the route'),
    el('p', { class: 'ai-hint', id: 'ai-route-intro' }, 'This is the plan for where you stay and when. Change it now: once you continue, the AI drafts the days of each stop and the route is locked until it finishes.'),
    el('p', { id: 'ai-route-summary', class: 'ai-counts' }),
    el('ol', { id: 'ai-route-list', class: 'ai-route', 'aria-label': 'Route' }),
    field({ id: 'ai-route-note', label: 'Anything to change about the route? (optional)', control: note, hint: 'Sent to your AI provider only if you press Ask the AI to adjust the route.' }),
    el('p', { id: 'ai-route-status', class: 'ai-hint', role: 'status', 'aria-live': 'polite' }),
    el('p', { id: 'ai-route-adjust-hint', class: 'ai-hint' }),
    el('p', { class: 'field-error', id: 'ai-route-error', role: 'alert', hidden: true }),
    el(
      'div',
      { class: 'form-actions' },
      el('button', { type: 'button', class: 'btn btn-secondary', id: 'ai-route-back' }, 'Back to request'),
      el('button', { type: 'button', class: 'btn btn-secondary', id: 'ai-route-adjust' }, 'Ask the AI to adjust the route'),
      el('button', { type: 'button', class: 'btn btn-primary', id: 'ai-route-go' }, 'Looks good, draft the details'),
    ),
  );
}

export interface RouteHandlers {
  onRemove(index: number): void;
  /** Returns the reason the dates were refused, or null when they were accepted. */
  onDates(index: number, start: string, end: string): string | null;
  onNote(index: number, note: string): void;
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
      const dateChanged = (): void => {
        const msg = h.onDates(i, start.value, end.value);
        for (const [f, c] of [[startField, start], [endField, end]] as const) {
          const err = f.querySelector<HTMLElement>('.field-error')!;
          err.textContent = msg ?? '';
          err.toggleAttribute('hidden', !msg);
          if (msg) c.setAttribute('aria-invalid', 'true');
          else c.removeAttribute('aria-invalid');
        }
      };
      start.addEventListener('change', dateChanged);
      end.addEventListener('change', dateChanged);
      note.addEventListener('input', () => h.onNote(i, note.value));
      const remove = el('button', { type: 'button', class: 'btn btn-secondary ai-remove', 'aria-label': `Remove ${s.city_name} from the route` }, 'Remove');
      remove.addEventListener('click', () => h.onRemove(i));
      return el(
        'li',
        { class: 'ai-route-stop', 'data-stop': String(i) },
        el('div', { class: 'ai-dest-head' }, el('h3', {}, `${s.city_name}, ${s.country}`), remove),
        el('div', { class: 'form-row' }, startField, endField),
        field({ id: `ai-route-stopnote-${i}`, label: `Notes for ${s.city_name} (optional)`, control: note }),
      );
    }),
  );
}

// ---------------------------------------------------------------------------
// Live per-stop view
// ---------------------------------------------------------------------------

export function buildBuildingPane(): HTMLElement {
  return el(
    'section',
    { 'data-pane': 'building', hidden: true, 'aria-busy': 'true' },
    el('h2', { tabindex: '-1', 'data-heading': true, id: 'ai-build-title' }, 'Drafting your trip'),
    el('p', { id: 'ai-build-status', role: 'status', 'aria-live': 'polite' }),
    el('p', { id: 'ai-build-announce', class: 'sr-only', role: 'status', 'aria-live': 'polite' }),
    el('p', { class: 'ai-hint', id: 'ai-build-detail' }),
    el('progress', { id: 'ai-build-progress', max: '1', value: '0', 'aria-label': 'Stops drafted' }),
    el('p', { class: 'ai-hint', id: 'ai-build-lock' }, 'The route is locked while the stops are drafted. You can edit and remove places once the drafting has finished.'),
    el('ol', { id: 'ai-build-list', class: 'ai-route', 'aria-label': 'Stops' }),
    buildTech('ai-build'),
    el('p', { class: 'ai-hint', id: 'ai-build-elapsed' }, 'Elapsed: 0 seconds'),
    el(
      'div',
      { class: 'form-actions' },
      el('button', { type: 'button', class: 'btn btn-secondary', id: 'ai-build-cancel' }, 'Cancel'),
      el('button', { type: 'button', class: 'btn btn-primary', id: 'ai-build-use', hidden: true }, 'Use what I have'),
    ),
  );
}

export const STATUS_WORDS: Record<StopStatus, string> = {
  waiting: 'Waiting',
  drafting: 'Drafting',
  done: 'Done',
  failed: 'Failed - Retry this stop',
  skipped: 'Skipped',
};

export interface BuildHandlers {
  onRetry(index: number): void;
  onSkip(index: number): void;
}

export function renderBuildList(list: HTMLElement, stops: readonly StopState[], h: BuildHandlers): void {
  list.replaceChildren(
    ...stops.map((s) => {
      const retry = el('button', { type: 'button', class: 'btn btn-primary', 'data-act': 'retry', hidden: true, 'aria-label': `Retry this stop: ${s.stop.city_name}` }, 'Retry this stop');
      retry.addEventListener('click', () => h.onRetry(s.index));
      const skip = el('button', { type: 'button', class: 'btn btn-secondary', 'data-act': 'skip', hidden: true, 'aria-label': `Skip this stop: ${s.stop.city_name}` }, 'Skip this stop');
      skip.addEventListener('click', () => h.onSkip(s.index));
      return el(
        'li',
        { class: 'ai-route-stop', 'data-stop': String(s.index), tabindex: '-1' },
        el('div', { class: 'ai-dest-head' }, el('h3', {}, `${s.stop.city_name}, ${s.stop.country}`), el('span', { class: 'ai-dates' }, `${s.stop.start_date} to ${s.stop.end_date}`)),
        el('p', { class: 'ai-stop-status' }),
        el('p', { class: 'ai-stop-error', role: 'alert', hidden: true }),
        el('div', { class: 'form-actions' }, retry, skip),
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

export function updateBuildStop(list: HTMLElement, s: StopState, describe: (err: Error) => string = (e) => e.message): void {
  const li = list.querySelector<HTMLElement>(`li[data-stop="${s.index}"]`);
  if (!li) return;
  const part = s.status === 'drafting' && s.chunks.length > 1 ? ` (part ${Math.min(s.chunkDone + 1, s.chunks.length)} of ${s.chunks.length})` : '';
  li.querySelector('.ai-stop-status')!.textContent = `Status: ${STATUS_WORDS[s.status]}${part}`;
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
    ...(s.hotel ? [el('p', { class: 'ai-hotel' }, el('strong', {}, 'Hotel: '), s.hotel.name)] : []),
    ...s.days.map((d) =>
      el(
        'div',
        { class: 'ai-day' },
        el('h4', {}, d.label ? `${d.date}: ${d.label}` : d.date),
        d.activities.length > 0
          ? el('ul', { class: 'ai-acts' }, ...d.activities.map((a) => el('li', {}, a.time ? `${a.time} ` : '', a.name)))
          : el('p', { class: 'ai-empty' }, 'No activities planned.'),
      ),
    ),
  );
}
