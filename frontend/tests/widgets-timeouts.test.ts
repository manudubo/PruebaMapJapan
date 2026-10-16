import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { initWidgets, PROXY_TIMEOUT_MS, WEATHER_TIMEOUT_MS } from '@/modules/widgets';

// IR-05: a host that accepts the connection and never answers must not leave the loader up forever,
// and a hanging first news proxy must fall through to the second.

const text = (sel: string): string => document.querySelector(sel)?.textContent ?? '';
const rss = JSON.stringify({
  contents: '<rss><channel><item><title>Osaka news</title><link>https://example.com/a</link><pubDate>Mon, 01 Jan 2026 00:00:00 GMT</pubDate><source>S</source></item></channel></rss>',
});

/** Never settles, but honours abort like the real fetch. */
function hang(init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
  });
}

/** Headers arrive, the body never does (until aborted). */
function stalledBody(init?: RequestInit): Response {
  const stream = new ReadableStream({
    start(controller) {
      init?.signal?.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')));
    },
  });
  return new Response(stream, { status: 200 });
}

function mountAndLoad(): void {
  document.body.innerHTML = '<div class="page-card"></div>';
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private cb: (e: { isIntersecting: boolean }[]) => void) {}
    observe(): void { this.cb([{ isIntersecting: true }]); }
    disconnect(): void { /* noop */ }
  });
  initWidgets('osaka');
}

describe('widget request deadlines', () => {
  beforeEach(() => { localStorage.clear(); vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

  it('weather that never answers ends in "Weather unavailable" after the deadline, not before', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) =>
      url.includes('open-meteo') ? hang(init) : Promise.resolve(new Response('', { status: 500 }))));
    mountAndLoad();
    await vi.advanceTimersByTimeAsync(WEATHER_TIMEOUT_MS - 100);
    expect(document.querySelector('#widget-weather .loader')).not.toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(text('#widget-weather .widget-content')).toContain('Weather unavailable');
    expect(document.querySelector('#widget-weather .widget-content')?.getAttribute('aria-busy')).toBe('false');
  });

  it('weather whose body stalls after the headers is cut off too', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) =>
      url.includes('open-meteo') ? stalledBody(init) : new Response('', { status: 500 })));
    mountAndLoad();
    await vi.advanceTimersByTimeAsync(WEATHER_TIMEOUT_MS + 100);
    expect(text('#widget-weather .widget-content')).toContain('Weather unavailable');
  });

  it('a hanging first proxy falls through to the second after its own deadline', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      urls.push(url);
      if (url.includes('allorigins')) return hang(init);
      if (url.includes('corsproxy')) {
        return Promise.resolve(new Response(JSON.parse(rss).contents, { status: 200 }));
      }
      return Promise.resolve(new Response('', { status: 500 }));
    }));
    mountAndLoad();
    await vi.advanceTimersByTimeAsync(PROXY_TIMEOUT_MS - 100);
    expect(urls.some((u) => u.includes('corsproxy'))).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(urls.some((u) => u.includes('corsproxy'))).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(text('#widget-news .widget-content')).toContain('Osaka news');
  });

  it('both proxies hanging end in an error state within two deadlines', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) =>
      url.includes('open-meteo') ? Promise.resolve(new Response('', { status: 500 })) : hang(init)));
    mountAndLoad();
    await vi.advanceTimersByTimeAsync(PROXY_TIMEOUT_MS * 2 + 200);
    expect(document.querySelector('#widget-news .loader')).toBeNull();
    expect(text('#widget-news .widget-content')).toMatch(/No recent news|Reload/);
    expect(document.querySelector('#widget-news .widget-content')?.getAttribute('aria-busy')).toBe('false');
  });
});
