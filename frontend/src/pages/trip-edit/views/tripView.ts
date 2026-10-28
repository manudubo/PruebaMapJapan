/**
 * Step 1 — the trip itself: name and (optional) dates up front; description and
 * cover link tucked under "More options". In new-trip mode it creates the trip;
 * for an existing trip every valid edit autosaves.
 */

import { daysBetween } from '@/modules/dates';
import { mapServerIssues, validateTripForm, isValid, LIMITS } from '../model';
import type { TripPayload } from '../model';
import { OWNER_ONLY_DETAILS } from '@/modules/collaboration';
import { h } from '../ui/h';
import { createCountryPicker } from '../ui/countryPicker';
import { field } from '../ui/fields';
import type { MountedView, ViewCtx } from './types';

export function mountTripView(ctx: ViewCtx): MountedView {
  const { store } = ctx;
  const t = store.trip;

  const name = h('input', { type: 'text', id: 'trip-name', name: 'name', required: true, maxLength: LIMITS.tripName, autocomplete: 'off', placeholder: 'e.g. Japan 2026', value: t.name });
  const start = h('input', { type: 'date', id: 'trip-start-date', name: 'start_date', value: t.start_date ?? '' });
  const end = h('input', { type: 'date', id: 'trip-end-date', name: 'end_date', value: t.end_date ?? '' });
  const desc = h('textarea', { id: 'trip-description', name: 'description', rows: 3, placeholder: 'What is this trip about?', value: t.description ?? '' });
  const cover = h('input', { type: 'url', id: 'trip-cover', name: 'cover_image_url', placeholder: 'https://…', value: t.cover_image_url ?? '' });

  const fName = field('Trip name', name);
  const fStart = field('Starts', start, { className: 'te-date' });
  const fEnd = field('Ends', end, { className: 'te-date' });
  const fDesc = field('Description', desc);
  const fCover = field('Cover image link', cover, { hint: 'A link to an image. Optional.' });
  const formError = h('p', { class: 'field-error', id: 'metadata-error', hidden: true, attrs: { role: 'alert' } });
  const length = h('p', { class: 'te-length form-hint', id: 'trip-length' });

  // The countries the trip is planned in, chosen here. They scope the destination search (routeView) and are
  // saved with the trip. Left empty, searches use the countries of the destinations (shown below).
  const picker = createCountryPicker({
    label: 'Countries of this trip',
    hint: 'Optional. Searching for a destination only offers places in these countries. Leave it empty to use the countries of your destinations.',
    selected: t.countries ?? [],
    inputId: 'trip-countries',
    onChange: (codes) => {
      if (ctx.isNew) return; // sent with the trip when it is created
      store.patchTrip({ countries: codes });
      renderDerived();
    },
  });

  const derivedSection = h('div', { class: 'te-countries te-derived-countries', id: 'derived-countries', hidden: true });

  /** Nothing chosen: tell which countries the searches fall back to (the destinations' own). */
  function renderDerived(): void {
    const countries = Array.from(
      new Set(store.trip.destinations.map((d) => d.country).filter((c): c is string => Boolean(c))),
    );
    if (countries.length === 0 || picker.get().length > 0) {
      derivedSection.hidden = true;
      return;
    }
    derivedSection.hidden = false;
    derivedSection.replaceChildren(
      h('span', { class: 'form-hint', text: 'No country chosen. Searches use the countries of your destinations:' }),
      ...countries.map((country) => h('span', { class: 'te-country-pill', text: country })),
    );
  }

  const submitLabel = ctx.isNew ? 'Create trip and continue' : 'Continue to destinations';
  const submit = h('button', { type: 'submit', class: 'btn btn-primary te-primary', id: 'metadata-save-btn', text: submitLabel });

  const form = h('form', { id: 'metadata-form', class: 'te-form', noValidate: true },
    fName.el,
    h('div', { class: 'form-row' }, fStart.el, fEnd.el),
    length,
    picker.el,
    derivedSection,
    h('details', { class: 'te-more' },
      h('summary', { text: 'More options' }),
      fDesc.el,
      fCover.el,
    ),
    formError,
    h('div', { class: 'te-actions' }, submit),
  );

  /** The form as the API will see it, and the problems with it (one rule set shared with the dashboard modal). */
  function check(): ReturnType<typeof validateTripForm> {
    return validateTripForm({ name: name.value, description: desc.value, start_date: start.value, end_date: end.value, cover: cover.value });
  }

  function read(): TripPayload {
    return check().payload;
  }

  /** Server 422 issues onto the same inline fields; true when at least one field was marked. */
  function showServerIssues(issues: Array<{ path: string; message: string }> | undefined): boolean {
    const mapped = mapServerIssues(issues);
    fName.setError(mapped.name ?? null);
    fStart.setError(mapped.start_date ?? null);
    fEnd.setError(mapped.end_date ?? null);
    fCover.setError(mapped.cover ?? null);
    fDesc.setError(mapped.description ?? null);
    const first = [fName, fStart, fEnd, fDesc, fCover].find((f) => f.control.getAttribute('aria-invalid') === 'true');
    if (first) {
      if (first === fDesc || first === fCover) form.querySelector('details')?.setAttribute('open', '');
      first.control.focus();
    }
    return first !== undefined;
  }

  function validate(showEmptyName = false): boolean {
    const { errors, payload: v } = check();
    fName.setError(!v.name && !showEmptyName ? null : errors.name ?? null);
    fStart.setError(errors.start_date ?? null);
    fEnd.setError(errors.end_date ?? null);
    fCover.setError(errors.cover ?? null);
    fDesc.setError(null);
    const span = v.start_date && v.end_date ? daysBetween(v.start_date, v.end_date) : null;
    length.textContent = span !== null && span >= 0 ? `${span + 1} day${span === 0 ? '' : 's'}` : 'Dates are optional. They let you plan day by day.';
    return isValid(errors);
  }

  // Keep the pickers consistent: the end can't precede the start.
  const syncBounds = (): void => {
    end.min = start.value;
    start.max = end.value;
    // The pickers only advertise the bounds. An inverted range stays visible and validate() reports it
    // inline; clearing the value here would silently drop what the user typed and wipe that error.
  };

  const autosave = (): void => {
    syncBounds();
    if (ctx.isNew) { validate(); return; }
    if (!validate()) return;
    const v = read();
    store.patchTrip({
      name: v.name,
      start_date: v.start_date,
      end_date: v.end_date,
      description: v.description,
      cover_image_url: v.cover_image_url,
    });
  };
  for (const el of [name, start, end, desc, cover]) el.addEventListener('input', autosave);
  name.addEventListener('blur', () => {
    if (!ctx.isNew && !name.value.trim()) { name.value = store.trip.name; validate(); }
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    formError.hidden = true;
    if (!validate(true)) {
      (form.querySelector('[aria-invalid="true"]') as HTMLElement | null)?.focus();
      return;
    }
    if (!ctx.isNew) { ctx.go({ step: 'route' }); return; }
    const v = read();
    submit.disabled = true;
    submit.textContent = 'Creating…';
    const chosen = picker.get();
    ctx.createTrip({ name: v.name, description: v.description, start_date: v.start_date, end_date: v.end_date, cover_image_url: v.cover_image_url, ...(chosen.length ? { countries: chosen } : {}) })
      .catch((err: unknown) => {
        const e2 = err as { status?: number; issues?: Array<{ path: string; message: string }> } | null;
        if (e2?.status === 422 && showServerIssues(e2.issues)) return;
        formError.textContent = e2?.status === 422
          ? 'Check the name and the dates.'
          : e2?.status === 429
            ? 'You are creating trips too quickly. Wait a moment and try again.'
            : 'Could not create the trip. Check your connection and try again.';
        formError.hidden = false;
      })
      .finally(() => { submit.disabled = false; submit.textContent = submitLabel; });
  });

  syncBounds();
  validate();
  renderDerived();

  // COLLAB-01: deleting is the owner's; an editor never sees the control (the API answers 403 anyway).
  // An editor also cannot change the trip's own facts, so those fields are locked with the reason in words.
  if (!ctx.isNew && !ctx.access.readOnly && !ctx.access.can('edit_trip')) {
    const note = h('p', { class: 'te-readonly-note', id: 'trip-details-locked', attrs: { role: 'note' }, text: OWNER_ONLY_DETAILS });
    form.prepend(note);
    for (const control of form.querySelectorAll<HTMLElement>('input, select, textarea, button')) {
      (control as HTMLInputElement).disabled = true;
      control.setAttribute('aria-describedby', 'trip-details-locked');
    }
  }
  let dangerZone: HTMLElement | null = null;
  if (!ctx.isNew && ctx.access.can('delete_trip')) {
    const deleteBtn = h('button', { type: 'button', class: 'btn btn-danger te-danger-btn', id: 'delete-trip-btn', text: 'Delete trip…' });
    deleteBtn.addEventListener('click', () => ctx.confirmDeleteTrip(deleteBtn));
    dangerZone = h('section', { class: 'te-danger', id: 'danger-zone', attrs: { 'aria-labelledby': 'danger-zone-title' } },
      h('h3', { class: 'te-h3', id: 'danger-zone-title', text: 'Danger zone' }),
      h('p', { class: 'te-danger-text', text: 'Deleting this trip removes its destinations, days and places for good. This cannot be undone.' }),
      deleteBtn,
    );
  }

  const el = h('div', { class: 'te-view te-trip' },
    h('h2', { class: 'te-h2', text: ctx.isNew ? 'Name your trip' : 'Trip details' }),
    h('p', { class: 'te-lead', text: ctx.isNew ? 'Just a name to start. You’ll add cities and places next, and everything saves as you go.' : 'Changes save automatically.' }),
    form,
    dangerZone,
  );

  return {
    el,
    update(event) {
      if (event.kind === 'structure') {
        renderDerived();
        return;
      }
      if (event.kind !== 'trip') return;
      // A change that did not come from these inputs (e.g. server copy): refresh untouched fields.
      const active = document.activeElement;
      if (active !== name) name.value = store.trip.name;
      if (active !== start) start.value = store.trip.start_date ?? '';
      if (active !== end) end.value = store.trip.end_date ?? '';
      if (!active || !picker.el.contains(active)) picker.setSelected(store.trip.countries ?? []);
      renderDerived();
    },
    destroy() { /* listeners die with the nodes */ },
  };
}
