// The search field sits inside the nav row (a slotted <search-bar>), as an icon square of --jp-control-h. It used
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

  it('is never a fixed overlay outside phones: collapsed it is a box in the nav row, expanded it is absolute inside it', () => {
    expect(withoutMedia(css)).not.toMatch(/position:\s*fixed/);
    expect(withoutMedia(css)).toMatch(/\.search-container\.expanded\s*\{[^}]*position:\s*absolute/);
  });

  it('keeps a fixed square of the control height in the row, so opening the field does not move its neighbours', () => {
    // docs/practices/controls.md: the icon button is --jp-control-h square (40px, 44px on touch), no border at rest.
    const host = /:host\s*\{([^}]*)\}/.exec(withoutMedia(css))?.[1] ?? '';
    expect(host).toMatch(/width:\s*var\(--jp-control-h\)/);
    expect(host).toMatch(/height:\s*var\(--jp-control-h\)/);
  });

  it('the wide layout starts at 1000px; the max-width queries are the phone sheet (below 600px) and the bottom-bar condition that hides the collapsed field (up to 640px)', () => {
    const media = [...css.matchAll(/@media\s*\(min-width:\s*(\d+)px\)/g)].map((m) => Number(m[1]));
    expect(media).toEqual([1000]);
    const max = [...css.matchAll(/@media\s*\(max-width:\s*(\d+)px\)/g)].map((m) => Number(m[1]));
    // 640: the bottom-bar condition (WP-18, compound query, checked below); 599: the phone sheet.
    expect(max).toEqual([640, 599]);
    expect(css).toMatch(/@media \(max-width: 640px\) and \(min-height: 501px\), \(max-width: 640px\) and \(orientation: portrait\)/);
  });

  it('phones: the open search is a full-screen sheet (dvh with a vh fallback, above the keyboard and the home bar)', () => {
    const phone = /@media\s*\(max-width:\s*599px\)\s*\{([\s\S]*?)\n\}\n/.exec(css)?.[1] ?? '';
    expect(phone).toMatch(/position:\s*fixed/);
    expect(phone).toMatch(/height:\s*100vh;\s*height:\s*100dvh/);
    expect(phone).toMatch(/var\(--jp-kb,\s*0px\)/);
    expect(phone).toMatch(/var\(--jp-safe-bottom,\s*0px\)/);
    // Every vh declaration is a fallback that a dvh one follows.
    expect((css.match(/\d\s?vh\b/g) ?? []).length).toBe((css.match(/\d\s?dvh\b/g) ?? []).length);
  });

  it('uses logical properties so RTL mirrors correctly', () => {
    const physical = css.match(/(^|[\s;{])(left|right):\s*\d/gm) ?? [];
    expect(physical).toEqual([]);
    expect(css).toMatch(/inset-inline-end/);
    expect(css).toMatch(/inset-inline-start/);
  });

  it('keeps the tap target at least 44x44', () => {
    // --jp-control-h is 44px under (pointer: coarse) in core.css; the field fills its wrapper, which has that height.
    expect(css).toMatch(/\.search-input-wrapper\s*\{[^}]*height:\s*var\(--jp-control-h\)/);
    expect(css).toMatch(/\.search-input\s*\{[^}]*height:\s*100%/);
    expect(css).toMatch(/\.search-container\s*\{[^}]*width:\s*var\(--jp-control-h\)/);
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
