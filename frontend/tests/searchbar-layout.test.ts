// The search field sits inside the nav row (a slotted <search-bar>), as a 46px icon square. It used
// to be a second row under the nav (and, before that, a fixed overlay that covered page content on
// phones). Layout is only measurable in a real browser (tests/e2e/qa-followup.spec.ts, mobile-layout);
// these checks pin the CSS contract in jsdom.
import { describe, it, expect, beforeAll } from 'vitest';

let css = '';

beforeAll(async () => {
  await import('@/components/SearchBar');
  const el = document.createElement('search-bar');
  document.body.appendChild(el);
  css = el.shadowRoot?.querySelector('style')?.textContent ?? '';
});

/** Remove every @media block so we can inspect the base (narrow) rules alone. */
function withoutMedia(text: string): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const at = text.indexOf('@media', i);
    if (at === -1) { out += text.slice(i); break; }
    out += text.slice(i, at);
    let depth = 0;
    let j = text.indexOf('{', at);
    for (; j < text.length; j++) {
      if (text[j] === '{') depth++;
      else if (text[j] === '}' && --depth === 0) break;
    }
    i = j + 1;
  }
  return out;
}

describe('SearchBar layout contract', () => {
  it('renders styles', () => {
    expect(css).toContain(':host');
  });

  it('is never a fixed overlay: collapsed it is a box in the nav row, expanded it is absolute inside it', () => {
    expect(css).not.toMatch(/position:\s*fixed/);
    expect(withoutMedia(css)).toMatch(/\.search-container\.expanded\s*\{[^}]*position:\s*absolute/);
  });

  it('keeps a fixed 46px square in the row, so opening the field does not move its neighbours', () => {
    const host = /:host\s*\{([^}]*)\}/.exec(withoutMedia(css))?.[1] ?? '';
    expect(host).toMatch(/width:\s*46px/);
    expect(host).toMatch(/height:\s*46px/);
  });

  it('only changes layout with min-width queries (phone first), and the wide layout starts at 1000px', () => {
    const media = [...css.matchAll(/@media\s*\(min-width:\s*(\d+)px\)/g)].map((m) => Number(m[1]));
    expect(media).toEqual([1000]);
    expect(css).not.toMatch(/@media\s*\(max-width/);
  });

  it('uses logical properties so RTL mirrors correctly', () => {
    const physical = css.match(/(^|[\s;{])(left|right):\s*\d/gm) ?? [];
    expect(physical).toEqual([]);
    expect(css).toMatch(/inset-inline-end/);
    expect(css).toMatch(/inset-inline-start/);
  });

  it('keeps the tap target at least 44x44', () => {
    expect(css).toMatch(/\.search-input\s*\{[^}]*height:\s*44px/);
    const w = /\.search-container\s*\{[^}]*width:\s*(\d+)px/.exec(css);
    expect(Number(w?.[1])).toBeGreaterThanOrEqual(46); // 44px + 1px border each side
  });

  it('shows a visible focus ring on the field (the input itself has no outline)', () => {
    expect(css).toMatch(/\.search-input-wrapper:focus-within\s*\{[^}]*outline:\s*var\(--jp-focus-ring\)/);
  });

  it('keeps box styles off :host (the page universal reset zeroes :host padding)', () => {
    const host = /:host\s*\{([^}]*)\}/.exec(withoutMedia(css))?.[1] ?? '';
    expect(host).not.toMatch(/padding|margin/);
  });

  it('uses the page tokens, not hard-coded colours or sizes', () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/rgba?\(/);
    expect(css).not.toMatch(/transition:\s*all/);
    expect(css).not.toMatch(/font-size:\s*\d+px/);
  });
});
