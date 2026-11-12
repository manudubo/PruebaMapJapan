import { describe, it, expect } from 'vitest';
import { FIELD_ATTRS, withFieldAttrs, type FieldKind } from '@/modules/formAttrs';

const input = (): HTMLInputElement => document.createElement('input');

describe('withFieldAttrs', () => {
  it('sets the keyboard attributes of the kind', () => {
    const el = withFieldAttrs(input(), 'email');
    expect(el.getAttribute('enterkeyhint')).toBe('send');
    expect(el.getAttribute('autocapitalize')).toBe('none');
    expect(el.getAttribute('inputmode')).toBe('email');
    expect(el.getAttribute('autocomplete')).toBe('off');
  });

  it('amounts open the decimal keyboard and finish with "done"', () => {
    const el = withFieldAttrs(input(), 'amount');
    expect(el.getAttribute('inputmode')).toBe('decimal');
    expect(el.getAttribute('enterkeyhint')).toBe('done');
  });

  it('free text keeps Enter as a line break: no enterkeyhint, sentence capitals', () => {
    const el = withFieldAttrs(document.createElement('textarea'), 'note');
    expect(el.hasAttribute('enterkeyhint')).toBe(false);
    expect(el.getAttribute('autocapitalize')).toBe('sentences');
  });

  it('drops the leftovers of a previous kind', () => {
    const el = withFieldAttrs(input(), 'search');
    expect(el.getAttribute('inputmode')).toBe('search');
    withFieldAttrs(el, 'note');
    expect(el.hasAttribute('enterkeyhint')).toBe(false);
    expect(el.hasAttribute('inputmode')).toBe(false);
    expect(el.hasAttribute('autocorrect')).toBe(false);
  });

  it('every kind declares capitalisation and autocomplete, and only valid enterkeyhint values', () => {
    const valid = new Set(['enter', 'done', 'go', 'next', 'previous', 'search', 'send']);
    for (const kind of Object.keys(FIELD_ATTRS) as FieldKind[]) {
      const a = FIELD_ATTRS[kind];
      expect(a.autocapitalize, kind).toBeTruthy();
      expect(a.autocomplete, kind).toBeTruthy();
      if (a.enterkeyhint) expect(valid.has(a.enterkeyhint), kind).toBe(true);
    }
  });

  it('names are capitalised by word and places never autofill an address', () => {
    expect(FIELD_ATTRS.title.autocapitalize).toBe('words');
    expect(FIELD_ATTRS.place.autocomplete).toBe('off');
  });
});
