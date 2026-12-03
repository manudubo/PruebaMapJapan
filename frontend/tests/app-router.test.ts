// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { editorTarget, installAppRouter, parseEditorShell, __resetAppRouterForTests, type EditorEntry, type Shell } from '@/modules/appRouter';
import { registerView, clearView, isEntryStartDeferred, type AppView } from '@/modules/appViews';
import { isInDocHandoffEnabled } from '@/modules/handoffFlag';

const root = resolve(__dirname, '..');
const editorHtml = readFileSync(resolve(root, 'trip-edit.html'), 'utf8');
const tripHtml = readFileSync(resolve(root, 'trip.html'), 'utf8');
const ORIGIN = window.location.origin;

function mountTripPage(): void {
  const doc = new DOMParser().parseFromString(tripHtml, 'text/html');
  document.head.innerHTML = '<title data-i18n="tripPage.title">Trip</title><meta name="description" content="trip" data-i18n-attr="content:tripPage.metaDescription"><link rel="stylesheet" href="/assets/trip.css"><link rel="stylesheet" href="/assets/core.css">';
  document.body.innerHTML = '<travel-nav></travel-nav>';
  for (const n of Array.from(doc.body.querySelectorAll(':scope > .container'))) document.body.append(document.importNode(n, true));
  document.body.classList.add('ready');
}

/**
 * Clicks and says whether the router handled it (defaultPrevented once the document's listeners ran). jsdom cannot
 * navigate, so a window listener, which runs after the router's, reads that answer and swallows the default action.
 */
function click(el: Element, init: MouseEventInit = {}): { defaultPrevented: boolean } {
  let decided = false;
  const spy = (e: Event): void => { decided = e.defaultPrevented; e.preventDefault(); };
  window.addEventListener('click', spy, { once: true });
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init }));
  window.removeEventListener('click', spy);
  return { defaultPrevented: decided };
}

function addLink(href: string, attrs: Record<string, string> = {}): HTMLAnchorElement {
  const a = document.createElement('a');
  a.setAttribute('href', href);
  for (const [k, v] of Object.entries(attrs)) a.setAttribute(k, v);
  document.getElementById('trip-card')!.append(a);
  return a;
}

describe('isInDocHandoffEnabled', () => {
  it('is opt-in: only an explicit yes turns it on', () => {
    expect(isInDocHandoffEnabled(undefined)).toBe(false);
    expect(isInDocHandoffEnabled('')).toBe(false);
    expect(isInDocHandoffEnabled('false')).toBe(false);
    expect(isInDocHandoffEnabled('maybe')).toBe(false);
    for (const on of ['true', '1', 'ON', ' yes ']) expect(isInDocHandoffEnabled(on)).toBe(true);
  });
});

describe('editorTarget', () => {
  const here = new URL(`${ORIGIN}/trip.html?tripId=16`);
  const a = (href: string, attrs: Record<string, string> = {}) => {
    const el = document.createElement('a');
    el.setAttribute('href', href);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  };
  const ev = (init: MouseEventInit = {}) => new MouseEvent('click', { button: 0, cancelable: true, ...init });

  it('takes the editor of a trip, a new trip, and keeps the hash', () => {
    expect(editorTarget(a('trip-edit.html?tripId=16'), ev(), here)?.href).toBe(`${ORIGIN}/trip-edit.html?tripId=16`);
    expect(editorTarget(a('trip-edit.html?new=1'), ev(), here)?.search).toBe('?new=1');
    expect(editorTarget(a('trip-edit.html?tripId=16#route'), ev(), here)?.hash).toBe('#route');
  });

  it.each([
    ['another page', 'dashboard.html'],
    ['no trip', 'trip-edit.html'],
    ['a bad id', 'trip-edit.html?tripId=abc'],
    ['a public slug', 'trip-edit.html?slug=abc&tripId=1'],
    ['another origin', 'https://example.com/trip-edit.html?tripId=1'],
    ['a placeholder', '#'],
  ])('leaves %s to the browser', (_n, href) => {
    expect(editorTarget(a(href), ev(), here)).toBeNull();
  });

  it('leaves modified, non-primary, target, download and already handled clicks to the browser', () => {
    const href = 'trip-edit.html?tripId=16';
    for (const init of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
      expect(editorTarget(a(href), ev(init), here)).toBeNull();
    }
    expect(editorTarget(a(href, { target: '_blank' }), ev(), here)).toBeNull();
    expect(editorTarget(a(href, { download: '' }), ev(), here)).toBeNull();
    const handled = ev();
    handled.preventDefault();
    expect(editorTarget(a(href), handled, here)).toBeNull();
    expect(editorTarget(null, ev(), here)).toBeNull();
  });
});

describe('parseEditorShell', () => {
  it('reads the editor shell, its title, description and stylesheets', () => {
    const html = editorHtml.replace('</head>', '<link rel="stylesheet" href="assets/te.css"></head>');
    const shell = parseEditorShell(html, new URL(`${ORIGIN}/trip-edit.html`))!;
    expect(shell.nodes.some((n) => n.querySelector('#te-workspace'))).toBe(true);
    expect(shell.nodes.some((n) => n.id === 'te-snackbar')).toBe(true);
    expect(shell.title.i18n).toBe('editor.title');
    expect(shell.description?.i18n).toContain('editor.metaDescription');
    expect(shell.stylesheets).toContain(`${ORIGIN}/assets/te.css`);
  });

  it('refuses a page that is not the editor (an error page, the trip page)', () => {
    expect(parseEditorShell('<html><body><h1>Offline</h1></body></html>', new URL(ORIGIN))).toBeNull();
    expect(parseEditorShell(tripHtml, new URL(ORIGIN))).toBeNull();
  });
});

describe('installAppRouter', () => {
  let order: string[];
  let teardown: ReturnType<typeof vi.fn>;
  let view: AppView;
  let init: ReturnType<typeof vi.fn>;
  let navigate: ReturnType<typeof vi.fn>;
  let reload: ReturnType<typeof vi.fn>;
  let off: () => void;
  let shell: Shell | null;
  let loadEditor: () => Promise<EditorEntry>;

  const install = () => {
    off = installAppRouter({ loadEditor, fetchShell: async () => shell, navigate: navigate as unknown as (u: string) => void, reload: reload as unknown as () => void });
  };

  beforeEach(() => {
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    window.history.replaceState(null, '', '/trip.html?tripId=16');
    mountTripPage();
    order = [];
    teardown = vi.fn(() => { order.push('teardown'); });
    view = { name: 'trip', teardown: teardown as unknown as () => void };
    registerView(view);
    init = vi.fn(() => { order.push('init'); });
    navigate = vi.fn();
    reload = vi.fn();
    shell = parseEditorShell(
      editorHtml.replace('</head>', '<link rel="stylesheet" href="/assets/te.css"><link rel="stylesheet" href="/assets/core.css"></head>'),
      new URL(`${ORIGIN}/trip-edit.html`),
    );
    loadEditor = async () => ({ initTripEdit: init as unknown as () => void });
    install();
  });

  afterEach(() => {
    off();
    clearView(view);
    __resetAppRouterForTests();
  });

  const flush = () => new Promise((r) => setTimeout(r, 0));

  it('swaps the page inside the document: teardown, then the editor shell, then the editor starts', async () => {
    const ev = click(addLink('trip-edit.html?tripId=16'));
    expect(ev.defaultPrevented).toBe(true);
    await flush();

    expect(isEntryStartDeferred()).toBe(true);
    expect(order).toEqual(['teardown', 'init']);
    expect(navigate).not.toHaveBeenCalled();
    expect(document.getElementById('trip-card')).toBeNull();
    expect(document.getElementById('te-workspace')).not.toBeNull();
    expect(document.getElementById('te-snackbar')).not.toBeNull();
    expect(document.querySelectorAll('.container')).toHaveLength(1);
    expect(document.querySelector('travel-nav')).not.toBeNull(); // the shared chrome stays
    expect(window.location.pathname + window.location.search).toBe('/trip-edit.html?tripId=16');
    expect(window.history.state).toEqual({ handoff: 'editor' });
    expect(document.title).toBe('Edit trip');
    expect(document.querySelector('title')!.getAttribute('data-i18n')).toBe('editor.title');
    expect(document.querySelector('meta[name="description"]')!.getAttribute('data-i18n-attr')).toContain('editor.metaDescription');
    expect(document.body.classList.contains('ready')).toBe(true);
  });

  it('turns the trip-only stylesheets off and the editor ones on', async () => {
    click(addLink('trip-edit.html?tripId=16'));
    await flush();
    const byHref = (h: string) => Array.from(document.head.querySelectorAll('link')).find((l) => l.href === `${ORIGIN}${h}`)!;
    expect(byHref('/assets/trip.css').disabled).toBe(true);
    expect(Boolean(byHref('/assets/core.css').disabled)).toBe(false);
    expect(Boolean(byHref('/assets/te.css').disabled)).toBe(false);
  });

  it('keeps stylesheets added while the editor downloads off the screen until the swap', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    off();
    loadEditor = async () => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = '/assets/te.css';
      document.head.append(link); // what the bundler's preload does
      await gate;
      return { initTripEdit: init as unknown as () => void };
    };
    install();
    click(addLink('trip-edit.html?tripId=16'));
    await flush();
    const added = Array.from(document.head.querySelectorAll('link')).find((l) => l.href === `${ORIGIN}/assets/te.css`)!;
    expect(added.media).toBe('not all');
    expect(teardown).not.toHaveBeenCalled();
    release();
    await flush();
    expect(added.hasAttribute('media')).toBe(false);
    expect(Boolean(added.disabled)).toBe(false);
  });

  it('is the normal navigation when the shell cannot be used, and the trip page is untouched', async () => {
    shell = null;
    const ev = click(addLink('trip-edit.html?tripId=16'));
    expect(ev.defaultPrevented).toBe(true); // handled in code, then sent on
    await flush();
    expect(navigate).toHaveBeenCalledWith(`${ORIGIN}/trip-edit.html?tripId=16`);
    expect(teardown).not.toHaveBeenCalled();
    expect(init).not.toHaveBeenCalled();
    expect(document.getElementById('trip-card')).not.toBeNull();
    expect(window.location.pathname).toBe('/trip.html');
  });

  it('is the normal navigation when the editor download fails, and the trip page is untouched', async () => {
    off();
    loadEditor = () => Promise.reject(new Error('offline'));
    install();
    click(addLink('trip-edit.html?tripId=16'));
    await flush();
    expect(navigate).toHaveBeenCalledOnce();
    expect(teardown).not.toHaveBeenCalled();
    expect(document.getElementById('trip-card')).not.toBeNull();
  });

  it('reloads the editor URL when the editor throws while it starts', async () => {
    init.mockImplementation(() => { throw new Error('boom'); });
    click(addLink('trip-edit.html?tripId=16'));
    await flush();
    expect(reload).toHaveBeenCalledOnce();
    expect(window.location.pathname).toBe('/trip-edit.html');
  });

  it('does nothing for clicks the browser should handle', async () => {
    const link = addLink('trip-edit.html?tripId=16');
    for (const init2 of [{ metaKey: true }, { ctrlKey: true }, { button: 1 }]) expect(click(link, init2).defaultPrevented).toBe(false);
    expect(click(addLink('trip-edit.html?tripId=16', { target: '_blank' })).defaultPrevented).toBe(false);
    expect(click(addLink('trip-edit.html?slug=x&tripId=16')).defaultPrevented).toBe(false);
    expect(click(addLink('dashboard.html')).defaultPrevented).toBe(false);
    await flush();
    expect(teardown).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('does not intercept when the trip page is not the view that owns the document', async () => {
    clearView(view);
    expect(click(addLink('trip-edit.html?tripId=16')).defaultPrevented).toBe(false);
  });

  it('handles one click at a time', async () => {
    const link = addLink('trip-edit.html?tripId=16');
    click(link);
    click(link);
    await flush();
    expect(teardown).toHaveBeenCalledOnce();
    expect(init).toHaveBeenCalledOnce();
  });

  it('Back from the in-document editor to the trip page loads it normally', async () => {
    click(addLink('trip-edit.html?tripId=16'));
    await flush();
    window.history.replaceState(null, '', '/trip.html?tripId=16');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(reload).toHaveBeenCalledOnce();
  });

  it('a Back inside the editor (same page, other hash) does not reload', async () => {
    click(addLink('trip-edit.html?tripId=16'));
    await flush();
    window.history.replaceState(null, '', '/trip-edit.html?tripId=16#route');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(reload).not.toHaveBeenCalled();
  });

  it('removes its listeners', async () => {
    off();
    expect(click(addLink('trip-edit.html?tripId=16')).defaultPrevented).toBe(false);
    install(); // afterEach calls the new off
  });
});
