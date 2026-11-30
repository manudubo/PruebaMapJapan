// FEWER-DOCUMENTS-SESSION-CHECKS.md, phase 1: the editor can be unmounted inside a document that goes on living.
// The real mountEditor on the real trip-edit.html body; every listener it (or a module it loads) puts on window,
// document or a MediaQueryList must be gone after dispose(), and a second mount must not double anything.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { mountEditor, type EditorDeps } from '@/pages/trip-edit/app';
import { PlaceSearch } from '@/pages/trip-edit/placeSearch';
import type { ApiTrip } from '@/types';

const BODY = (() => {
  const html = readFileSync(resolve(__dirname, '..', 'trip-edit.html'), 'utf8');
  return html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
})();

const trip: ApiTrip = {
  id: '1', user_id: '1', name: 'Japan', description: null, start_date: '2026-02-22', end_date: '2026-03-24',
  cover_image_url: null, is_public: false, public_slug: null, destinations: [], transits: [],
};

function deps(): EditorDeps {
  const noop = vi.fn(async () => ({}));
  return {
    api: new Proxy({}, { get: () => noop }) as unknown as EditorDeps['api'],
    fetchTrip: vi.fn(async () => trip),
    makeTrip: vi.fn(async () => trip),
    createSearch: () => new PlaceSearch({ search: async () => [] }),
  };
}

interface Reg { target: EventTarget; type: string; fn: unknown; capture: boolean; signal?: AbortSignal; removed: boolean; where: string }
let regs: Reg[] = [];
const restore: Array<() => void> = [];

/** Record add/removeEventListener on window, document and every MediaQueryList for the length of a test. */
function track(): void {
  const wrap = (proto: EventTarget): void => {
    const add = proto.addEventListener;
    const rem = proto.removeEventListener;
    proto.addEventListener = function (this: EventTarget, type: string, fn: unknown, opt?: boolean | AddEventListenerOptions) {
      const o = typeof opt === 'object' ? opt : { capture: opt === true };
      regs.push({ target: this, type, fn, capture: !!o.capture, signal: o.signal, removed: false, where: new Error().stack ?? '' });
      return (add as (...a: unknown[]) => void).call(this, type, fn, opt);
    } as typeof proto.addEventListener;
    proto.removeEventListener = function (this: EventTarget, type: string, fn: unknown, opt?: boolean | EventListenerOptions) {
      const capture = typeof opt === 'object' ? !!opt.capture : opt === true;
      for (const r of regs) if (r.target === this && r.type === type && r.fn === fn && r.capture === capture) r.removed = true;
      return (rem as (...a: unknown[]) => void).call(this, type, fn, opt);
    } as typeof proto.removeEventListener;
    restore.push(() => { proto.addEventListener = add; proto.removeEventListener = rem; });
  };
  // vitest's jsdom environment gives `window` its own addEventListener (the prototype's is not the one called): patch the object.
  wrap(window);
  wrap(Document.prototype as unknown as EventTarget);
  // MediaQueryList objects are made one per matchMedia() call: track each instance as it is handed out.
  const original = window.matchMedia;
  const mql = (q: string): MediaQueryList => {
    const base = original
      ? original.call(window, q)
      : ({ matches: false, media: q, onchange: null, addListener() {}, removeListener() {}, dispatchEvent: () => false, addEventListener() {}, removeEventListener() {} } as unknown as MediaQueryList);
    const add = base.addEventListener.bind(base);
    const rem = base.removeEventListener.bind(base);
    base.addEventListener = ((type: string, fn: unknown, opt?: boolean | AddEventListenerOptions) => {
      const o = typeof opt === 'object' ? opt : { capture: opt === true };
      regs.push({ target: base, type, fn, capture: !!o.capture, signal: o.signal, removed: false, where: new Error().stack ?? '' });
      (add as (...a: unknown[]) => void)(type, fn, opt);
    }) as typeof base.addEventListener;
    base.removeEventListener = ((type: string, fn: unknown, opt?: boolean | EventListenerOptions) => {
      const capture = typeof opt === 'object' ? !!opt.capture : opt === true;
      for (const r of regs) if (r.target === base && r.type === type && r.fn === fn && r.capture === capture) r.removed = true;
      (rem as (...a: unknown[]) => void)(type, fn, opt);
    }) as typeof base.removeEventListener;
    return base;
  };
  window.matchMedia = mql as typeof window.matchMedia;
  restore.push(() => { window.matchMedia = original; });
}

/** window (jsdom hands out a different object for `this` than the `window` global), document, or a MediaQueryList. */
const isPageTarget = (t: EventTarget): boolean =>
  t === window || t === document || (t as { window?: unknown }).window === t || 'matches' in (t as object);

/**
 * Listeners added to the page-level targets that are still registered. jsdom's own selector engine (nwsapi) puts two
 * `document` listeners the first time anything calls querySelector: not the editor's, so they are left out.
 */
const live = (): Reg[] =>
  regs.filter((r) => !r.where.includes('nwsapi') && isPageTarget(r.target) && !r.removed && !r.signal?.aborted);

beforeEach(() => {
  regs = [];
  document.body.innerHTML = BODY;
  window.history.replaceState(null, '', '/PruebaMapJapan/trip-edit.html?tripId=1#route');
  track();
});

afterEach(() => {
  restore.splice(0).reverse().forEach((f) => f());
  document.body.innerHTML = '';
});

describe('mountEditor().dispose()', () => {
  it('leaves no window, document or media-query listener behind', () => {
    const app = mountEditor({ trip }, deps());
    expect(live().length).toBeGreaterThan(0); // the editor did register page-level listeners
    app.dispose();
    expect(live().map((r) => r.type)).toEqual([]);
  });

  it('is idempotent', () => {
    const app = mountEditor({ trip }, deps());
    app.dispose();
    expect(() => app.dispose()).not.toThrow();
    expect(live()).toEqual([]);
  });

  it('a second mount after dispose registers the same amount, not more (no accumulation)', () => {
    const first = mountEditor({ trip }, deps());
    const n = live().length;
    first.dispose();
    document.body.innerHTML = BODY;
    const second = mountEditor({ trip }, deps());
    expect(live().length).toBe(n);
    second.dispose();
    expect(live()).toEqual([]);
  });

  it('stops reacting to popstate after dispose (the trip page owns history again)', () => {
    const app = mountEditor({ trip }, deps());
    const go = vi.spyOn(app, 'go');
    app.dispose();
    window.history.replaceState(null, '', '/PruebaMapJapan/trip-edit.html?tripId=1#share');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(go).not.toHaveBeenCalled();
  });
});
