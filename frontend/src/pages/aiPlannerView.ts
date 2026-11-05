/**
 * DOM pieces of the "Plan with AI" dialog (pages/aiPlanner.ts holds the state and the flow).
 *
 * Every string that came from a model reaches the page through `textContent` / `value` / `setAttribute`
 * only, never through innerHTML or insertAdjacentHTML (docs/design/AI-ITINERARY-BYOK.md, section 8,
 * rule 1). tests/ai-planner.test.ts feeds markup through the whole flow and asserts no element results.
 *
 * Square corners and no emojis. State is never carried by colour alone: every tag is a word.
 */

import { googleMapsPlaceUrl } from '@/modules/mapsLink';
import type { DraftActivity, DraftDestination, DraftWarning, TripDraft } from '@/modules/ai/draft';
import { draftCounts } from '@/modules/ai/draft';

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
  const b = el('button', { type: 'button', class: 'btn btn-secondary ai-remove', 'aria-label': `Remove ${label}` }, 'Remove');
  b.addEventListener('click', onClick);
  return b;
}

function activityRow(dest: DraftDestination, act: DraftActivity, di: number, yi: number, ai: number, h: PreviewHandlers): HTMLElement {
  const nameId = `ai-act-${di}-${yi}-${ai}`;
  const name = el('input', { type: 'text', maxlength: '255', 'data-act': `${di}.${yi}.${ai}`, 'aria-label': 'Activity name' });
  name.id = nameId;
  name.value = act.name;

  const url = googleMapsPlaceUrl({ name: act.name, city: dest.city_name, country: dest.country, lat: act.lat, lng: act.lng });
  const check = url
    ? el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', class: 'ai-check' }, 'Check on Google Maps')
    : null;

  return el(
    'li',
    { class: 'ai-act' },
    el(
      'div',
      { class: 'ai-act-main' },
      act.time ? el('span', { class: 'ai-time' }, act.time) : null,
      name,
      tag('Unverified'),
      act.lat === null || act.lng === null ? tag('No location') : null,
      act.is_optional ? tag('Optional') : null,
    ),
    act.notes ? el('p', { class: 'ai-notes' }, act.notes) : null,
    el('div', { class: 'ai-act-actions' }, check, removeButton(act.name, () => h.onRemoveActivity(di, yi, ai))),
  );
}

/** The editable preview of a draft. Edits to text fields are applied to `draft` by the caller's input listeners. */
export function renderPreview(draft: TripDraft, warnings: readonly DraftWarning[], h: PreviewHandlers): DocumentFragment {
  const frag = document.createDocumentFragment();
  const c = draftCounts(draft);

  const nameInput = el('input', { type: 'text', maxlength: '255', 'data-trip': 'name', class: 'ai-name-input' });
  nameInput.value = draft.name;
  const descInput = el('textarea', { rows: '2', 'data-trip': 'description' });
  descInput.value = draft.description ?? '';

  const stops = el('ul', { class: 'ai-summary-stops' });
  for (const d of draft.destinations) {
    const dates = d.start_date ? `${d.start_date}${d.end_date && d.end_date !== d.start_date ? ` to ${d.end_date}` : ''}` : 'no dates';
    stops.append(el('li', {}, el('strong', {}, `${d.city_name}, ${d.country}`), el('span', { class: 'ai-dates' }, dates), d.hotel ? el('span', { class: 'ai-hotel-line' }, `Hotel: ${d.hotel.name}`) : null));
  }
  frag.append(
    el(
      'div',
      { class: 'ai-summary' },
      field({ id: 'ai-trip-name', label: 'Trip name', control: nameInput }),
      el(
        'p',
        { class: 'ai-counts', id: 'ai-counts', role: 'status' },
        `${c.destinations} ${c.destinations === 1 ? 'destination' : 'destinations'}, ${c.days} ${c.days === 1 ? 'day' : 'days'}, ${c.activities} ${c.activities === 1 ? 'activity' : 'activities'}. ` +
          `${draft.start_date ?? ''} to ${draft.end_date ?? ''}.`,
      ),
      stops,
      el('p', { class: 'ai-disclaimer' }, 'Drafted by an AI model. Places can be wrong or closed. Every place is marked Unverified: check it on Google Maps before you rely on it. Nothing is saved until you press Save and open editor.'),
    ),
  );

  const more = el('details', { class: 'ai-expand ai-review', id: 'ai-review-more' }, el('summary', {}, 'Review places'));
  more.append(field({ id: 'ai-trip-description', label: 'Description', control: descInput }));

  if (warnings.length > 0) {
    const list = el('ul', { class: 'ai-warnings' });
    for (const w of warnings.slice(0, 20)) list.append(el('li', {}, w.message));
    more.append(
      el(
        'section',
        { class: 'ai-warning-box', 'aria-labelledby': 'ai-warn-title' },
        el('h3', { id: 'ai-warn-title' }, `Checked automatically: ${warnings.length} ${warnings.length === 1 ? 'change' : 'changes'}`),
        list,
      ),
    );
  }
  frag.append(more);

  draft.destinations.forEach((dest, di) => {
    const dates = dest.start_date ? `${dest.start_date}${dest.end_date && dest.end_date !== dest.start_date ? ` to ${dest.end_date}` : ''}` : 'no dates';
    const section = el(
      'section',
      { class: 'ai-dest', 'aria-labelledby': `ai-dest-${di}-title` },
      el(
        'div',
        { class: 'ai-dest-head' },
        el('h3', { id: `ai-dest-${di}-title` }, `${dest.city_name}, ${dest.country}`),
        el('span', { class: 'ai-dates' }, dates),
        removeButton(`destination ${dest.city_name}`, () => h.onRemoveDestination(di)),
      ),
    );
    if (dest.hotel) {
      section.append(el('p', { class: 'ai-hotel' }, el('strong', {}, 'Hotel: '), dest.hotel.name, ' ', tag('Unverified')));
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
            el('h4', {}, day.label ? `${day.date}: ${day.label}` : day.date),
            removeButton(`day ${day.date} in ${dest.city_name}`, () => h.onRemoveDay(di, yi)),
          ),
          day.activities.length > 0 ? list : el('p', { class: 'ai-empty' }, 'No activities planned.'),
        ),
      );
    });
    more.append(section);
  });

  return frag;
}
