import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { foldOnPhone } from '@/modules/widgetFold';

/**
 * UX redesign v2, city view (docs/design/ux-redesign-v2/03-city-view.md): the layout rules that cannot be seen in jsdom are
 * pinned as text, so a later edit that drops one fails here instead of on a phone.
 */
const root = resolve(__dirname, '..');
const read = (p: string): string => readFileSync(resolve(root, p), 'utf8');
const rows = read('src/styles/itinerary-rows.css');
const widgets = read('src/styles/city-widgets.css');
const city = read('src/styles/city.css');
const tripCity = read('src/styles/trip-city.css');
const today = read('src/styles/today-now.css');

describe('itinerary frame (shared by the demo pages and the trip view)', () => {
  it('is two panes from 1024px: a left column and a sticky map that fills the window', () => {
    const desktop = rows.slice(rows.indexOf('@media (min-width: 1024px)'));
    expect(desktop).toMatch(/\.city-page,\s*#view-city\s*\{[^}]*display:\s*grid/);
    expect(desktop).toMatch(/\.map-container\s*\{[^}]*position:\s*sticky/);
    expect(desktop).toMatch(/\.map-container\s*\{[^}]*height:\s*calc\(100dvh/);
    expect(city).toMatch(/\.city-page > \.map-container\s*\{[^}]*grid-column|grid-row:\s*1 \/ 4/);
    expect(tripCity).toMatch(/#view-city > \.map-container\s*\{[^}]*grid-row:\s*2 \/ 6/);
  });

  it('keeps the day bar sticky and the phone map at about 40% of the screen', () => {
    expect(rows).toMatch(/#view-city #day-selector\s*\{[^}]*position:\s*sticky/);
    expect(rows).toMatch(/clamp\(200px, 40svh, 360px\)/);
  });

  it('shows time as a leading tabular column and joins stops with a connector', () => {
    expect(rows).toMatch(/\.legend-item > \.legend-time\s*\{[^}]*font-variant-numeric:\s*tabular-nums/);
    expect(rows).toMatch(/\.legend-item:not\(\.is-optional\):has\(\+ \.legend-item:not\(\.is-optional\)\)::after/);
  });

  it('has a worded no-location state', () => {
    expect(rows).toMatch(/\.legend-nolocation\s*\{/);
  });
});

describe('Today card', () => {
  it('leads with a large tabular time, Directions as the primary action and right-aligned list times', () => {
    expect(today).toMatch(/\.today-now-time\s*\{[^}]*font-size:\s*var\(--jp-text-3xl\)[^}]*tabular-nums/);
    expect(today).toMatch(/\.today-now-actions \.btn-primary\s*\{[^}]*flex:\s*1 1 100%/);
    expect(today).toMatch(/\.today-place-time\s*\{[^}]*margin-inline-start:\s*auto/);
  });
});

describe('weather, news and events', () => {
  it('collapses an empty or failed card into a short, quiet one', () => {
    expect(widgets).toMatch(/\.widget-card:has\(\.widget-empty\)\s*\{[^}]*min-height:\s*0/);
    expect(widgets).toMatch(/\.widget-empty\.widget-error\s*\{[^}]*color:\s*var\(--jp-text-secondary\)/);
  });

  it('makes news and events disclosures in the trip page and in the demo widgets source', () => {
    const trip = read('trip.html');
    expect(trip.match(/<details class="widget-fold" open>/g)).toHaveLength(3); // weather, news, events: closed by foldAll() at every width
    expect(read('src/modules/widgets.ts').match(/<details class="widget-fold" open>/g)).toHaveLength(2);
  });

  describe('foldOnPhone', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
      document.body.innerHTML = '';
    });
    const setup = (matches: boolean): HTMLDetailsElement[] => {
      vi.stubGlobal('matchMedia', () => ({ matches }));
      document.body.innerHTML = '<details class="widget-fold" open></details><details class="widget-fold" open></details>';
      foldOnPhone();
      return [...document.querySelectorAll<HTMLDetailsElement>('details.widget-fold')];
    };
    it('closes them on a phone', () => {
      expect(setup(true).map((d) => d.open)).toEqual([false, false]);
    });
    it('leaves them open on a wide screen', () => {
      expect(setup(false).map((d) => d.open)).toEqual([true, true]);
    });
  });
});
