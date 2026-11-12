import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderTripCard } from '@/pages/tripCards';
import type { ApiTrip } from '@/types';

/**
 * WP-08 / P5 (docs/design/mobile-enhancement): trip cards with their primary actions at the thumb, labels that
 * keep 4.5:1 in light and dark, metadata at 13px, no 11px literals, hover only where there is a hover, space
 * reserved on trip.html while the trip loads, and the map / widget / campaign code kept out of the first load.
 */
const root = resolve(__dirname, '..');
const read = (p: string): string => readFileSync(resolve(root, p), 'utf8');
const tripCss = read('src/styles/trip-view.css');
const mainCss = read('src/styles/core.css');

const NOW = new Date(2027, 1, 10, 12);
const trip = (over: Partial<ApiTrip> = {}): ApiTrip => ({
  id: '5', user_id: 'u', name: 'Japan', description: null, start_date: '2027-03-01', end_date: '2027-03-08',
  cover_image_url: null, is_public: true, public_slug: null, destinations: [], ...over,
});

// ---------------------------------------------------------------------------
// Colour helpers (same maths as ui-contrast-tokens.test.ts)
// ---------------------------------------------------------------------------
type RGBA = [number, number, number, number];
function parse(color: string): RGBA {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color);
  if (hex) {
    let h = hex[1]!;
    if (h.length === 3) h = [...h].map((c) => c + c).join('');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1];
  }
  const m = /^rgba?\(([^)]+)\)$/.exec(color)!;
  const p = m[1]!.split(',').map((x) => parseFloat(x));
  return [p[0]!, p[1]!, p[2]!, p[3] ?? 1];
}
const over = (fg: RGBA, bg: RGBA): RGBA => [
  fg[0] * fg[3] + bg[0] * (1 - fg[3]), fg[1] * fg[3] + bg[1] * (1 - fg[3]), fg[2] * fg[3] + bg[2] * (1 - fg[3]), 1,
];
const lum = ([r, g, b]: RGBA): number => {
  const f = (c: number): number => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const ratio = (a: RGBA, b: RGBA): number => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};
function tokens(selector: RegExp): Record<string, string> {
  const m = selector.exec(mainCss)!;
  const start = mainCss.indexOf('{', m.index) + 1;
  const end = mainCss.indexOf('\n}', start);
  const out: Record<string, string> = {};
  for (const d of mainCss.slice(start, end).matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) out[d[1]!] = d[2]!.trim();
  return out;
}
const light = tokens(/^:root\s*\{/m);
const dark = { ...light, ...tokens(/^\[data-theme="dark"\]\s*\{/m) };
const themes = { light, dark } as const;
const value = (theme: Record<string, string>, name: string): string => {
  let v = theme[name]!;
  for (let i = 0; i < 5 && v.startsWith('var('); i++) v = theme[/var\((--[a-z0-9-]+)/.exec(v)![1]!]!;
  return v;
};

/** The declarations of the first rule whose selector is exactly `selector`. */
function ruleBody(css: string, selector: string): string {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|\\})\\s*${esc}\\s*\\{([^}]*)\\}`, 'm').exec(css);
  if (!m) throw new Error(`rule not found: ${selector}`);
  return m[1]!;
}
const decl = (body: string, prop: string): string | undefined =>
  new RegExp(`(?:^|[;\\s])${prop}\\s*:\\s*([^;]+);?`).exec(body)?.[1]?.trim();

describe('trip card actions', () => {
  it('View (primary) and Edit sit together at the bottom of the card, both real links, no nesting', () => {
    const card = renderTripCard(trip(), NOW);
    const actions = card.querySelector('.trip-card-actions')!;
    const links = [...actions.querySelectorAll('a')];
    expect(links.map((a) => a.className.includes('trip-card-view') ? 'view' : 'edit')).toEqual(['view', 'edit']);
    expect(links[0]!.getAttribute('href')).toBe('trip.html?tripId=5');
    expect(links[0]!.className).toContain('btn-primary');
    expect(links[0]!.textContent).toBe('View');
    expect(links[0]!.getAttribute('aria-label')).toBe('View Japan');
    expect(links[1]!.getAttribute('href')).toBe('trip-edit.html?tripId=5');
    expect(card.querySelectorAll('a a')).toHaveLength(0);
    // The card body is before the actions, so the actions are the last thing in the card.
    expect(card.lastElementChild).toBe(actions);
  });

  it('the action buttons keep a 44px target and share the row', () => {
    const body = ruleBody(tripCss, '.trip-card-actions .btn');
    expect(decl(body, 'min-height')).toBe('44px');
    expect(decl(body, 'flex')).toBeDefined();
  });
});

describe('trip card text', () => {
  it('metadata and counts are 13px (--jp-text-sm), not 12px', () => {
    expect(decl(ruleBody(tripCss, '.trip-card-meta'), 'font-size')).toBe('var(--jp-text-sm)');
    expect(decl(ruleBody(tripCss, '.trip-card-when'), 'font-size')).toBe('var(--jp-text-sm)');
    expect(decl(ruleBody(tripCss, '.trip-card-badge'), 'font-size')).toBe('var(--jp-text-sm)');
    expect(mainCss).toMatch(/--jp-text-sm:\s*13px/);
  });

  it('trip-view.css has no 10px or 11px font-size literal left', () => {
    expect(tripCss).not.toMatch(/font-size:\s*1[01]px/);
  });

  it.each(['public', 'phase'])('the %s badge keeps 4.5:1 for white text even over a white cover image (worst case)', (kind) => {
    const base = parse(decl(ruleBody(tripCss, '.trip-card-badge'), 'background')!);
    const own = kind === 'public' ? parse(decl(ruleBody(tripCss, '.trip-card-badge--public'), 'background')!) : base;
    for (const cover of [[255, 255, 255, 1], [0, 0, 0, 1]] as RGBA[]) {
      expect(ratio(parse('#fff'), over(own, cover))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(Object.keys(themes) as Array<keyof typeof themes>)('"In N days" text keeps 4.5:1 on the card surface in %s', (name) => {
    const theme = themes[name];
    const fg = parse(value(theme, '--jp-accent-text'));
    const surface = parse(value(theme, '--jp-surface'));
    expect(decl(ruleBody(tripCss, ".trip-card-when[data-phase='upcoming']"), 'color')).toBe('var(--jp-accent-text)');
    expect(ratio(fg, surface)).toBeGreaterThanOrEqual(4.5);
    // The header chip is the same label on a tint of the accent over the surface.
    const chipBg = over(parse(value(theme, '--jp-accent-subtle')), surface);
    expect(decl(ruleBody(tripCss, ".trip-chip[data-phase='upcoming']"), 'color')).toBe('var(--jp-accent-text)');
    expect(ratio(fg, chipBg)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('hover only where there is a hover', () => {
  /** Every style rule with the at-rule preludes around it (comments dropped), as in ui-hover-gating.test.ts. */
  function rules(css: string): { selector: string; stack: string[] }[] {
    const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const out: { selector: string; stack: string[] }[] = [];
    const stack: string[] = [];
    let start = 0;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '{') {
        const prelude = text.slice(start, i).trim();
        if (prelude.startsWith('@')) stack.push(prelude);
        else { out.push({ selector: prelude, stack: [...stack] }); i = text.indexOf('}', i); }
        start = i + 1;
      } else if (ch === '}') { stack.pop(); start = i + 1; } else if (ch === ';' && stack.length === 0) start = i + 1;
    }
    return out;
  }

  it.each(['src/styles/trip-view.css', 'src/styles/dashboard.css'])('%s: every :hover rule is inside @media (hover: hover)', (file) => {
    const hovers = rules(read(file)).filter((r) => /:hover\b/.test(r.selector));
    if (file.endsWith('trip-view.css')) expect(hovers.length).toBeGreaterThan(0);
    const loose = hovers.filter((r) => !r.stack.some((s) => /^@media\s*\(hover:\s*hover\)/.test(s)));
    expect(loose.map((r) => r.selector)).toEqual([]);
  });

  it('the focus-within highlight of a card is not hidden behind the hover query', () => {
    const r = rules(tripCss).find((x) => x.selector.includes('.trip-card:focus-within'));
    expect(r?.stack).toEqual([]);
  });
});

describe('trip.html reserves the space of the loaded trip (CLS)', () => {
  it('while the card is busy it is a screen tall and the back link, chip and description keep their rows', () => {
    expect(tripCss).toMatch(/\.trip-page\[aria-busy='true'\]\s*\{[^}]*min-height:\s*100svh/);
    for (const sel of ['.trip-back[hidden]', '.trip-chip[hidden]', '.trip-description[hidden]']) {
      expect(tripCss).toContain(`.trip-page[aria-busy='true'] ${sel}`);
    }
    expect(read('trip.html')).toMatch(/id="trip-card"[^>]*aria-busy="true"/);
  });

  it('the map slot is a visible placeholder until Leaflet has set the container up', () => {
    expect(tripCss).toMatch(/\.trip-view #map:not\(\.leaflet-container\)\s*\{[^}]*background/);
  });
});

describe('code that stays out of the first load', () => {
  const staticImports = (file: string): string[] =>
    [...read(file).matchAll(/^import\s+(?!type\b)[^;]*?from\s+'([^']+)'/gms)].map((m) => m[1]!);
  const sideEffectImports = (file: string): string[] => [...read(file).matchAll(/^import\s+'([^']+)'/gm)].map((m) => m[1]!);

  it('trip page: Leaflet, the maps, declutter, weather and news are dynamic imports', () => {
    const eager = [...staticImports('src/pages/tripDetail.ts'), ...sideEffectImports('src/pages/tripDetail.ts')];
    for (const lazy of ['leaflet', 'leaflet/dist/leaflet.css', '@/modules/baseMap', '@/modules/overviewMap', '@/modules/declutter', '@/modules/tripWeather', '@/modules/cityFeed', '@/modules/calendarPanel', '@/modules/icsExport']) {
      expect(eager, lazy).not.toContain(lazy);
      if (lazy !== 'leaflet' && lazy !== 'leaflet/dist/leaflet.css' && lazy !== '@/modules/icsExport') {
        expect(read('src/pages/tripDetail.ts'), lazy).toContain(`import('${lazy}')`);
      }
    }
  });

  it('dashboard: the passkey campaign and the search index load on demand', () => {
    const eager = staticImports('src/pages/dashboard.ts');
    expect(eager).not.toContain('@/modules/passkeyCampaign');
    expect(eager).not.toContain('@/modules/search');
    expect(read('src/pages/dashboard.ts')).toContain("import('@/modules/passkeyCampaign')");
  });
});
