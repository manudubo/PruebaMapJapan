/**
 * The "getting there" block under a stop in the route list (TRANSIT-01): the legs that leave this
 * stop, each an editable row, and a button that adds one towards the next stop.
 *
 * Built apart from routeView so that view only has to place it and refresh it. Rows are keyed and
 * reconciled, so typing, focus and the open "More details" survive an autosave or a re-render.
 */

import type { EDest, ETransit } from '../model';
import type { TransitEditor } from '../transitEditor';
import { describeTransitName, TRANSIT_LIMITS, TRANSIT_MODES, type TransitErrors, type TransitField } from '@/modules/transits';
import { cleanText } from '../model';
import { h, icon, announce } from '../ui/h';
import { field, type Field } from '../ui/fields';
import { byKey, reconcile } from '../ui/reconcile';

interface Row {
  fields: Record<TransitField, Field<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>>;
  title: HTMLElement;
  warn: HTMLElement;
  remove: HTMLButtonElement;
}

export interface TransitZone {
  el: HTMLElement;
  /** Re-render for the current legs; `next` is the stop after this one (null for the last). */
  update(self: EDest, next: EDest | null): void;
}

const FIELD_ORDER: TransitField[] = ['mode', 'number', 'depart_at', 'arrive_at', 'carrier', 'from_place', 'to_place', 'reference_code', 'notes'];

/** `showReference` is false for collaborators: the booking reference is the owner's private data (COLLAB-01). */
export function createTransitZone(editor: TransitEditor, showReference = true): TransitZone {
  const list = h('ul', { class: 'te-transit-list' });
  const addBtn = h('button', { type: 'button', class: 'btn btn-secondary te-transit-add' }, icon('plus', 16), h('span', { class: 'te-transit-add-text' }));
  const el = h('div', { class: 'te-transit-zone' }, list, addBtn);
  const rows = new WeakMap<HTMLElement, Row>();
  let current: { self: EDest; next: EDest | null } | null = null;

  function show(row: Row, errors: TransitErrors, warnings: TransitErrors): void {
    for (const name of FIELD_ORDER) row.fields[name].setError(errors[name] ?? null);
    const message = warnings.depart_at ?? warnings.arrive_at ?? '';
    row.warn.textContent = message ? `Check the dates: ${message.charAt(0).toLowerCase()}${message.slice(1)}` : '';
    row.warn.hidden = !message;
  }

  function build(leg: ETransit): HTMLElement {
    const key = leg._key;
    const onInput = (name: TransitField) => (e: Event): void => {
      const target = e.target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
      const value = name === 'mode' || name === 'depart_at' || name === 'arrive_at' ? target.value : cleanText(target.value);
      const result = editor.patch(key, { [name]: value });
      const r = rows.get(li);
      if (result && r) {
        show(r, result.errors, result.warnings);
        syncTitle(r, key);
      }
    };
    const text = (name: TransitField, label: string, max: number, extra: Record<string, unknown> = {}) => {
      const input = h('input', { type: 'text', class: 'input', maxLength: max, name: `transit-${name}`, ...extra });
      input.addEventListener('input', onInput(name));
      return field(label, input);
    };

    const mode = h('select', { class: 'input', name: 'transit-mode' }, ...TRANSIT_MODES.map((m) => h('option', { value: m.value, text: m.label })));
    mode.addEventListener('change', onInput('mode'));
    const depart = h('input', { type: 'datetime-local', class: 'input', name: 'transit-depart' });
    depart.addEventListener('input', onInput('depart_at'));
    const arrive = h('input', { type: 'datetime-local', class: 'input', name: 'transit-arrive' });
    arrive.addEventListener('input', onInput('arrive_at'));
    const notes = h('textarea', { class: 'input', rows: 2, maxLength: TRANSIT_LIMITS.notes, name: 'transit-notes' });
    notes.addEventListener('input', onInput('notes'));

    const fields = {
      mode: field('Transport', mode),
      number: text('number', 'Number', TRANSIT_LIMITS.number, { placeholder: 'e.g. Hikari 503 or JL 082', autocomplete: 'off' }),
      depart_at: field('Departs', depart),
      arrive_at: field('Arrives', arrive),
      carrier: text('carrier', 'Carrier', TRANSIT_LIMITS.carrier, { placeholder: 'e.g. JR Central', autocomplete: 'off' }),
      from_place: text('from_place', 'From (station or airport)', TRANSIT_LIMITS.place, { autocomplete: 'off' }),
      to_place: text('to_place', 'To (station or airport)', TRANSIT_LIMITS.place, { autocomplete: 'off' }),
      // A booking reference is personal: no autofill, no spellcheck, never echoed into labels.
      reference_code: text('reference_code', 'Booking reference', TRANSIT_LIMITS.reference, { autocomplete: 'off', spellcheck: false }),
      notes: field('Notes', notes),
    } satisfies Record<TransitField, Field<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>>;

    const title = h('strong', { class: 'te-transit-title' });
    const remove = h('button', { type: 'button', class: 'btn btn-danger btn-icon te-icon-btn', title: 'Remove this transport' }, icon('trash', 16));
    remove.addEventListener('click', () => {
      const leg = editor.find(key);
      editor.remove(key);
      announce(`Removed ${leg ? describeTransitName(leg) : 'transport'}. Undo is available.`);
    });
    const warn = h('p', { class: 'form-hint te-transit-warn', hidden: true, attrs: { role: 'status' } });
    const li = h('li', { class: 'te-transit' },
      h('div', { class: 'te-transit-head' }, title, remove),
      h('div', { class: 'te-transit-main' }, fields.mode.el, fields.number.el, fields.depart_at.el, fields.arrive_at.el),
      warn,
      h('details', { class: 'te-transit-more' },
        h('summary', { text: 'More details' }),
        h('div', { class: 'te-transit-extra' }, fields.carrier.el, fields.from_place.el, fields.to_place.el, showReference ? fields.reference_code.el : null, fields.notes.el),
      ),
    );
    rows.set(li, { fields, title, warn, remove });
    return li;
  }

  function syncTitle(row: Row, key: string): void {
    const leg = editor.find(key);
    if (!leg) return;
    const from = current?.self.city_name ?? '';
    const to = editor.destName(leg.to_key);
    row.title.textContent = `${describeTransitName(leg)}: ${from} to ${to}`;
    row.remove.setAttribute('aria-label', `Remove ${describeTransitName(leg)} from ${from} to ${to}`);
  }

  /** Put the model's values into the controls, except the one being typed in. */
  function sync(li: HTMLElement, leg: ETransit): void {
    const row = rows.get(li);
    if (!row) return;
    const active = document.activeElement;
    for (const name of FIELD_ORDER) {
      const control = row.fields[name].control;
      if (control !== active && control.value !== leg[name]) control.value = leg[name];
    }
    syncTitle(row, leg._key);
    const { errors, warnings } = editor.check(leg);
    show(row, errors, warnings);
  }

  addBtn.addEventListener('click', () => {
    if (!current?.next) return;
    const leg = editor.add(current.self._key, current.next._key);
    if (!leg) return;
    announce(`Added transport from ${current.self.city_name} to ${current.next.city_name}`);
    requestAnimationFrame(() => byKey(list, leg._key)?.querySelector<HTMLElement>('select, input')?.focus());
  });

  return {
    el,
    update(self, next) {
      current = { self, next };
      const legs = editor.from(self._key);
      list.setAttribute('aria-label', `Transport leaving ${self.city_name}`);
      reconcile(list, legs, (t) => t._key, build, sync);
      // reconcile only calls `update` for rows that already existed; fill the new ones too.
      legs.forEach((leg) => { const li = byKey(list, leg._key); if (li) sync(li, leg); });
      list.hidden = legs.length === 0;
      addBtn.hidden = !next;
      if (next) {
        const text = addBtn.querySelector('.te-transit-add-text')!;
        text.textContent = `Add transport to ${next.city_name}`;
      }
      el.hidden = legs.length === 0 && !next;
    },
  };
}
