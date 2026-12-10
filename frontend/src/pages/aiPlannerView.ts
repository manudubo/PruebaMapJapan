/**
 * DOM pieces of the "Plan with AI" dialog (pages/aiPlanner.ts holds the state and the flow).
 *
 * Every string that came from a model reaches the page through `textContent` / `value` / `setAttribute`
 * only, never through innerHTML or insertAdjacentHTML (docs/design/AI-ITINERARY-BYOK.md, section 8,
 * rule 1). tests/ai-planner.test.ts feeds markup through the whole flow and asserts no element results.
 *
 * Square corners and no emojis. State is never carried by colour alone: every tag is a word.
 */

import { formatDay, plural, t } from '@/i18n';
import { formatRange } from '@/modules/tripView';
import { googleMapsPlaceUrl } from '@/modules/mapsLink';
import type { DraftActivity, DraftDestination, DraftWarning, TripDraft } from '@/modules/ai/draft';
import { draftCounts, tidyLabel } from '@/modules/ai/draft';

type Attrs = Record<string, string | boolean | undefined>;

/** Small element factory; text children are always text nodes. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: Array<Node | string | null | undefined>
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k === 'class') node.className = String(v);
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) {
    if (c === null || c === undefined) continue;
    node.append(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return node;
}

export interface FieldSpec {
  id: string;
  label: string;
  control: HTMLElement;
  hint?: string;
}

/** Label + control + hint + error slot, wired with for/aria-describedby. */
export function field(spec: FieldSpec): HTMLElement {
  const hintId = `${spec.id}-hint`;
  const errId = `${spec.id}-error`;
  spec.control.id = spec.id;
  const describedBy = [spec.hint ? hintId : '', errId].filter(Boolean).join(' ');
  spec.control.setAttribute('aria-describedby', describedBy);
  return el(
    'div',
    { class: 'form-group' },
    el('label', { for: spec.id }, spec.label),
    spec.control,
    spec.hint ? el('p', { class: 'ai-hint', id: hintId }, spec.hint) : null,
    el('p', { class: 'field-error', id: errId, role: 'alert', hidden: true }),
  );
}

export function setFieldError(id: string, message: string | null): void {
  const err = document.getElementById(`${id}-error`);
  const control = document.getElementById(id);
  if (err) {
    err.textContent = message ?? '';
    if (message) err.removeAttribute('hidden');
    else err.setAttribute('hidden', '');
  }
  if (control) {
    if (message) control.setAttribute('aria-invalid', 'true');
    else control.removeAttribute('aria-invalid');
  }
}

// ---------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------

export interface PreviewHandlers {
  onRemoveDestination(di: number): void;
  onRemoveDay(di: number, yi: number): void;
  onRemoveActivity(di: number, yi: number, ai: number): void;
}

function tag(text: string, extra = ''): HTMLElement {
  return el('span', { class: `ai-tag${extra ? ` ${extra}` : ''}` }, text);
}

function removeButton(label: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', { type: 'button', class: 'btn btn-secondary ai-remove', 'aria-label': t('ai.review.removeLabel', { what: label }) }, t('ai.review.remove'));
  b.addEventListener('click', onClick);
  return b;
}

function activityRow(dest: DraftDestination, act: DraftActivity, di: number, yi: number, ai: number, h: PreviewHandlers): HTMLElement {
  const nameId = `ai-act-${di}-${yi}-${ai}`;
  const name = el('input', { type: 'text', maxlength: '255', 'data-act': `${di}.${yi}.${ai}`, 'aria-label': t('ai.review.activityName') });
  name.id = nameId;
  name.value = act.name;

  const url = googleMapsPlaceUrl({ name: act.name, city: dest.city_name, country: dest.country, lat: act.lat, lng: act.lng });
  const check = url
    ? el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', class: 'ai-check' }, t('ai.hotel.checkMaps'))
    : null;

  return el(
    'li',
    { class: 'ai-act' },
    el(
      'div',
      { class: 'ai-act-main' },
      act.time ? el('span', { class: 'ai-time' }, act.time) : null,
      name,
      tag(t('ai.review.unverified')),
      act.lat === null || act.lng === null ? tag(t('ai.review.noLocation')) : null,
      act.is_optional ? tag(t('ai.review.optional')) : null,
    ),
    act.notes ? el('p', { class: 'ai-notes' }, act.notes) : null,
    el('div', { class: 'ai-act-actions' }, check, removeButton(act.name, () => h.onRemoveActivity(di, yi, ai))),
  );
}

/** A range in the app's date format, a single date, or "no dates". */
function datesText(start: string | null, end: string | null): string {
  if (!start) return t('ai.review.noDates');
  return formatRange(start, end) || start;
}

/**
 * Heading of a day: "Sat, 4 Apr: Old town" in the page language. A model label can end in a separator it left dangling
 * ("Old town -"); the separators at its edges are dropped so nothing hangs at the end of a line.
 */
export function dayHeading(date: string, label: string | null | undefined): string {
  const when = formatDay(date, { weekday: 'short', day: 'numeric', month: 'short' }) || date;
  const clean = tidyLabel(label ?? '');
  return clean ? t('ai.review.dayHead', { date: when, label: clean }) : when;
}

/** The editable preview of a draft. Edits to text fields are applied to `draft` by the caller's input listeners. */
export function renderPreview(draft: TripDraft, warnings: readonly DraftWarning[], h: PreviewHandlers): DocumentFragment {
  const frag = document.createDocumentFragment();
  const c = draftCounts(draft);

  const nameInput = el('input', { type: 'text', maxlength: '255', enterkeyhint: 'done', autocomplete: 'off', 'data-trip': 'name', class: 'ai-name-input' });
  nameInput.value = draft.name;
  const descInput = el('textarea', { rows: '2', enterkeyhint: 'enter', autocapitalize: 'sentences', 'data-trip': 'description' });
  descInput.value = draft.description ?? '';

  const stops = el('ul', { class: 'ai-summary-stops' });
  for (const d of draft.destinations) {
    const dates = datesText(d.start_date, d.end_date);
    stops.append(el('li', {}, el('strong', {}, `${d.city_name}, ${d.country}`), el('span', { class: 'ai-dates' }, dates), d.hotel ? el('span', { class: 'ai-hotel-line' }, t('ai.review.hotelLine', { name: d.hotel.name })) : null));
  }
  frag.append(
    el(
      'div',
      { class: 'ai-summary' },
      field({ id: 'ai-trip-name', label: t('ai.review.tripName'), control: nameInput }),
      el(
        'p',
        { class: 'ai-counts', id: 'ai-counts', role: 'status' },
        t('ai.review.counts', {
          destinations: plural('ai.count.destinations', c.destinations),
          days: plural('common.days', c.days),
          activities: plural('ai.count.activities', c.activities),
        }),
        draft.start_date ? ` ${t('ai.review.countsRange', { range: formatRange(draft.start_date, draft.end_date) || draft.start_date })}` : '',
      ),
      stops,
      el('p', { class: 'ai-disclaimer' }, t('ai.review.disclaimer')),
    ),
  );

  const more = el('details', { class: 'ai-expand ai-review', id: 'ai-review-more' }, el('summary', {}, t('ai.review.places')));
  more.append(field({ id: 'ai-trip-description', label: t('ai.review.description'), control: descInput }));

  if (warnings.length > 0) {
    const list = el('ul', { class: 'ai-warnings' });
    for (const w of warnings.slice(0, 20)) list.append(el('li', {}, w.message));
    more.append(
      el(
        'section',
        { class: 'ai-warning-box', 'aria-labelledby': 'ai-warn-title' },
        el('h3', { id: 'ai-warn-title' }, t('ai.review.checked', { changes: plural('ai.count.changes', warnings.length) })),
        list,
      ),
    );
  }
  frag.append(more);

  draft.destinations.forEach((dest, di) => {
    const dates = datesText(dest.start_date, dest.end_date);
    const section = el(
      'section',
      { class: 'ai-dest', 'aria-labelledby': `ai-dest-${di}-title` },
      el(
        'div',
        { class: 'ai-dest-head' },
        el('h3', { id: `ai-dest-${di}-title` }, `${dest.city_name}, ${dest.country}`),
        el('span', { class: 'ai-dates' }, dates),
        removeButton(t('ai.review.destination', { city: dest.city_name }), () => h.onRemoveDestination(di)),
      ),
    );
    if (dest.hotel) {
      section.append(el('p', { class: 'ai-hotel' }, el('strong', {}, t('ai.review.hotel')), dest.hotel.name, ' ', tag(t('ai.review.unverified'))));
    }
    dest.days.forEach((day, yi) => {
      const list = el('ul', { class: 'ai-acts' });
      day.activities.forEach((act, ai) => list.append(activityRow(dest, act, di, yi, ai, h)));
      section.append(
        el(
          'div',
          { class: 'ai-day' },
          el(
            'div',
            { class: 'ai-day-head' },
            el('h4', {}, dayHeading(day.date, day.label)),
            removeButton(t('ai.review.day', { date: day.date, city: dest.city_name }), () => h.onRemoveDay(di, yi)),
          ),
          day.activities.length > 0 ? list : el('p', { class: 'ai-empty' }, t('ai.build.noActivities')),
        ),
      );
    });
    more.append(section);
  });

  return frag;
}
