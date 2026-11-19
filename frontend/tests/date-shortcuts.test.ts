// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { dateShortcuts, endOfRange, nextMondayIso, nextMonthIso, parseDays } from '@/modules/dateShortcuts';

/** WP-07: the date arithmetic of the shortcuts and the way they write the native date fields. */
describe('date arithmetic', () => {
  it('the next Monday is always 1 to 7 days away, never today', () => {
    expect(nextMondayIso('2026-11-16')).toBe('2026-11-23'); // Monday asks for the next one
    expect(nextMondayIso('2026-11-17')).toBe('2026-11-23'); // Tuesday
    expect(nextMondayIso('2026-11-22')).toBe('2026-11-23'); // Sunday
    expect(nextMondayIso('2026-12-28')).toBe('2027-01-04'); // across the year
  });

  it('the next month starts on its first day, across the year too', () => {
    expect(nextMonthIso('2026-11-19')).toBe('2026-12-01');
    expect(nextMonthIso('2026-12-31')).toBe('2027-01-01');
    expect(nextMonthIso('2026-01-31')).toBe('2026-02-01');
  });

  it('a range of N days ends N-1 days after it starts (both days count)', () => {
    expect(endOfRange('2027-03-01', 7)).toBe('2027-03-07');
    expect(endOfRange('2027-02-26', 14)).toBe('2027-03-11');
    expect(endOfRange('2028-02-27', 3)).toBe('2028-02-29');
  });

  it('a typed number of days is a whole number from 1 to 366', () => {
    expect(parseDays('10')).toBe(10);
    expect(parseDays(' 366 ')).toBe(366);
    for (const bad of ['0', '367', '-1', '1.5', 'ten', '', '1e2', '1000']) expect(parseDays(bad)).toBeNull();
  });
});

function fields() {
  document.body.innerHTML = '<input type="date" id="s"><input type="date" id="e">';
  const start = document.getElementById('s') as HTMLInputElement;
  const end = document.getElementById('e') as HTMLInputElement;
  const seen: string[] = [];
  for (const el of [start, end]) for (const type of ['input', 'change']) el.addEventListener(type, () => seen.push(`${el.id}:${type}`));
  const now = () => new Date(2026, 10, 19); // Thursday 19 Nov 2026
  const root = dateShortcuts({ start, end, now });
  document.body.append(root);
  const button = (name: string) => [...root.querySelectorAll('button')].find((b) => b.textContent === name)!;
  return { start, end, seen, button, root };
}

describe('dateShortcuts', () => {
  it('a length with no start starts today and fires what a pick fires, start before end', () => {
    const { start, end, seen, button } = fields();
    button('1 week').click();
    expect(start.value).toBe('2026-11-19');
    expect(end.value).toBe('2026-11-25');
    expect(seen).toEqual(['s:input', 'e:input', 's:change', 'e:change']);
  });

  it('a start moves the whole range, and the pressed states follow', () => {
    const { start, end, button } = fields();
    button('2 weeks').click();
    button('Next Monday').click();
    expect(start.value).toBe('2026-11-23');
    expect(end.value).toBe('2026-12-06');
    expect(button('Next Monday').getAttribute('aria-pressed')).toBe('true');
    expect(button('2 weeks').getAttribute('aria-pressed')).toBe('true');
    expect(button('1 week').getAttribute('aria-pressed')).toBe('false');
    end.value = '2026-12-30';
    end.dispatchEvent(new Event('input', { bubbles: true }));
    expect(button('2 weeks').getAttribute('aria-pressed')).toBe('false');
  });

  it('a start alone leaves an empty end empty', () => {
    const { start, end, button } = fields();
    button('Next month').click();
    expect(start.value).toBe('2026-12-01');
    expect(end.value).toBe('');
  });

  it('a typed number of days applies on Enter and a bad one is refused with a message', () => {
    const { start, end, root } = fields();
    const days = root.querySelector<HTMLInputElement>('.qd-days-input')!;
    expect(days.inputMode).toBe('numeric');
    start.value = '2027-03-01';
    days.value = '10';
    expect(days.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))).toBe(false); // default prevented: no form send
    expect(end.value).toBe('2027-03-10');
    days.value = '500';
    days.dispatchEvent(new Event('change'));
    expect(root.querySelector<HTMLElement>('#qd-days-error')!.hidden).toBe(false);
    expect(days.getAttribute('aria-invalid')).toBe('true');
    expect(end.value).toBe('2027-03-10');
  });
});
