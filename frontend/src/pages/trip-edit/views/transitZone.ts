/**
 * The "getting there" block under a stop in the route list (TRANSIT-01): the legs that leave this
 * stop, each an editable row, and a button that adds one towards the next stop.
 *
 * Built apart from routeView so that view only has to place it and refresh it. Rows are keyed and
 * reconciled, so typing, focus and the open "More details" survive an autosave or a re-render.
 */

import { locale as activeLocale, t as tr } from '@/i18n';
import type { EDest, ETransit } from '../model';
import type { LegErrors, TransitEditor } from '../transitEditor';
import { formatMoney, listCurrencies, moneyLocale, parseAmount } from '@/modules/money';
import { describeTransitName, legDateLabel, timeOfDay, TRANSIT_LIMITS, TRANSIT_MODES, type TransitField } from '@/modules/transits';
import { cleanText, isTempId } from '../model';
import type { BudgetPrefill } from '@/modules/budgetPrefill';
import { h, append, icon, announce, uid } from '../ui/h';
import { checkbox, field, type Field } from '../ui/fields';
import { byKey, reconcile } from '../ui/reconcile';
import { withFieldAttrs } from '@/modules/formAttrs';
import type { FieldKind } from '@/modules/formAttrs';
import { timeEntrySwitch, typedTimeField } from '@/modules/typedTime';

interface Row {
  fields: Record<TransitField, Field<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>>;
  title: HTMLElement;
  /** One line under the title: 'Thu 26 Feb, 09:30 - 11:10'. */
  summary: HTMLElement;
  /** The five-field form: closed (hidden) until Edit is pressed, so the legs do not bury the stops. */
  body: HTMLElement;
  toggle: HTMLButtonElement;
  /** Read-only derived days ('Fri 30 Jan, 10:30') under the time inputs. */
  departDate: HTMLElement;
  arriveDate: HTMLElement;
  nextDay: HTMLInputElement;
  /** Shown while a stop has no date, so there is no day to attach a time to. */
  note: HTMLElement;
  remove: HTMLButtonElement;
  /** A leg not saved yet (V4-04) offers Cancel in place of the trash button. */
  cancel: HTMLButtonElement;
  /** Owner only: the price of the leg (amount and currency), and the line that shows it next to the summary. */
  price: { amount: Field<HTMLInputElement>; currency: Field<HTMLSelectElement>; shown: HTMLElement; more: HTMLDetailsElement } | null;
}

export interface TransitZone {
  el: HTMLElement;
  /** Re-render for the current legs; `next` is the stop after this one (null for the last). */
  update(self: EDest, next: EDest | null): void;
}

const FIELD_ORDER: TransitField[] = ['mode', 'number', 'depart_at', 'arrive_at', 'carrier', 'from_place', 'to_place', 'reference_code', 'notes'];

/**
 * `showReference` is false for collaborators: the booking reference and the price are the owner's private data
 * (COLLAB-01; the price is budget data). `canEdit` false (viewer role) never re-derives and saves the legs' days.
 */
export function createTransitZone(
  editor: TransitEditor,
  showReference = true,
  canEdit = true,
  /** Owner only (the budget is the owner's data): present means each leg offers "Add to budget". */
  onAddToBudget?: (draft: BudgetPrefill) => void,
): TransitZone {
  const list = h('ul', { class: 'te-transit-list' });
  const addBtn = h('button', { type: 'button', class: 'btn btn-secondary te-transit-add' }, icon('plus', 16), h('span', { class: 'te-transit-add-text' }));
  const el = h('div', { class: 'te-transit-zone' }, list, addBtn);
  const rows = new WeakMap<HTMLElement, Row>();
  let current: { self: EDest; next: EDest | null } | null = null;

  function show(row: Row, errors: LegErrors): void {
    for (const name of FIELD_ORDER) row.fields[name].setError(errors[name] ?? null);
    row.price?.amount.setError(errors.price_amount ?? null);
    row.price?.currency.setError(errors.price_currency ?? null);
  }

  /** The leg's price when it is complete and valid, null otherwise. */
  function legPrice(leg: ETransit): { minor: number; currency: string } | null {
    if (leg.price_currency === '') return null;
    const parsed = parseAmount(editor.amountOf(leg), leg.price_currency, moneyLocale());
    return parsed.ok ? { minor: parsed.value, currency: leg.price_currency } : null;
  }

  /** "¥14,500" for a leg whose price is complete and valid, '' otherwise. */
  function priceText(leg: ETransit): string {
    const price = legPrice(leg);
    return price ? formatMoney(price.minor, price.currency, moneyLocale()) : '';
  }

  /** "Fri 30 Jan, 10:30" / "Fri 30 Jan, time not set" / "No date yet" for one end of a leg. */
  function dateText(day: string | null, stored: string): string {
    if (!day) return tr('editor.transit.noDate');
    return `${legDateLabel(day)}, ${timeOfDay(stored) || tr('editor.transit.noTime')}`;
  }

  /** The collapsed line: 'Thu 26 Feb, 09:30 - 11:10' (both days when the leg crosses midnight). */
  function summaryText(d: { depart: string | null; arrive: string | null }, leg: ETransit): string {
    if (!d.depart && !d.arrive) return tr('editor.transit.noDate');
    const from = timeOfDay(leg.depart_at);
    const to = timeOfDay(leg.arrive_at);
    if (d.depart && d.depart === d.arrive) {
      const day = legDateLabel(d.depart);
      // Say it once and humanly: never "no time to no time".
      if (!from && !to) return tr('editor.transit.dayNoTimes', { day });
      if (!from) return tr('editor.transit.dayArrivesOnly', { day, to });
      if (!to) return tr('editor.transit.dayDepartsOnly', { day, from });
      return tr('editor.transit.sameDay', { day, from, to });
    }
    return tr('editor.transit.range', { from: dateText(d.depart, leg.depart_at), to: dateText(d.arrive, leg.arrive_at) });
  }

  function build(leg: ETransit): HTMLElement {
    const key = leg._key;
    const onInput = (name: TransitField) => (e: Event): void => {
      const target = e.target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
      const result = name === 'depart_at' ? editor.setTimes(key, { depart: target.value })
        : name === 'arrive_at' ? editor.setTimes(key, { arrive: target.value })
        : editor.patch(key, { [name]: name === 'mode' ? target.value : cleanText(target.value) });
      const r = rows.get(li);
      const leg = editor.find(key);
      if (result && r && leg) {
        show(r, result.errors);
        syncTitle(r, key);
        syncDates(r, leg);
      }
    };
    const text = (name: TransitField, label: string, max: number, extra: Record<string, unknown> = {}, kind: FieldKind = 'title') => {
      const input = withFieldAttrs(h('input', { type: 'text', class: 'input', maxLength: max, name: `transit-${name}`, ...extra }), kind);
      input.addEventListener('input', onInput(name));
      return field(label, input);
    };

    const mode = h('select', { class: 'input', name: 'transit-mode' }, ...TRANSIT_MODES.map((m) => h('option', { value: m.value, text: m.label })));
    mode.addEventListener('change', onInput('mode'));
    // Only the time of day is typed: the day comes from the stops (shown read-only under the input).
    const depart = h('input', { type: 'time', class: 'input', name: 'transit-depart' });
    depart.addEventListener('input', onInput('depart_at'));
    const arrive = h('input', { type: 'time', class: 'input', name: 'transit-arrive' });
    arrive.addEventListener('input', onInput('arrive_at'));
    typedTimeField(depart); // WP-07: follow the "Type times" switch (one per open leg, under the times)
    typedTimeField(arrive);
    const departDate = h('p', { class: 'form-hint te-transit-date' });
    const arriveDate = h('p', { class: 'form-hint te-transit-date' });
    const next = checkbox(uid('tnext'), tr('editor.transit.nextDay'));
    next.input.name = 'transit-next-day';
    next.input.addEventListener('change', () => {
      const result = editor.setTimes(key, { nextDay: next.input.checked });
      const r = rows.get(li);
      const leg = editor.find(key);
      if (result && r && leg) { show(r, result.errors); syncDates(r, leg); }
    });
    const notes = withFieldAttrs(h('textarea', { class: 'input', rows: 2, maxLength: TRANSIT_LIMITS.notes, name: 'transit-notes' }), 'note');
    notes.addEventListener('input', onInput('notes'));

    const fields = {
      mode: field(tr('editor.transit.mode'), mode),
      number: text('number', tr('editor.transit.number'), TRANSIT_LIMITS.number, { placeholder: tr('editor.transit.numberPlaceholder') }, 'code'),
      depart_at: field(tr('editor.transit.departs'), depart),
      arrive_at: field(tr('editor.transit.arrives'), arrive),
      carrier: text('carrier', tr('editor.transit.carrier'), TRANSIT_LIMITS.carrier, { placeholder: tr('editor.transit.carrierPlaceholder'), autocomplete: 'off' }),
      from_place: text('from_place', tr('editor.transit.from'), TRANSIT_LIMITS.place, { autocomplete: 'off' }),
      to_place: text('to_place', tr('editor.transit.to'), TRANSIT_LIMITS.place, { autocomplete: 'off' }),
      // A booking reference is personal: no autofill, no spellcheck, never echoed into labels.
      reference_code: text('reference_code', tr('editor.transit.reference'), TRANSIT_LIMITS.reference, { spellcheck: false }, 'code'),
      notes: field(tr('editor.act.notes'), notes),
    } satisfies Record<TransitField, Field<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>>;

    const extra = h('div', { class: 'te-transit-extra' });
    const more = h('details', { class: 'te-transit-more' }, h('summary', { text: tr('editor.transit.moreDetails') }), extra);
    // The owner's price (budget data): an amount and its currency, optional, saved together.
    let price: Row['price'] = null;
    if (showReference) {
      const amount = h('input', { type: 'text', class: 'input', inputMode: 'decimal', autocomplete: 'off', name: 'transit-price', placeholder: '0' });
      amount.addEventListener('input', () => priceInput(key));
      const currency = h('select', { class: 'input', name: 'transit-price-currency' }, h('option', { value: '', text: tr('editor.budget.chooseCurrency') }),
        ...currencies().map((c) => h('option', { value: c.code, text: `${c.code} - ${c.name}` })));
      currency.addEventListener('change', () => priceInput(key));
      price = { amount: field(tr('editor.transit.price'), amount), currency: field(tr('editor.transit.priceCurrency'), currency), shown: h('span', { class: 'te-transit-price' }), more };
    }
    const title = h('strong', { class: 'te-transit-title', id: uid('ttl') });
    const summary = h('span', { class: 'te-transit-summary' });
    const body = h('div', { class: 'te-transit-body', id: uid('tbody'), hidden: true });
    const toggle = h('button', { type: 'button', class: 'btn btn-secondary te-transit-edit', text: tr('editor.transit.edit') });
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', body.id);
    toggle.setAttribute('aria-describedby', title.id);
    toggle.addEventListener('click', () => {
      const r = rows.get(li);
      if (!r) return;
      // Done on an unsaved leg saves it when it has content and removes it when it is empty.
      if (!r.body.hidden && editor.isDraft(key)) {
        const outcome = editor.finish(key);
        if (outcome === 'discarded') { announce(tr('editor.transit.discarded')); addBtn.focus(); return; }
        if (outcome === 'saved') announce(tr('editor.transit.saved'));
      }
      setOpen(r, r.body.hidden);
    });
    const cancel = h('button', { type: 'button', class: 'btn btn-secondary te-transit-cancel', text: tr('editor.transit.cancel'), hidden: true });
    cancel.setAttribute('aria-describedby', title.id);
    cancel.addEventListener('click', () => {
      editor.cancel(key);
      announce(tr('editor.transit.cancelled'));
      addBtn.focus();
    });
    const remove = h('button', { type: 'button', class: 'btn btn-danger btn-icon te-icon-btn', title: tr('editor.transit.removeTitle') }, icon('trash', 16));
    remove.addEventListener('click', () => {
      const leg = editor.find(key);
      editor.remove(key);
      announce(tr('editor.transit.removed', { name: leg ? describeTransitName(leg) : tr('editor.transit.fallbackName') }));
    });
    const note = h('p', { class: 'form-hint te-transit-warn', hidden: true, text: tr('editor.transit.setDates') });
    const budget = onAddToBudget
      ? h('button', { type: 'button', class: 'btn btn-secondary te-transit-budget', text: tr('editor.transit.addToBudget') })
      : null;
    budget?.setAttribute('aria-describedby', title.id);
    budget?.addEventListener('click', () => {
      const leg = editor.find(key);
      if (!leg) return;
      onAddToBudget!({
        kind: 'planned',
        category: 'transport',
        description: tr('editor.budget.fromLeg', { name: describeTransitName(leg), from: current?.self.city_name ?? '', to: editor.destName(leg.to_key) }),
        paid_on: editor.derivedDates(leg).depart,
        transit_id: isTempId(leg.id) ? null : Number(leg.id),
        price: legPrice(leg),
      });
    });
    fields.depart_at.el.append(departDate);
    fields.arrive_at.el.append(arriveDate);
    append(extra, [fields.carrier.el, fields.from_place.el, fields.to_place.el, showReference ? fields.reference_code.el : null,
      price ? h('div', { class: 'form-row te-transit-price-row' }, price.amount.el, price.currency.el) : null, fields.notes.el]);
    body.append(
      h('div', { class: 'te-transit-main' }, fields.mode.el, fields.number.el, fields.depart_at.el, fields.arrive_at.el, next.el, timeEntrySwitch()),
      note,
      ...(budget ? [budget] : []),
      more,
    );
    const li = h('li', { class: 'te-transit' },
      h('div', { class: 'te-transit-head' }, h('div', { class: 'te-transit-line' }, title, summary, price?.shown ?? null), toggle, cancel, remove),
      body,
    );
    rows.set(li, { fields, title, summary, body, toggle, departDate, arriveDate, nextDay: next.input, note, remove, cancel, price });
    return li;
  }

  /** The currencies of the price select, listed once per zone (about 160 names). */
  let currencyList: { code: string; name: string }[] | null = null;
  const currencies = () => (currencyList ??= listCurrencies(activeLocale()));

  /** The price inputs changed: hand both to the editor (saved together) and show what is wrong. */
  function priceInput(key: string): void {
    const li = byKey(list, key);
    const row = li && rows.get(li);
    const leg = editor.find(key);
    if (!row?.price || !leg) return;
    const result = editor.patch(key, { price_amount: row.price.amount.control.value.trim(), price_currency: row.price.currency.control.value });
    if (result) show(row, result.errors);
    row.price.shown.textContent = priceText(leg);
  }

  function setOpen(row: Row, open: boolean): void {
    row.body.hidden = !open;
    row.toggle.textContent = tr(open ? 'editor.transit.done' : 'editor.transit.edit');
    row.toggle.setAttribute('aria-expanded', String(open));
  }

  function syncTitle(row: Row, key: string): void {
    const leg = editor.find(key);
    if (!leg) return;
    const from = current?.self.city_name ?? '';
    const to = editor.destName(leg.to_key);
    row.title.textContent = tr('editor.transit.legTitle', { name: describeTransitName(leg), from, to });
    row.remove.setAttribute('aria-label', tr('editor.transit.removeLabel', { name: describeTransitName(leg), from, to }));
  }

  /** The read-only days, the overnight box and the time inputs' availability, from the stops. */
  function syncDates(row: Row, leg: ETransit): void {
    const d = editor.derivedDates(leg);
    row.departDate.textContent = dateText(d.depart, leg.depart_at);
    row.arriveDate.textContent = dateText(d.arrive, leg.arrive_at);
    row.summary.textContent = summaryText(d, leg);
    row.nextDay.checked = editor.isOvernight(leg);
    row.fields.depart_at.control.disabled = !d.depart;
    row.fields.arrive_at.control.disabled = !d.arrive;
    row.nextDay.disabled = !d.arrive;
    row.note.hidden = !!d.depart && !!d.arrive;
  }

  /** Put the model's values into the controls, except the one being typed in. */
  function sync(li: HTMLElement, leg: ETransit): void {
    const row = rows.get(li);
    if (!row) return;
    const active = document.activeElement;
    for (const name of FIELD_ORDER) {
      const control = row.fields[name].control;
      const value = name === 'depart_at' || name === 'arrive_at' ? timeOfDay(leg[name]) : leg[name];
      if (control !== active && control.value !== value) control.value = value;
    }
    syncTitle(row, leg._key);
    syncDates(row, leg);
    const draft = editor.isDraft(leg._key);
    row.cancel.hidden = !draft;
    row.remove.hidden = draft;
    if (draft) row.summary.textContent = tr('editor.transit.notSavedYet');
    if (row.price) {
      const { amount, currency, shown } = row.price;
      const stored = editor.amountOf(leg);
      if (amount.control !== active && amount.control.value !== stored) amount.control.value = stored;
      if (currency.control !== active && currency.control.value !== leg.price_currency) currency.control.value = leg.price_currency;
      shown.textContent = priceText(leg);
    }
    const errors = editor.check(leg).errors;
    show(row, errors);
    if (row.price && (errors.price_amount || errors.price_currency)) row.price.more.open = true;
    // A leg with a problem must not hide it behind the collapsed line.
    if (Object.keys(errors).length > 0 && row.body.hidden) setOpen(row, true);
  }

  addBtn.addEventListener('click', () => {
    if (!current?.next) return;
    const leg = editor.add(current.self._key, current.next._key);
    if (!leg) return;
    announce(tr('editor.transit.added', { from: current.self.city_name, to: current.next.city_name }));
    // A new leg is empty: show its form and start in it.
    const openNew = (): boolean => {
      const li = byKey(list, leg._key);
      const row = li && rows.get(li);
      if (!li || !row) return false;
      setOpen(row, true);
      li.querySelector<HTMLElement>('select, input')?.focus();
      return true;
    };
    if (!openNew()) requestAnimationFrame(openNew);
  });

  return {
    el,
    update(self, next) {
      current = { self, next };
      if (canEdit) editor.syncDates();
      const legs = editor.from(self._key);
      list.setAttribute('aria-label', tr('editor.transit.listLabel', { city: self.city_name }));
      reconcile(list, legs, (t) => t._key, build, sync, true);
      // reconcile only calls `update` for rows that already existed; fill the new ones too.
      legs.forEach((leg) => { const li = byKey(list, leg._key); if (li) sync(li, leg); });
      list.hidden = legs.length === 0;
      addBtn.hidden = !next;
      if (next) {
        const text = addBtn.querySelector('.te-transit-add-text')!;
        text.textContent = tr('editor.transit.addTo', { city: next.city_name });
      }
      el.hidden = legs.length === 0 && !next;
    },
  };
}
