/**
 * Step 2, part 1 — the route: search a place to add a destination, see the
 * numbered list (the same numbers and colours as the map), reorder, open one.
 */

import { cleanText, dayColor, isUndatedDestination, isValid, placeNameFromMapsUrl, routeStops, shortRange, suggestDestinationDates, validateNewDestinationDates, type EDest } from '../model';
import { daysBetween } from '@/modules/dates';
import { describeCountries, tripCountryCodes } from '@/modules/countries';
import type { Place } from '../model';
import { createPlaceBox } from '../ui/placeBox';
import { h, icon, announce } from '../ui/h';
import { reconcile, byKey } from '../ui/reconcile';
import { makeSortable } from '../ui/sortable';
import { createTransitZone, type TransitZone } from './transitZone';
import type { MountedView, ViewCtx } from './types';

function placesIn(dest: EDest): number {
  return dest.days.reduce((n, d) => n + d.activities.length, 0);
}

/** Length in nights of the latest-ending stop (the one the next stop follows); fallback: 3. */
function prevDurationNights(dests: EDest[]): number {
  let latest: EDest | null = null;
  for (const d of dests) {
    if (d.start_date && d.end_date && d.start_date <= d.end_date && (!latest || d.end_date > latest.end_date!)) latest = d;
  }
  const nights = latest ? daysBetween(latest.start_date!, latest.end_date!) : null;
  return nights && nights > 0 ? nights : 3;
}

type PendingPlace =
  | { kind: 'place'; place: Place }
  | { kind: 'link'; pt: { lat: number; lng: number }; url: string }
  | { kind: 'text'; text: string };

export function mountRouteView(ctx: ViewCtx): MountedView {
  const { store } = ctx;

  // --- U2: inline date sub-form state ---
  let pendingPlace: PendingPlace | null = null;

  const pendingCityEl = h('strong', { class: 'te-pending-city' });
  const startInput = h('input', {
    type: 'date', id: 'dest-add-start', class: 'input',
    attrs: { 'aria-label': 'Arrival date', name: 'dest-start' },
  });
  const endInput = h('input', {
    type: 'date', id: 'dest-add-end', class: 'input',
    attrs: { 'aria-label': 'Departure date', name: 'dest-end' },
  });
  const confirmBtn = h('button', { type: 'button', class: 'btn btn-primary', disabled: true }, 'Add to route');
  const cancelAddBtn = h('button', { type: 'button', class: 'btn btn-secondary' }, 'Cancel');

  // Inline, next to the fields: what is wrong with these dates, before anything is added.
  const dateError = h('p', { class: 'field-error', id: 'dest-add-error', hidden: true, attrs: { role: 'alert' } });
  startInput.setAttribute('aria-describedby', 'dest-add-error');
  endInput.setAttribute('aria-describedby', 'dest-add-error');

  const dateSubForm = h('div', { class: 'te-add-dates', hidden: true },
    h('p', { class: 'te-add-dates-title' }, 'Dates for ', pendingCityEl),
    h('div', { class: 'te-date-row' },
      h('label', { class: 'te-date-label', htmlFor: 'dest-add-start', text: 'Arrival' }),
      startInput,
      h('label', { class: 'te-date-label', htmlFor: 'dest-add-end', text: 'Departure' }),
      endInput,
    ),
    dateError,
    h('div', { class: 'te-date-actions' }, confirmBtn, cancelAddBtn),
  );

  /** Validate the typed dates against the trip and its stops; show the message and gate the confirm button. */
  function checkDates(): boolean {
    const errors = validateNewDestinationDates(
      (startInput as HTMLInputElement).value, (endInput as HTMLInputElement).value, store.trip, store.trip.destinations,
    );
    const ok = isValid(errors);
    // No nagging about an arrival that is still empty: the button just stays disabled.
    const message = !(startInput as HTMLInputElement).value ? '' : (errors.start_date ?? errors.end_date ?? '');
    dateError.textContent = message;
    dateError.hidden = !message;
    for (const [input, bad] of [[startInput, errors.start_date], [endInput, errors.end_date]] as const) {
      if (bad && message) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
    }
    (confirmBtn as HTMLButtonElement).disabled = !ok;
    return ok;
  }

  function showDateForm(p: PendingPlace): void {
    pendingPlace = p;
    const cityName =
      p.kind === 'place' ? p.place.name :
      p.kind === 'link' ? placeNameFromMapsUrl(p.url, 'New destination') :
      p.text;
    pendingCityEl.textContent = cityName;

    const nights = prevDurationNights(store.trip.destinations);
    const suggested = suggestDestinationDates(store.trip, store.trip.destinations, nights);

    startInput.value = suggested.start_date ?? '';
    endInput.value = suggested.end_date ?? '';
    if (store.trip.start_date) startInput.setAttribute('min', store.trip.start_date);
    else startInput.removeAttribute('min');
    if (store.trip.end_date) {
      startInput.setAttribute('max', store.trip.end_date);
      endInput.setAttribute('max', store.trip.end_date);
    } else {
      startInput.removeAttribute('max');
      endInput.removeAttribute('max');
    }
    endInput.setAttribute('min', startInput.value || (store.trip.start_date ?? ''));

    checkDates();
    dateSubForm.hidden = false;
    startInput.focus();
  }

  function hideDateForm(): void {
    pendingPlace = null;
    dateSubForm.hidden = true;
    box.focus();
  }

  function confirmAdd(): void {
    const p = pendingPlace;
    if (!p || !checkDates()) return;
    const sd = startInput.value || null;
    const ed = endInput.value || null;

    let dest: EDest;
    if (p.kind === 'place') {
      dest = store.addDestination(p.place, { start_date: sd, end_date: ed });
    } else if (p.kind === 'link') {
      dest = store.addDestination(
        { name: placeNameFromMapsUrl(p.url, 'New destination'), country: '', lat: p.pt.lat, lng: p.pt.lng },
        { start_date: sd, end_date: ed },
      );
    } else {
      dest = store.addDestination(
        { name: cleanText(p.text).slice(0, 255), country: '', lat: null, lng: null },
        { start_date: sd, end_date: ed },
      );
    }
    hideDateForm();
    announce(`Added ${dest.city_name} as stop ${store.trip.destinations.indexOf(dest) + 1}`);
    requestAnimationFrame(() => byKey(list, dest._key)?.scrollIntoView?.({ block: 'nearest' }));
  }

  startInput.addEventListener('input', () => {
    const sv = (startInput as HTMLInputElement).value;
    endInput.setAttribute('min', sv || (store.trip.start_date ?? ''));
    // Clear end if it's now before start
    const ev = (endInput as HTMLInputElement).value;
    if (sv && ev && ev < sv) (endInput as HTMLInputElement).value = sv;
    checkDates();
  });
  endInput.addEventListener('input', checkDates);
  confirmBtn.addEventListener('click', confirmAdd);
  cancelAddBtn.addEventListener('click', hideDateForm);

  // --- Place search box ---
  const box = createPlaceBox({
    label: 'Add a destination',
    placeholder: 'Search a city, e.g. Kyoto',
    hint: 'Each city becomes a numbered stop on the map, listed by date. You can also paste a Google Maps link.',
    // Restricted to the trip's countries: the chosen ones, else those of its stops; none known = unrestricted.
    search: ctx.createSearch(() => ({ center: null, cityName: '', countrycodes: tripCountryCodes(store.trip).codes })),
    inputId: 'dest-search',
    onPlace: (place) => { showDateForm({ kind: 'place', place }); },
    onLink: (pt, url) => { showDateForm({ kind: 'link', pt, url }); },
    onFreeText: (text) => { showDateForm({ kind: 'text', text }); },
    freeTextLabel: (t) => `Add "${t}" without a map location`,
  });

  // Says which countries the search above is limited to (nothing when none are known: then it is not limited).
  const scopeHint = h('p', { class: 'form-hint te-scope-hint', id: 'dest-scope-hint', hidden: true });
  function renderScopeHint(): void {
    const { codes, source } = tripCountryCodes(store.trip);
    scopeHint.hidden = source === 'none';
    if (source === 'none') return;
    scopeHint.textContent = source === 'chosen'
      ? `Searching in ${describeCountries(codes)}. Change the trip's countries in Trip details.`
      : `Searching in ${describeCountries(codes)}, the ${codes.length === 1 ? 'country' : 'countries'} of your stops. Choose the trip's countries in Trip details to change this.`;
  }

  const list = h('ul', { class: 'te-dest-list', id: 'destinations-list', attrs: { 'aria-label': 'Destinations in date order', 'aria-describedby': 'destinations-order-hint' } });
  const orderHint = h('p', { class: 'form-hint te-order-hint', id: 'destinations-order-hint' });
  const controls = new WeakMap<HTMLElement, { grip: HTMLElement; up: HTMLElement; down: HTMLElement; actions: HTMLElement }>();
  // TRANSIT-01: the legs that leave each stop sit under its row.
  const zones = new WeakMap<HTMLElement, TransitZone>();
  const empty = h('div', { class: 'te-empty', id: 'destinations-empty' },
    h('h3', { text: 'Where does your trip start?' }),
    h('p', { text: 'Search for the first city above. Every city you add becomes a numbered stop on the map, joined by a dashed route, just like the Japan 2026 demo.' }),
  );
  const next = h('button', { type: 'button', class: 'btn btn-secondary te-next', id: 'route-next', on: { click: () => ctx.go({ step: 'share' }) } }, 'Review and share');

  function build(dest: EDest): HTMLElement {
    const grip = h('button', { type: 'button', class: 'te-grip', attrs: { 'data-role': 'grip' } }, icon('grip', 18));
    const open = h('button', { type: 'button', class: 'te-dest-open', attrs: { 'data-role': 'open' } },
      h('strong', { class: 'te-dest-name' }), h('small', { class: 'te-dest-meta' }));
    const up = h('button', { type: 'button', class: 'btn btn-secondary btn-icon te-icon-btn', title: 'Move up', attrs: { 'data-role': 'up' } }, icon('up', 16));
    const down = h('button', { type: 'button', class: 'btn btn-secondary btn-icon te-icon-btn', title: 'Move down', attrs: { 'data-role': 'down' } }, icon('down', 16));
    // F1: always-visible "Edit days" button
    const editDays = h('button', { type: 'button', class: 'btn btn-secondary btn-icon te-icon-btn te-edit-days-btn', title: 'Edit days', attrs: { 'data-role': 'edit-days' } }, icon('edit', 16));
    const del = h('button', { type: 'button', class: 'btn btn-danger btn-icon te-icon-btn', title: 'Delete destination', attrs: { 'data-role': 'delete' } }, icon('trash', 16));
    const actions = h('div', { class: 'te-row-actions' }, up, down, editDays, del);
    const li = h('li', { class: 'te-dest' },
      grip,
      h('span', { class: 'te-num', attrs: { 'aria-hidden': 'true' } }),
      open,
      actions,
    );
    controls.set(li, { grip, up, down, actions });
    const zone = createTransitZone(store.transitEditor, ctx.access.can('owner_data'), ctx.access.can('edit_content'));
    zones.set(li, zone);
    li.append(zone.el);
    open.addEventListener('click', () => ctx.go({ step: 'city', destKey: dest._key, date: null }));
    // F1: edit days button navigates to city step, same as clicking the dest name
    editDays.addEventListener('click', () => ctx.go({ step: 'city', destKey: dest._key, date: null }));
    up.addEventListener('click', () => move(dest._key, -1));
    down.addEventListener('click', () => move(dest._key, 1));
    del.addEventListener('click', () => {
      store.removeDestination(dest._key);
      announce(`Deleted ${dest.city_name}. Undo is available.`);
      box.focus();
    });
    return li;
  }

  function move(key: string, delta: number): void {
    const i = store.trip.destinations.findIndex((d) => d._key === key);
    if (i < 0) return;
    store.moveDestination(key, i + delta);
    const to = store.trip.destinations.findIndex((d) => d._key === key);
    if (to === i) return;
    announce(`${store.trip.destinations[to]!.city_name} moved to position ${to + 1} of ${store.trip.destinations.length}`);
    restoreFocus(key, delta < 0 ? 'up' : 'down');
  }

  function restoreFocus(key: string, role: string): void {
    requestAnimationFrame(() => {
      const row = byKey(list, key);
      const target = row?.querySelector<HTMLElement>(`[data-role="${role}"]:not(:disabled)`) ?? row?.querySelector<HTMLElement>('[data-role="grip"]');
      target?.focus();
    });
  }

  /** The store keeps the destinations chronological (undated last), so this is the display order. */
  function getSortedDests(): EDest[] {
    return [...store.trip.destinations];
  }

  function render(): void {
    // B1: render in chronological order
    renderScopeHint();
    const dests = getSortedDests();
    const stops = routeStops({ destinations: dests });
    empty.hidden = dests.length > 0;
    list.hidden = dests.length === 0;
    next.hidden = dests.length === 0;
    reconcile(list, dests, (d) => d._key, build);
    const firstUndated = dests.findIndex(isUndatedDestination);
    const undated = firstUndated < 0 ? 0 : dests.length - firstUndated;
    orderHint.hidden = dests.length === 0;
    orderHint.textContent = undated > 0
      ? 'Stops are listed by date. To move a stop with dates, change its dates. Stops without dates stay last and can be reordered.'
      : 'Stops are listed by date. To move a stop, change its dates.';
    dests.forEach((d, i) => {
      const li = byKey(list, d._key);
      if (!li) return;
      const stop = stops[i]!;
      const num = li.querySelector<HTMLElement>('.te-num')!;
      num.textContent = String(i + 1);
      num.style.setProperty('background', dayColor(i));
      li.querySelector('.te-dest-name')!.textContent = d.city_name;
      const places = placesIn(d);
      const parts = [d.country, shortRange(d.start_date, d.end_date) || 'Add dates', `${places} place${places === 1 ? '' : 's'}`];
      if (!stop.coords) parts.push('not on the map');
      li.querySelector('.te-dest-meta')!.textContent = parts.filter(Boolean).join(' · ');
      const open = li.querySelector<HTMLElement>('[data-role="open"]')!;
      open.setAttribute('aria-label', `${i + 1}. ${d.city_name}. Plan this stop`);
      // A stop with dates sits where its dates put it: no handle, no arrows. Only stops without
      // dates (which stay after the dated ones) can be moved by hand.
      const c = controls.get(li)!;
      const movable = isUndatedDestination(d);
      li.classList.toggle('te-dest--fixed', !movable);
      if (movable) {
        if (!c.grip.isConnected) li.insertBefore(c.grip, li.firstChild);
        if (!c.up.isConnected) c.actions.prepend(c.up, c.down);
        (c.up as HTMLButtonElement).disabled = i === firstUndated;
        (c.down as HTMLButtonElement).disabled = i === dests.length - 1;
        c.grip.setAttribute('aria-label', `Reorder ${d.city_name}. Use the arrow keys, or drag.`);
        c.up.setAttribute('aria-label', `Move ${d.city_name} up`);
        c.down.setAttribute('aria-label', `Move ${d.city_name} down`);
      } else {
        c.grip.remove(); c.up.remove(); c.down.remove();
      }
      li.querySelector<HTMLElement>('[data-role="delete"]')!.setAttribute('aria-label', `Delete ${d.city_name}`);
      li.querySelector<HTMLElement>('[data-role="edit-days"]')!.setAttribute('aria-label', `Edit days for ${d.city_name}`);
      zones.get(li)?.update(d, dests[i + 1] ?? null);
    });
  }

  const stopSort = makeSortable(list, {
    handle: '[data-role="grip"]',
    onMove: (from, to) => {
      const dest = store.trip.destinations[from];
      if (!dest) return;
      store.moveDestination(dest._key, to);
      const now = store.trip.destinations.findIndex((d) => d._key === dest._key);
      if (now !== from) announce(`${dest.city_name} moved to position ${now + 1} of ${store.trip.destinations.length}`);
      restoreFocus(dest._key, 'grip');
    },
  });

  const el = h('div', { class: 'te-view te-route' },
    h('h2', { class: 'te-h2', text: 'Your route' }),
    box.el,
    scopeHint,
    dateSubForm,
    empty,
    list,
    orderHint,
    next,
  );
  render();
  const stopTransits = store.transitEditor.subscribe(render);

  return {
    el,
    update(event) { if (event.kind !== 'trip') render(); },
    destroy() { stopSort(); stopTransits(); },
  };
}
