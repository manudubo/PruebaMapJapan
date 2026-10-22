import { describe, expect, it, vi } from 'vitest';
import { createCountryPicker } from '@/pages/trip-edit/ui/countryPicker';

function mount(selected: string[] = []) {
  const onChange = vi.fn();
  const p = createCountryPicker({ label: 'Countries of this trip', hint: 'Optional.', selected, onChange });
  document.body.replaceChildren(p.el);
  return { p, onChange };
}

const type = (input: HTMLInputElement, text: string) => {
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
};
const key = (input: HTMLInputElement, k: string) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
  input.dispatchEvent(e);
  return e;
};
const options = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')];
const chipTexts = () => [...document.querySelectorAll('.te-chip-text')].map((c) => c.textContent);

describe('country picker', () => {
  it('is a labelled combobox wired to a listbox, collapsed until the user types', () => {
    const { p } = mount();
    expect(p.input.getAttribute('role')).toBe('combobox');
    expect(p.input.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector(`label[for="${p.input.id}"]`)?.textContent).toBe('Countries of this trip');
    const list = document.getElementById(p.input.getAttribute('aria-controls')!)!;
    expect(list.getAttribute('role')).toBe('listbox');
    expect(list.hidden).toBe(true);
  });

  it('shows matches by name or code with the code as text, and selects with the keyboard', () => {
    const { p, onChange } = mount();
    type(p.input, 'jap');
    expect(p.input.getAttribute('aria-expanded')).toBe('true');
    expect(options()[0]!.textContent).toBe('JapanJP');
    key(p.input, 'ArrowDown');
    expect(p.input.getAttribute('aria-activedescendant')).toBe(options()[0]!.id);
    expect(options()[0]!.getAttribute('aria-selected')).toBe('true');
    const e = key(p.input, 'Enter');
    expect(e.defaultPrevented).toBe(true); // never submits the trip form
    expect(onChange).toHaveBeenCalledWith(['JP']);
    expect(chipTexts()).toEqual(['Japan (JP)']);
    expect(p.input.value).toBe('');
    expect(p.input.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(p.input);
  });

  it('Enter with a single match picks it; with several and none highlighted it picks nothing', () => {
    const { p, onChange } = mount();
    type(p.input, 'japan');
    key(p.input, 'Enter');
    expect(onChange).toHaveBeenLastCalledWith(['JP']);
    type(p.input, 'in');
    expect(options().length).toBeGreaterThan(1);
    key(p.input, 'Enter');
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('clicking an option picks it; chosen countries are not offered again', () => {
    const { p, onChange } = mount(['JP']);
    type(p.input, 'japan');
    expect(options()).toHaveLength(0);
    expect(document.querySelector('.place-status')?.textContent).toMatch(/No country matches/);
    type(p.input, 'spain');
    options()[0]!.click();
    expect(onChange).toHaveBeenCalledWith(['JP', 'ES']);
    expect(chipTexts()).toEqual(['Japan (JP)', 'Spain (ES)']);
  });

  it('chips have a named remove button; removing one reports the rest and returns focus to the input', () => {
    const { p, onChange } = mount(['JP', 'ES']);
    const remove = document.querySelector<HTMLButtonElement>('button[aria-label="Remove Japan"]')!;
    expect(remove.type).toBe('button');
    remove.click();
    expect(onChange).toHaveBeenCalledWith(['ES']);
    expect(chipTexts()).toEqual(['Spain (ES)']);
    expect(document.activeElement).toBe(p.input);
  });

  it('Escape closes the list without clearing the text or leaving the dialog', () => {
    const { p } = mount();
    type(p.input, 'spa');
    const e = key(p.input, 'Escape');
    expect(e.defaultPrevented).toBe(true);
    expect(p.input.getAttribute('aria-expanded')).toBe('false');
    expect(p.input.value).toBe('spa');
    expect(key(p.input, 'Escape').defaultPrevented).toBe(false); // nothing open: Escape is not swallowed
  });

  it('searches Spanish names and the two-letter code', () => {
    const { p } = mount();
    type(p.input, 'japón');
    expect(options()[0]!.dataset['code']).toBe('JP');
    type(p.input, 'es');
    expect(options()[0]!.dataset['code']).toBe('ES');
  });

  it('stops at 30 countries: the input is disabled and says why', () => {
    const codes = ['AD', 'AE', 'AF', 'AG', 'AL', 'AM', 'AO', 'AR', 'AT', 'AU', 'AZ', 'BA', 'BB', 'BD', 'BE', 'BF', 'BG', 'BH', 'BI', 'BJ', 'BN', 'BO', 'BR', 'BS', 'BT', 'BW', 'BY', 'BZ', 'CA', 'CD'];
    const { p } = mount(codes);
    expect(p.input.disabled).toBe(true);
    expect(document.querySelector('.place-status')?.textContent).toMatch(/up to 30 countries/);
    document.querySelector<HTMLButtonElement>('.te-chip-remove')!.click();
    expect(p.input.disabled).toBe(false);
  });

  it('setSelected replaces the chips from outside without reporting a change', () => {
    const { p, onChange } = mount(['JP']);
    p.setSelected(['PT', 'FR']);
    expect(chipTexts()).toEqual(['Portugal (PT)', 'France (FR)']);
    expect(p.get()).toEqual(['PT', 'FR']);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('renders names as text, never as markup, and carries no emoji', () => {
    const { p } = mount(['JP']);
    type(p.input, '<img src=x onerror=alert(1)>');
    expect(document.querySelector('img')).toBeNull();
    expect(document.body.textContent).not.toMatch(/\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]/u);
  });
});
