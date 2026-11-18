import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BOOT_GUARD_COPY,
  BOOT_GUARD_GRACE_MS,
  BOOT_GUARD_OFFLINE_MS,
  BOOT_GUARD_PAGES,
  BOOT_GUARD_SLOW_MS,
  bootGuardPlugin,
  bootGuardScript,
} from '../build/bootGuardPlugin';
import { inlineScriptHashes, scriptHashSource } from '../build/cspPlugin';
import { __CATALOGS_FOR_TESTS as CATALOGS } from '@/i18n';

/**
 * WP-02: the inline boot guard of trip.html, trip-edit.html and dashboard.html. The script text is what ships, so it is
 * run here as shipped (indirect eval in jsdom) against a page shaped like those three.
 */

const PAGE = `
  <main id="main-content">
    <div id="trip-card"><h1 id="trip-title">Loading trip</h1></div>
    <div id="trip-skeleton"></div>
  </main>`;

function setOnline(value: boolean): void {
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(value);
}

function boot(spanish = true): void {
  (0, eval)(bootGuardScript({ spanish }));
}

const guard = (): HTMLElement | null => document.getElementById('boot-guard');

describe('boot guard script', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.head.innerHTML = '';
    document.body.className = '';
    document.body.innerHTML = PAGE;
    document.documentElement.lang = 'en';
    window.localStorage.clear();
    setOnline(true);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('adds nothing to the page while nothing has gone wrong', () => {
    const before = document.body.innerHTML;
    boot();
    expect(document.body.innerHTML).toBe(before);
    expect(document.head.innerHTML).toBe('');
  });

  it('never shows anything when the page module sets body.ready first', async () => {
    boot();
    document.body.classList.add('ready');
    await vi.advanceTimersByTimeAsync(BOOT_GUARD_SLOW_MS * 2);
    expect(guard()).toBeNull();
    expect(document.getElementById('boot-guard-css')).toBeNull();
  });

  it('online and slow: a status block above the skeleton, which stays, with Try again and Back to home', async () => {
    boot();
    await vi.advanceTimersByTimeAsync(BOOT_GUARD_SLOW_MS - 1);
    expect(guard()).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    const g = guard()!;
    expect(g).not.toBeNull();
    expect(document.getElementById('main-content')!.firstElementChild).toBe(g);
    expect(g.querySelector('[role="status"]')!.textContent).toContain(BOOT_GUARD_COPY.en.s[0]);
    expect(g.querySelector('[role="alert"]')).toBeNull();
    expect(g.querySelector('button')!.textContent).toBe('Try again');
    expect(g.querySelector('a')!.getAttribute('href')).toBe('index.html');
    // Online: the page behind it is not hidden.
    expect(document.getElementById('main-content')!.hasAttribute('data-boot-guard')).toBe(false);
  });

  it('offline and not started: the offline alert replaces the page after the fallback delay', async () => {
    setOnline(false);
    boot();
    await vi.advanceTimersByTimeAsync(BOOT_GUARD_OFFLINE_MS - 1);
    expect(guard()).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    const g = guard()!;
    expect(g.querySelector('[role="alert"] h1')!.textContent).toBe('No connection');
    expect(g.textContent).toContain('This page is not available offline because it was not opened before.');
    expect(document.getElementById('main-content')!.hasAttribute('data-boot-guard')).toBe(true);
    expect(document.getElementById('boot-guard-css')!.textContent).toContain('main[data-boot-guard]>:not(#boot-guard){display:none}');
  });

  it('offline and a script fails to load: the message after the short grace, not the long delay', async () => {
    setOnline(false);
    boot();
    const script = document.createElement('script');
    document.body.appendChild(script);
    script.dispatchEvent(new Event('error')); // resource errors do not bubble; the guard listens in the capture phase
    await vi.advanceTimersByTimeAsync(BOOT_GUARD_GRACE_MS - 1);
    expect(guard()).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(guard()).not.toBeNull();
    expect(BOOT_GUARD_GRACE_MS).toBeLessThan(BOOT_GUARD_OFFLINE_MS);
  });

  it('a failed request while online does not start the offline path', async () => {
    boot();
    const link = document.createElement('link');
    document.head.appendChild(link);
    link.dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(BOOT_GUARD_GRACE_MS + 100);
    expect(guard()).toBeNull();
  });

  it('a failed script that recovers (the page starts during the grace) never flashes the message', async () => {
    setOnline(false);
    boot();
    document.body.appendChild(document.createElement('script')).dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(BOOT_GUARD_GRACE_MS / 2);
    document.body.classList.add('ready');
    await vi.advanceTimersByTimeAsync(BOOT_GUARD_SLOW_MS);
    expect(guard()).toBeNull();
  });

  it('disappears the moment the page module sets body.ready, and restores the page', async () => {
    setOnline(false);
    boot();
    await vi.advanceTimersByTimeAsync(BOOT_GUARD_OFFLINE_MS);
    expect(guard()).not.toBeNull();
    document.body.classList.add('ready');
    await vi.advanceTimersByTimeAsync(0); // MutationObserver callbacks run in a microtask
    expect(guard()).toBeNull();
    expect(document.getElementById('main-content')!.hasAttribute('data-boot-guard')).toBe(false);
  });

  it('speaks the saved language, then the browser language, and stays English when Spanish is off', async () => {
    window.localStorage.setItem('travelmap.locale', 'es');
    setOnline(false);
    boot();
    await vi.advanceTimersByTimeAsync(BOOT_GUARD_OFFLINE_MS);
    const g = guard()!;
    expect(g.lang).toBe('es');
    expect(g.querySelector('h1')!.textContent).toBe('Sin conexión');
    expect(g.querySelector('button')!.textContent).toBe('Reintentar');
    expect(g.querySelector('a')!.textContent).toBe('Volver al inicio');
    g.remove();

    document.body.innerHTML = PAGE;
    boot(false);
    await vi.advanceTimersByTimeAsync(BOOT_GUARD_OFFLINE_MS);
    expect(guard()!.lang).toBe('en');
  });

  it('Try again reloads the page', async () => {
    const reload = vi.fn();
    const real = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...real, reload } });
    try {
      boot();
      await vi.advanceTimersByTimeAsync(BOOT_GUARD_SLOW_MS);
      (document.getElementById('boot-guard-retry') as HTMLButtonElement).click();
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: real });
    }
  });
});

describe('boot guard words', () => {
  it('reuse the catalog words for the two buttons, in both languages', () => {
    for (const lang of ['en', 'es'] as const) {
      expect(BOOT_GUARD_COPY[lang].home).toBe(CATALOGS[lang]['tripPage.backToHome']);
    }
    expect(BOOT_GUARD_COPY.en.retry).toBe(CATALOGS.en['common.tryAgain']);
    expect(BOOT_GUARD_COPY.es.retry).toBe(CATALOGS.es['common.tryAgain']);
  });

  it('keep the Argentine register of the Spanish catalogs', () => {
    const all = JSON.stringify(BOOT_GUARD_COPY.es);
    expect(all).toContain('abriste');
    expect(all).toContain('Revisá');
    expect(all).not.toMatch(/\b(revisa|abriste tú|puedes|intenta)\b/i);
  });

  it('contain no emoji', () => {
    expect(JSON.stringify(BOOT_GUARD_COPY)).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});

describe('boot guard plugin', () => {
  const run = (plugin: ReturnType<typeof bootGuardPlugin>, filename: string) => {
    const hook = plugin.transformIndexHtml as { handler: (html: string, ctx: { filename: string; path: string }) => unknown };
    return hook.handler('<html></html>', { filename, path: `/${filename}` });
  };

  it('injects the script into the three guarded pages only', () => {
    const plugin = bootGuardPlugin();
    for (const page of BOOT_GUARD_PAGES) {
      const tags = run(plugin, `/repo/frontend/${page}`) as Array<{ tag: string; children: string; injectTo: string }>;
      expect(tags, page).toHaveLength(1);
      expect(tags[0]!.tag).toBe('script');
      expect(tags[0]!.injectTo).toBe('head');
      expect(tags[0]!.children).toContain('boot-guard');
    }
    expect([...BOOT_GUARD_PAGES].sort()).toEqual(['dashboard.html', 'trip-edit.html', 'trip.html']);
    for (const page of ['index.html', 'tokyo.html', 'profile.html', 'recover.html']) {
      expect(run(plugin, `/repo/frontend/${page}`), page).toBeUndefined();
    }
  });

  it('is allowed by the page policy: its hash is in script-src, and it has no inline handler', () => {
    const script = bootGuardScript();
    const html = `<html><head><script>${script}</script></head><body></body></html>`;
    expect(inlineScriptHashes(html, 'trip.html')).toContain(scriptHashSource(script));
  });

  it('cannot end its own script element or open a comment', () => {
    const script = bootGuardScript();
    expect(script).not.toMatch(/<\/script|<!--/i);
  });

  it('stays small: it is inlined in three pages that are precached', () => {
    expect(bootGuardScript().length).toBeLessThan(3600);
  });
});
