import { describe, expect, it } from 'vitest';
import { maskEmail } from './mask-email';

describe('maskEmail', () => {
  it.each([
    ['alice@example.com', 'a***@example.com'],
    ['a@b.com', 'a***@b.com'],
    ['first.last+tag@sub.example.co.uk', 'f***@sub.example.co.uk'],
    ['ÁlvarO@example.es', 'Á***@example.es'],
    ['😀x@example.com', '😀***@example.com'],
    // The last "@" splits, so a quoted local part cannot smuggle its tail past the mask.
    ['"we@ird"@example.com', '"***@example.com'],
  ])('%s -> %s', (input, expected) => {
    expect(maskEmail(input)).toBe(expected);
  });

  it.each(['', 'nope', '@example.com', 'x@'])('%j has no usable address -> ***', (input) => {
    expect(maskEmail(input)).toBe('***');
  });

  it('never reveals more than the first character of the local part', () => {
    const masked = maskEmail('supersecretname@example.com');
    expect(masked).not.toContain('supersecret');
    expect(masked.startsWith('s***@')).toBe(true);
  });
});
