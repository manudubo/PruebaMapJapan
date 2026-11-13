/**
 * Multi-select country picker for the Trip tab: an ARIA combobox that searches the ISO 3166-1 list
 * (name or alpha-2 code, English or Spanish), chips with a remove button for what is chosen. Text only,
 * no flags or emoji; every state is words, never colour alone.
 *
 * The owner decides what a choice means (the trip's countries scope the destination searches);
 * this widget only edits a list of upper-case codes and reports it through `onChange`.
 */

import { plural, t as tr } from '@/i18n';
import { MAX_TRIP_COUNTRIES, displayCountryName, searchCountries } from '@/modules/countries';
import { announce, clear, h, icon, uid } from './h';
import { withFieldAttrs } from '@/modules/formAttrs';

export interface CountryPickerOptions {
  label: string;
  hint?: string;
  selected: readonly string[];
  onChange: (codes: string[]) => void;
  inputId?: string;
}

export interface CountryPicker {
  el: HTMLElement;
  input: HTMLInputElement;
  /** Replace the chosen list from outside (a server copy); does not call onChange. */
  setSelected(codes: readonly string[]): void;
  get(): string[];
}

export function createCountryPicker(opts: CountryPickerOptions): CountryPicker {
  const inputId = opts.inputId ?? uid('countries');
  const listId = `${inputId}-list`;
  const statusId = `${inputId}-status`;
  const hintId = `${inputId}-hint`;
  const chosenId = `${inputId}-chosen`;
  let selected: string[] = [...opts.selected];
  let matches: Array<{ code: string; name: string }> = [];
  let active = -1;
  let open = false;

  const input = h('input', {
    id: inputId,
    type: 'text',
    class: 'place-input te-country-input',
    autocomplete: 'off',
    spellcheck: false,
    maxLength: 60,
    placeholder: tr('editor.cp.placeholder'),
    attrs: {
      role: 'combobox',
      'aria-autocomplete': 'list',
      'aria-expanded': 'false',
      'aria-controls': listId,
      'aria-describedby': `${hintId} ${chosenId} ${statusId}`,
    },
  });
  withFieldAttrs(input, 'search');
  const list = h('ul', { id: listId, class: 'place-results te-country-results', hidden: true, attrs: { role: 'listbox', 'aria-label': tr('editor.cp.matches', { label: opts.label }) } });
  const chips = h('ul', { id: chosenId, class: 'te-chips', attrs: { 'aria-label': tr('editor.cp.chosen') } });
  const status = h('p', { id: statusId, class: 'place-status', attrs: { role: 'status' } });
  const hint = h('p', { id: hintId, class: 'form-hint', text: opts.hint ?? '' });
  hint.hidden = !opts.hint;
  const root = h('div', { class: 'form-group te-country-picker' },
    h('label', { htmlFor: inputId, text: opts.label }),
    hint,
    chips,
    h('div', { class: 'place-box' }, h('div', { class: 'place-input-wrap' }, icon('search', 18), input), list),
    status,
  );

  function renderChips(): void {
    clear(chips);
    chips.hidden = selected.length === 0;
    for (const code of selected) {
      const name = displayCountryName(code);
      const remove = h('button', {
        type: 'button', class: 'te-chip-remove', title: tr('editor.cp.removeName', { name }),
        attrs: { 'aria-label': tr('editor.cp.removeName', { name }), 'data-code': code },
        on: { click: () => { removeCode(code); } },
      }, icon('close', 14));
      chips.append(h('li', { class: 'te-chip', attrs: { 'data-code': code } },
        h('span', { class: 'te-chip-text', text: `${name} (${code})` }), remove));
    }
    const full = selected.length >= MAX_TRIP_COUNTRIES;
    input.disabled = full;
    if (full) status.textContent = tr('editor.cp.max', { max: MAX_TRIP_COUNTRIES });
  }

  function setOpen(v: boolean): void {
    open = v && matches.length > 0;
    list.hidden = !open;
    input.setAttribute('aria-expanded', String(open));
    if (!open) input.removeAttribute('aria-activedescendant');
  }

  function setActive(i: number): void {
    active = i;
    [...list.children].forEach((li, idx) => {
      li.classList.toggle('is-active', idx === i);
      li.setAttribute('aria-selected', String(idx === i));
    });
    if (i >= 0) input.setAttribute('aria-activedescendant', `${listId}-${i}`);
    else input.removeAttribute('aria-activedescendant');
  }

  function renderMatches(): void {
    clear(list);
    matches = searchCountries(input.value, selected);
    active = -1;
    matches.forEach((c, i) => {
      const li = h('li', {
        id: `${listId}-${i}`, class: 'place-option',
        attrs: { role: 'option', 'aria-selected': 'false', 'data-code': c.code },
      }, h('span', { class: 'place-option-text' }, h('strong', { text: displayCountryName(c.code) }), h('small', { text: c.code })));
      li.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus in the input
      li.addEventListener('click', () => { choose(c.code); });
      list.append(li);
    });
    if (input.value.trim() === '') status.textContent = '';
    else if (matches.length === 0) status.textContent = tr('editor.cp.none');
    else status.textContent = plural('editor.cp.matchCount', matches.length);
    status.classList.toggle('is-error', false);
    setOpen(true);
  }

  function commit(next: string[]): void {
    selected = next;
    renderChips();
    opts.onChange([...selected]);
  }

  function choose(code: string): void {
    if (selected.includes(code) || selected.length >= MAX_TRIP_COUNTRIES) return;
    input.value = '';
    commit([...selected, code]);
    matches = [];
    clear(list);
    setOpen(false);
    status.textContent = '';
    announce(plural('editor.cp.added', selected.length, { name: displayCountryName(code) }));
    input.focus();
  }

  function removeCode(code: string): void {
    if (!selected.includes(code)) return;
    commit(selected.filter((c) => c !== code));
    status.textContent = '';
    announce(plural('editor.cp.removed', selected.length, { name: displayCountryName(code) }));
    input.focus();
  }

  input.addEventListener('input', renderMatches);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      if (!matches.length) return;
      e.preventDefault();
      if (!open) setOpen(true);
      setActive((active + 1) % matches.length);
    } else if (e.key === 'ArrowUp') {
      if (!matches.length) return;
      e.preventDefault();
      setActive(active <= 0 ? matches.length - 1 : active - 1);
    } else if (e.key === 'Enter') {
      // Never submits the surrounding form: Enter picks the highlighted match, or the only one.
      e.preventDefault();
      const pick = active >= 0 ? matches[active] : matches.length === 1 ? matches[0] : undefined;
      if (pick) choose(pick.code);
    } else if (e.key === 'Escape') {
      if (open) { e.preventDefault(); e.stopPropagation(); setOpen(false); }
    }
  });
  input.addEventListener('focus', () => { if (input.value.trim() && matches.length) setOpen(true); });
  root.addEventListener('focusout', (e) => {
    const next = (e as FocusEvent).relatedTarget as Node | null;
    if (!next || !root.contains(next)) setOpen(false);
  });

  renderChips();

  return {
    el: root,
    input,
    setSelected(codes) {
      selected = [...codes];
      renderChips();
      if (input.value.trim()) renderMatches();
    },
    get: () => [...selected],
  };
}
