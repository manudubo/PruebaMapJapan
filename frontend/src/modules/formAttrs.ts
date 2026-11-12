/**
 * Keyboard-related attributes for text fields, in one table so every editor field behaves the same on a phone:
 * which key the Enter button shows (`enterkeyhint`), whether the first letter is capitalised (`autocapitalize`),
 * which keyboard layout opens (`inputmode`) and what the browser may autofill (`autocomplete`).
 *
 * Kinds:
 * - `title`   a name people read (trip, place, hotel, day label): capitalise words, Enter moves on ("next")
 * - `place`   a city or country: capitalise words, no autofill, Enter moves on
 * - `search`  a search box: no capitalisation, Enter shows "search"
 * - `note`    free text: capitalise sentences, Enter inserts a line break (so no hint)
 * - `email`   e-mail address: no capitalisation, e-mail keyboard, Enter sends
 * - `url`     a link: no capitalisation, URL keyboard, Enter is "go"
 * - `amount`  a money amount or rate: numeric keyboard with a decimal separator, Enter is "done"
 * - `code`    a reference code (booking, flight): capitals, no autocorrect, Enter moves on
 *
 * `autocomplete` is `off` unless the field describes the user (the e-mail of a collaborator is not theirs, but the
 * keyboard still offers addresses): a place name is not the user's address.
 */

export type FieldKind = 'title' | 'place' | 'search' | 'note' | 'email' | 'url' | 'amount' | 'code';

interface Attrs {
  enterkeyhint?: 'enter' | 'done' | 'go' | 'next' | 'previous' | 'search' | 'send';
  autocapitalize: 'off' | 'none' | 'sentences' | 'words' | 'characters';
  inputmode?: 'text' | 'decimal' | 'email' | 'url' | 'search' | 'numeric';
  autocomplete: string;
  autocorrect?: 'on' | 'off';
}

export const FIELD_ATTRS: Readonly<Record<FieldKind, Attrs>> = {
  title: { enterkeyhint: 'next', autocapitalize: 'words', autocomplete: 'off' },
  place: { enterkeyhint: 'next', autocapitalize: 'words', autocomplete: 'off' },
  search: { enterkeyhint: 'search', autocapitalize: 'none', inputmode: 'search', autocomplete: 'off', autocorrect: 'off' },
  note: { autocapitalize: 'sentences', autocomplete: 'off' },
  email: { enterkeyhint: 'send', autocapitalize: 'none', inputmode: 'email', autocomplete: 'off', autocorrect: 'off' },
  url: { enterkeyhint: 'go', autocapitalize: 'none', inputmode: 'url', autocomplete: 'off', autocorrect: 'off' },
  amount: { enterkeyhint: 'done', autocapitalize: 'none', inputmode: 'decimal', autocomplete: 'off' },
  code: { enterkeyhint: 'next', autocapitalize: 'characters', autocomplete: 'off', autocorrect: 'off' },
};

const OPTIONAL = ['enterkeyhint', 'inputmode', 'autocorrect'] as const;

/** Sets the attributes of `kind` on a text input or textarea and returns it (so it can wrap a `h('input', ...)`). */
export function withFieldAttrs<E extends HTMLInputElement | HTMLTextAreaElement>(el: E, kind: FieldKind): E {
  const a = FIELD_ATTRS[kind];
  for (const name of OPTIONAL) {
    const value = a[name];
    if (value) el.setAttribute(name, value);
    else el.removeAttribute(name);
  }
  el.setAttribute('autocapitalize', a.autocapitalize);
  el.setAttribute('autocomplete', a.autocomplete);
  return el;
}
