/**
 * Typed times (WP-07, docs/design/mobile-ux-v2/WP-07-dates-and-quick-create.md).
 *
 * The time fields of the editor are native `<input type="time">`: on a phone that is a wheel (iOS) or a dial (Android)
 * and costs a tap to open, a few turns and a tap to close. This module adds the other way, never in its place: one
 * switch per screen ("Type times") turns every time field of the page into a text field that opens the numeric keypad
 * (`inputmode="numeric"`), and "Use the time picker" turns them back. The choice is the device's and is remembered.
 *
 * What is typed: `0930`, `930`, `9:30`, `09.30`, `21`, or with 12-hour marks (`9:30 pm`, `9 a. m.`). What is kept is
 * always `HH:MM`, 24 hours, the form the API stores and the rest of the app shows (the trip clock is `h23` too), so the
 * 12-hour mark is only ever a way to type. A value that is not a time says what is wrong, in words, next to the field and
 * is not saved; nothing reaches the page's own handlers (`input`, `change`) until the text is a valid time.
 */

import { t, type MessageKey } from '@/i18n';
import '@/i18n/areas/quick';
import '@/styles/quickDates.css';

export type ParsedTime = { ok: true; value: string } | { ok: false; error: MessageKey };

const TYPED = /^(\d{1,2})(?:[:.h]?(\d{2}))?\s*(?:([ap])\.?\s*m?\.?)?$/;
const two = (n: number): string => String(n).padStart(2, '0');

/** `HH:MM` (24 h) for what was typed, '' for nothing, or the message that says what is wrong. */
export function parseTypedTime(raw: string): ParsedTime {
  const text = raw.trim().toLowerCase();
  if (!text) return { ok: true, value: '' };
  const m = TYPED.exec(text);
  if (!m) return { ok: false, error: 'quick.time.errFormat' };
  let hour = Number(m[1]);
  const minute = m[2] === undefined ? 0 : Number(m[2]);
  const mark = m[3];
  if (mark) {
    if (hour < 1 || hour > 12) return { ok: false, error: 'quick.time.errHour' };
    hour = (hour % 12) + (mark === 'p' ? 12 : 0);
  }
  if (hour > 23) return { ok: false, error: 'quick.time.errHour' };
  if (minute > 59) return { ok: false, error: 'quick.time.errMinute' };
  return { ok: true, value: `${two(hour)}:${two(minute)}` };
}

const KEY = 'jp-time-entry';
let keypad = false;
try { keypad = localStorage.getItem(KEY) === 'keypad'; } catch { /* storage blocked: the picker, for this visit */ }

const isTyped = (el: EventTarget | null): el is HTMLInputElement =>
  el instanceof HTMLInputElement && el.dataset['timeField'] !== undefined && el.type === 'text';

const errorOf = (input: HTMLInputElement): HTMLElement => {
  let err = input.dataset['timeError'] ? document.getElementById(input.dataset['timeError']) : null;
  if (!err) {
    err = document.createElement('p');
    err.className = 'field-error qd-time-error';
    err.setAttribute('role', 'alert');
    err.hidden = true;
    err.id = `time-error-${Math.random().toString(36).slice(2, 8)}`;
    input.dataset['timeError'] = err.id;
    // In a place row the message goes under the row's own name error (a full-width grid line); elsewhere under the field.
    const row = input.closest('.te-act');
    const after = row?.querySelector(':scope > .field-error');
    if (row && after) after.after(err); else input.after(err);
  }
  return err;
};

function mark(input: HTMLInputElement, message: string | null): void {
  const err = errorOf(input);
  err.textContent = message ?? '';
  err.hidden = !message;
  if (message) { input.setAttribute('aria-invalid', 'true'); input.setAttribute('aria-describedby', err.id); }
  else { input.removeAttribute('aria-invalid'); input.removeAttribute('aria-describedby'); }
}

function apply(input: HTMLInputElement): void {
  if (keypad) {
    input.type = 'text';
    input.inputMode = 'numeric';
    input.autocomplete = 'off';
    input.maxLength = 8;
    input.enterKeyHint = 'done';
    input.placeholder = t('quick.time.placeholder');
    input.classList.add('te-time-typed');
  } else {
    mark(input, null);
    if (input.type === 'text' && !parseTypedTime(input.value).ok) input.value = input.dataset['timeLast'] ?? '';
    input.type = 'time';
    input.removeAttribute('inputmode');
    input.removeAttribute('maxlength');
    input.removeAttribute('enterkeyhint');
    input.removeAttribute('placeholder');
    input.classList.remove('te-time-typed');
  }
}

let wired = false;
let forwarding = false;
function wire(): void {
  if (wired) return;
  wired = true;
  // What the field held when the person started on it: the picker comes back to it if the typing is left unfinished.
  document.addEventListener('focusin', (e) => { if (isTyped(e.target)) e.target.dataset['timeLast'] = e.target.value; });
  // Capture phase on the document: runs before the page's own handlers on the field.
  document.addEventListener('input', (e) => {
    if (forwarding || !isTyped(e.target)) return;
    e.stopImmediatePropagation(); // half a time is not a change
    if (e.target.hasAttribute('aria-invalid')) mark(e.target, null);
  }, true);
  document.addEventListener('change', (e) => {
    const input = e.target;
    if (forwarding || !isTyped(input)) return;
    const parsed = parseTypedTime(input.value);
    if (!parsed.ok) { e.stopImmediatePropagation(); mark(input, t(parsed.error)); return; }
    mark(input, null);
    input.value = parsed.value;
    // Fields that listen to `input` (transport) get it now that the text is a time; the others hear `change`, passing on.
    forwarding = true;
    try { input.dispatchEvent(new Event('input', { bubbles: true })); } finally { forwarding = false; }
  }, true);
}

/** Register a time field: it follows the device's choice (picker or keypad) from now on. */
export function typedTimeField(input: HTMLInputElement): void {
  wire();
  input.dataset['timeField'] = '';
  if (keypad) apply(input);
}

function syncAll(): void {
  for (const input of document.querySelectorAll<HTMLInputElement>('input[data-time-field]')) apply(input);
  for (const wrap of document.querySelectorAll<HTMLElement>('[data-time-toggle]')) paint(wrap);
}

function paint(wrap: HTMLElement): void {
  const button = wrap.querySelector('button');
  const hint = wrap.querySelector<HTMLElement>('.qd-time-hint');
  if (button) button.textContent = t(keypad ? 'quick.time.picker' : 'quick.time.type');
  if (hint) hint.hidden = !keypad;
}

/** The one switch of a screen: "Type times" / "Use the time picker" (the hint shows while typing is on). */
export function timeEntrySwitch(): HTMLElement {
  wire();
  const wrap = document.createElement('div');
  wrap.className = 'qd-time-wrap';
  wrap.dataset['timeToggle'] = '';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn btn-secondary qd-time';
  const hint = document.createElement('p');
  hint.className = 'form-hint qd-time-hint';
  hint.textContent = t('quick.time.hint');
  hint.id = `time-hint-${Math.random().toString(36).slice(2, 8)}`;
  button.setAttribute('aria-describedby', hint.id);
  button.addEventListener('click', () => {
    keypad = !keypad;
    try { localStorage.setItem(KEY, keypad ? 'keypad' : 'picker'); } catch { /* not remembered */ }
    syncAll();
  });
  wrap.append(button, hint);
  paint(wrap);
  return wrap;
}
