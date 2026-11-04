import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../src/styles/trip-edit.css'), 'utf8');

describe('editor form controls', () => {
  it('keeps the search icon clear of the text even inside a .form-group', () => {
    // `.form-group input` (padding 10px 12px) would otherwise win and put the placeholder under the icon.
    expect(css).toMatch(/\.place-input-wrap > \.place-input\s*\{[^}]*padding:\s*10px 40px 10px 38px/);
  });

  it('draws one chevron for the editor selects, away from the border, with a forced-colours fallback', () => {
    const rule = /\.te select:not\(\[multiple\]\):not\(\[size\]\)\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).toContain('appearance: none');
    expect(rule).toMatch(/padding-right:\s*38px/);
    expect(rule).toMatch(/background-position:\s*calc\(100% - 19px\) 50%,\s*calc\(100% - 14px\) 50%/);
    // No image and no url(): the CSP is unchanged.
    expect(rule).not.toContain('url(');
    expect(css).toMatch(/@media \(forced-colors: active\)\s*\{\s*\.te select/);
  });
});
