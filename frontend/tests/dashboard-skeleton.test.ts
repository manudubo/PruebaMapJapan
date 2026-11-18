// WP-01 (docs/design/mobile-ux-v2/WP-01-stable-load.md): a useful, stable load. The placeholders are in the HTML (no
// script needed), STATIC (no animation, no shimmer), SQUARE and without glyphs; they hold the room of what replaces
// them; the room for the "Upcoming" card is released from a rendering hint that two files must spell the same.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TODAY_ROOM_KEY, rememberTodayRoom } from '@/modules/todayRoom';
import { renderSkeletonCards, SKELETON_CARDS } from '@/pages/tripCards';

const ROOT = resolve(__dirname, '..');
const read = (rel: string): string => readFileSync(resolve(ROOT, rel), 'utf8');
const dashboardHtml = read('dashboard.html');
const tripHtml = read('trip.html');
const tripViewCss = read('src/styles/trip-view.css');

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

/** The rules of a stylesheet as [selector, body] pairs (no nested at-rules needed: skeleton rules are flat or in @media). */
function rules(css: string): Array<{ selector: string; body: string }> {
  const out: Array<{ selector: string; body: string }> = [];
  const re = /([^{}@]+)\{([^{}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(css.replace(/\/\*[\s\S]*?\*\//g, ''))) !== null) out.push({ selector: m[1]!.trim(), body: m[2]! });
  return out;
}

describe('dashboard.html carries the placeholders itself (D-01)', () => {
  const doc = parse(dashboardHtml);
  const grid = doc.getElementById('trips-grid')!;

  it('the trips grid is not hidden, is busy, and holds the static cards at the first paint', () => {
    expect(grid.hasAttribute('hidden')).toBe(false);
    expect(grid.getAttribute('aria-busy')).toBe('true');
    const cards = grid.querySelectorAll('.trip-card--skeleton');
    expect(cards).toHaveLength(SKELETON_CARDS);
    cards.forEach((c) => expect(c.getAttribute('aria-hidden')).toBe('true'));
  });

  it('the static cards are the same markup the script draws, so taking them over moves nothing', () => {
    const drawn = document.createElement('div');
    renderSkeletonCards(drawn);
    const strip = (el: Element): string => el.outerHTML;
    const staticCards = Array.from(grid.querySelectorAll('.trip-card--skeleton')).map(strip);
    const drawnCards = Array.from(drawn.querySelectorAll('.trip-card--skeleton')).map(strip);
    expect(staticCards.map((h) => h.replace(/\s+/g, ' ').replace(/> </g, '><'))).toEqual(
      drawnCards.map((h) => h.replace(/\s+/g, ' ').replace(/> </g, '><')),
    );
  });

  it('the room for the "Upcoming" card is a static block inside #today-widget, shown by default', () => {
    const widget = doc.getElementById('today-widget')!;
    expect(widget.hasAttribute('hidden')).toBe(false);
    expect(widget.querySelector('.skeleton.skeleton-today')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('the placeholders have no glyphs and no text (decorative, hidden from assistive tech)', () => {
    const text = [grid, doc.getElementById('today-widget')!].map((e) => e.textContent!.replace(/\s+/g, '')).join('');
    expect(text).toBe('');
  });
});

describe('trip.html keeps its placeholder, and the header rows keep their room while it loads (D-02)', () => {
  const doc = parse(tripHtml);

  it('a static skeleton is in the HTML, hidden from assistive tech', () => {
    const sk = doc.getElementById('trip-skeleton')!;
    expect(sk.getAttribute('aria-hidden')).toBe('true');
    expect(sk.querySelectorAll('.skeleton').length).toBeGreaterThan(0);
  });

  it('while the card is busy the summary row and the action row reserve their height', () => {
    const css = tripViewCss.replace(/\s+/g, ' ');
    expect(css).toMatch(/\.trip-page\[aria-busy='true'\] \.trip-stats\[hidden\] \{[^}]*min-height: 25px/);
    expect(css).toMatch(/\.trip-page\[aria-busy='true'\] \.trip-actions \{[^}]*min-height: 44px/);
  });
});

describe('every skeleton is static and square (owner rule: no animated shimmer, square corners)', () => {
  const all = rules(tripViewCss);
  const skeletonRules = all.filter((r) => /skeleton|#map:not\(\.leaflet-container\)/.test(r.selector));

  it('there are skeleton rules to check', () => {
    expect(skeletonRules.length).toBeGreaterThan(3);
  });

  it('none animates, transitions or carries a shimmer', () => {
    for (const r of skeletonRules) {
      expect(r.body, r.selector).not.toMatch(/animation|transition|shimmer|@keyframes/);
    }
    expect(tripViewCss).not.toMatch(/@keyframes\s+[\w-]*(skeleton|shimmer|pulse)/);
    expect(tripViewCss).not.toMatch(/animation:[^;]*(skeleton|shimmer|pulse)/);
  });

  it('the base block has square corners', () => {
    const base = all.find((r) => r.selector === '.skeleton')!;
    expect(base.body).toMatch(/border-radius:\s*0\b/);
  });

  it('the static markup in both pages adds no emoji and no pictograph', () => {
    const pict = /[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/u;
    const grid = parse(dashboardHtml).getElementById('trips-grid')!.outerHTML;
    const trip = parse(tripHtml).getElementById('trip-skeleton')!.outerHTML;
    expect(grid).not.toMatch(pict);
    expect(trip).not.toMatch(pict);
  });
});

describe('the room for the "Upcoming" card is released from a hint both files spell the same', () => {
  const script = (): string => {
    const m = /<script>([\s\S]*?)<\/script>/.exec(dashboardHtml.slice(dashboardHtml.indexOf('<head>')))!;
    return m[1]!;
  };

  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute('data-no-today');
  });
  afterEach(() => vi.restoreAllMocks());

  it('the key in the inline script is the one the module writes', () => {
    expect(script()).toContain(`'${TODAY_ROOM_KEY}'`);
  });

  it('there is exactly one inline script (the CSP allows one hash per page)', () => {
    const bodies = [...dashboardHtml.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type=)[^>]*>([\s\S]*?)<\/script>/g)];
    expect(bodies).toHaveLength(1);
  });

  it('"0" (the last list had no card) drops the room; "1" and unknown keep it', () => {
    new Function(script())();
    expect(document.documentElement.hasAttribute('data-no-today')).toBe(false);
    window.localStorage.setItem(TODAY_ROOM_KEY, '1');
    new Function(script())();
    expect(document.documentElement.hasAttribute('data-no-today')).toBe(false);
    rememberTodayRoom(false);
    expect(window.localStorage.getItem(TODAY_ROOM_KEY)).toBe('0');
    new Function(script())();
    expect(document.documentElement.hasAttribute('data-no-today')).toBe(true);
  });

  it('blocked storage neither throws nor drops the room', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(() => new Function(script())()).not.toThrow();
    expect(document.documentElement.hasAttribute('data-no-today')).toBe(false);
    vi.restoreAllMocks();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(() => rememberTodayRoom(true)).not.toThrow();
  });

  it('only the placeholder is hidden by the flag: a real card that arrives anyway shows', () => {
    const css = tripViewCss.replace(/\s+/g, ' ');
    expect(css).toMatch(/html\[data-no-today\] #today-widget:has\(> \.skeleton-today\) \{ display: none; \}/);
  });
});

describe('status chips are out of the flow, so they never move the page (D-01, D-11)', () => {
  const trip = tripViewCss.replace(/\s+/g, ' ');

  it('"Checking sign-in" is fixed above the bottom bar', () => {
    expect(trip).toMatch(/\.auth-pending \{[^}]*position: fixed;[^}]*bottom: calc\(var\(--jp-bottomnav-h, 0px\) \+ 16px\)/);
  });

  it('the "taking longer than usual" notice is fixed above the bottom bar, and the sign-in line steps aside for it', () => {
    expect(trip).toMatch(/\.trips-notice \{[^}]*position: fixed;[^}]*bottom: calc\(var\(--jp-bottomnav-h, 0px\) \+ 16px\)/);
    expect(trip).toMatch(/main:has\(\.trips-notice\) > \.auth-pending \{ display: none; \}/);
  });
});
