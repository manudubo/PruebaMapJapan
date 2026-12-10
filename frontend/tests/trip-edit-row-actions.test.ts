import { accessOf } from '@/modules/collaboration';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EditorStore, type EditorApi } from '@/pages/trip-edit/store';
import { SaveQueue } from '@/pages/trip-edit/saveQueue';
import { PlaceSearch } from '@/pages/trip-edit/placeSearch';
import { menuScrollDelta } from '@/pages/trip-edit/views/activityRow';
import { mountCityView } from '@/pages/trip-edit/views/cityView';
import type { ViewCtx } from '@/pages/trip-edit/views/types';
import type { ApiTrip } from '@/types';

/**
 * The compact place row (WP-05): up, down, move-to-day and delete open as a menu from "More" in a narrow list, and the
 * button alternative to dragging (WCAG 2.5.7) stays reachable in both layouts. Layout numbers (94px at 390px) are
 * measured in tests/e2e/mobile-editor-layout.spec.ts; here the DOM contract and the CSS guard rails.
 */

const trip = (): ApiTrip => ({
  id: '1', user_id: '1', name: 'T', description: null, start_date: '2026-02-22', end_date: '2026-02-24',
  cover_image_url: null, is_public: false, public_slug: null,
  destinations: [{ id: '5', trip_id: '1', city_name: 'Kyoto', country: 'Japan', start_date: '2026-02-22', end_date: '2026-02-24', lat: 35, lng: 135, zoom_level: 12, order_index: 0, days: [] }],
});

function setup() {
  let n = 100;
  const api = new Proxy({}, { get: () => vi.fn(async () => ({ id: n++ })) }) as unknown as EditorApi;
  const store = new EditorStore(trip(), api, new SaveQueue({ retryDelaysMs: [] }), { debounceMs: 10 });
  const ctx: ViewCtx = {
    store, go: vi.fn(),
    createSearch: () => new PlaceSearch({ search: async () => [], mode: 'direct' }),
    pickOnMap: vi.fn(), isPicking: () => false, focusOnMap: vi.fn(), isNew: false,
    createTrip: vi.fn(async () => {}),
    tripPageUrl: (id) => `https://x/trip.html?tripId=${id}`,
    publicPageUrl: (s) => `https://x/trip.html?slug=${s}`,
    copyText: vi.fn(async () => true),
    highlight: vi.fn(),
    access: accessOf(null),
    confirmDeleteTrip: vi.fn(),
  };
  const dest = store.trip.destinations[0]!;
  const view = mountCityView(ctx, dest._key, null);
  document.body.append(view.el);
  for (const name of ['Alpha', 'Beta', 'Gamma']) store.addActivity(dest._key, '2026-02-22', { name, lat: 35, lng: 135 });
  view.update({ kind: 'structure' });
  // The editor re-renders the view when the store reports a change.
  store.subscribe((e) => view.update(e));
  return { store, view };
}

const rows = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('#activity-list > li')];
const names = (): string[] => rows().map((r) => (r.querySelector('[data-role="name"]') as HTMLInputElement).value);
const role = (row: HTMLElement, r: string): HTMLElement => row.querySelector<HTMLElement>(`[data-role="${r}"]`)!;

beforeEach(() => { document.body.innerHTML = ''; });
afterEach(() => { vi.restoreAllMocks(); });

describe('place row menu', () => {
  it('has More, Details, and the four actions as real buttons with words next to the icons', () => {
    setup();
    const row = rows()[1]!;
    expect(role(row, 'more').getAttribute('aria-expanded')).toBe('false');
    expect(role(row, 'more').getAttribute('aria-controls')).toBe(row.querySelector('.te-act-extra')!.id);
    for (const r of ['up', 'down', 'delete']) {
      const b = role(row, r);
      expect(b.tagName).toBe('BUTTON');
      expect(b.getAttribute('aria-label'), r).toContain('Beta');
      expect(b.querySelector('.te-btn-text')?.textContent?.trim(), r).toBeTruthy();
    }
    expect(role(row, 'move-day').tagName).toBe('SELECT');
    expect(row.querySelector('.te-act-extra')!.getAttribute('role')).toBe('group');
  });

  it('V4-04: the marker is not a tab stop and "Show on the map" is a button of the row actions with the same effect', () => {
    const { view } = setup();
    void view;
    const row = rows()[1]!;
    expect(role(row, 'num').getAttribute('tabindex')).toBe('-1');
    const btn = role(row, 'show-on-map') as HTMLButtonElement;
    expect(btn.tagName).toBe('BUTTON');
    expect(btn.disabled).toBe(false);
    expect(btn.getAttribute('aria-label')).toContain('Beta');
    expect(row.querySelector('.te-act-extra')!.contains(btn)).toBe(true);
    const css = readFileSync(resolve(__dirname, '../src/styles/trip-edit-activity.css'), 'utf8');
    expect(css).toMatch(/\.te-num \{ grid-area: 2 \/ 2; pointer-events: none; \}/);
  });

  it('More toggles the menu, Escape closes it and returns focus to More', () => {
    setup();
    const row = rows()[0]!;
    role(row, 'more').click();
    expect(row.classList.contains('is-menu-open')).toBe(true);
    expect(role(row, 'more').getAttribute('aria-expanded')).toBe('true');
    role(row, 'up').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(row.classList.contains('is-menu-open')).toBe(false);
    expect(document.activeElement).toBe(role(row, 'more'));
  });

  it('a press outside the row closes the menu, a press inside does not', () => {
    setup();
    const row = rows()[0]!;
    role(row, 'more').click();
    row.querySelector('.te-act-extra')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(row.classList.contains('is-menu-open')).toBe(true);
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(row.classList.contains('is-menu-open')).toBe(false);
    expect(role(row, 'more').getAttribute('aria-expanded')).toBe('false');
  });

  it('moving a place with the buttons reorders without dragging (WCAG 2.5.7)', () => {
    const { store } = setup();
    expect(names()).toEqual(['Alpha', 'Beta', 'Gamma']);
    role(rows()[1]!, 'up').click();
    expect(names()).toEqual(['Beta', 'Alpha', 'Gamma']);
    role(rows()[1]!, 'down').click();
    expect(names()).toEqual(['Beta', 'Gamma', 'Alpha']);
    expect(store.trip.destinations[0]!.days[0]!.activities.map((a) => a.name)).toEqual(['Beta', 'Gamma', 'Alpha']);
    expect((role(rows()[0]!, 'up') as HTMLButtonElement).disabled).toBe(true);
    expect((role(rows()[2]!, 'down') as HTMLButtonElement).disabled).toBe(true);
  });

  it('delete closes the menu and removes the place', () => {
    setup();
    role(rows()[0]!, 'more').click();
    role(rows()[0]!, 'delete').click();
    expect(names()).toEqual(['Beta', 'Gamma']);
  });

  it('keeps the grip for pointer and touch dragging', () => {
    setup();
    expect(role(rows()[0]!, 'grip').getAttribute('aria-label')).toContain('Alpha');
  });

  it('the name field asks for word capitals and a "next" key', () => {
    setup();
    const name = role(rows()[0]!, 'name');
    expect(name.getAttribute('autocapitalize')).toBe('words');
    expect(name.getAttribute('enterkeyhint')).toBe('next');
  });
});

const css = (file: string): string => readFileSync(resolve(__dirname, '..', 'src/styles', file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('editor stylesheets', () => {
  const sheets = ['trip-edit.css', 'trip-edit-activity.css', 'trip-edit-transit.css', 'trip-edit-share.css', 'budget.css'];

  it('use no 100vh: the dynamic and small viewport units follow the browser bars', () => {
    for (const f of sheets) expect(css(f), f).not.toMatch(/100vh/);
  });

  it('gate every :hover inside @media (hover: hover)', () => {
    for (const f of sheets) {
      for (const line of css(f).split('\n').filter((l) => l.includes(':hover'))) {
        expect(line, `${f}: ${line.trim()}`).toMatch(/@media \(hover: hover\)/);
      }
    }
  });

  it('read the bottom bar and keyboard variables with a fallback', () => {
    const all = sheets.map(css).join('\n');
    for (const m of all.matchAll(/var\(--jp-(kb|bottomnav-h)\s*([,)])/g)) expect(m[2], m[0]).toBe(',');
    expect(all).toMatch(/\.te-snackbar[^}]*--jp-kb/s);
  });

  it('keep up and down reachable in the compact row (menu, not display: none)', () => {
    const activity = css('trip-edit-activity.css');
    expect(activity).toMatch(/@container te-acts \(max-width: 479px\)/);
    expect(activity).not.toMatch(/\[data-role="(up|down)"\][^}]*display:\s*none/);
    expect(activity).toMatch(/\.te-act\.is-menu-open \.te-act-extra \{ display: flex; \}/);
  });

  it('use the type tokens, not 10px or 11px literals', () => {
    for (const f of sheets) expect(css(f), f).not.toMatch(/font-size:\s*1[01]px/);
  });

  it('switch to two panes from 640px in landscape and from 960px in portrait', () => {
    const shell = css('trip-edit.css');
    expect(shell).toContain('@media (min-width: 960px), (min-width: 640px) and (orientation: landscape)');
    expect(shell).toContain('@media (min-width: 640px) and (max-width: 959px) and (orientation: portrait)');
  });
});

describe('menu above the bottom bar (D-05)', () => {
  // 390x844, bottom bar 56px: the menu may end at 844 - 56 - 8 = 780.
  it('scrolls by what the menu overflows plus the 8px gap, and by nothing when it fits', () => {
    expect(menuScrollDelta(866, 640, 844, 56)).toBe(866 - 780);
    expect(menuScrollDelta(780, 600, 844, 56)).toBe(0);
    expect(menuScrollDelta(500, 300, 844, 56)).toBe(0);
  });

  it('never pushes the More button off the top, and accounts for the keyboard and the home indicator', () => {
    expect(menuScrollDelta(900, 50, 400, 56)).toBe(42); // More keeps 8px from the top
    expect(menuScrollDelta(900, 4, 400, 56)).toBe(0);
    expect(menuScrollDelta(600, 300, 800, 300)).toBe(600 - 492); // a 300px keyboard
  });

  it('opening the menu scrolls the page when the menu overflows the visible area', () => {
    setup();
    const row = rows()[2]!;
    const extra = row.querySelector<HTMLElement>('.te-act-extra')!;
    const more = role(row, 'more');
    // jsdom has no layout: the probe that resolves the bottom bar height (a fixed element) is 56px, as measured.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this === extra) return { bottom: 866, top: 734 } as DOMRect;
      if (this === more) return { top: 640 } as DOMRect;
      return { height: (this as HTMLElement).style.position === 'fixed' ? 56 : 0 } as DOMRect;
    });
    vi.stubGlobal('innerHeight', 844);
    const scrollBy = vi.fn();
    window.scrollBy = scrollBy as unknown as typeof window.scrollBy;
    role(row, 'more').click();
    expect(scrollBy).toHaveBeenCalledWith({ top: 86, behavior: 'auto' });
    vi.unstubAllGlobals();
  });

  it('separates the destructive Delete from Move down by 8px in the menu', () => {
    expect(css('trip-edit-activity.css')).toMatch(/\.te-act-extra \[data-role="delete"\] \{ margin-top: 8px; \}/);
  });
});
