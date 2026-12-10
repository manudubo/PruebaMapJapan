import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { PlaceSearch, DEFAULT_DEBOUNCE_MS, type SearchState } from '@/pages/trip-edit/placeSearch';
import { dedupePlaces, dedupeKey } from '@/modules/placeDedupe';
import { geocoderLanguage, searchNominatim } from '@/modules/geocoder';
import { fetchBounded } from '@/modules/boundedFetch';
import { __resetLocaleForTests, setLocale } from '@/i18n/locale';

const hit = (label: string, lat = '35.0394', lon = '135.7292') => ({ lat, lon, display_name: label });

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); __resetLocaleForTests(); });

describe('dedupe (same name within 150 m)', () => {
  const p = (name: string, lat: number, lng: number) => ({ name, lat, lng });
  it('drops the second row of the same place, keeps order', () => {
    const out = dedupePlaces([p('Kinkaku-ji', 35.0394, 135.7292), p('Kinkakuji', 35.0395, 135.7293), p('Ginkaku-ji', 35.027, 135.798)]);
    expect(out.map((r) => r.name)).toEqual(['Kinkaku-ji', 'Ginkaku-ji']);
  });
  it('keeps same-named places that are far apart (two Springfields)', () => {
    // Production finding: "Lisbon, Portugal" twice (a city node and its municipality, a few km apart) looks like a bug in the list.
    const lis = (lat: number, lng: number) => ({ name: 'Lisbon', lat, lng, label: 'Lisbon, Portugal' });
    expect(dedupePlaces([lis(38.7077, -9.1365), lis(38.7453, -9.1549)])).toHaveLength(1);
    // The same short name with a different label (other region) stays.
    expect(dedupePlaces([lis(38.7077, -9.1365), { name: 'Lisbon', lat: 41.8, lng: -91.4, label: 'Lisbon, Linn County, Iowa, United States' }])).toHaveLength(2);
    expect(dedupePlaces([p('Springfield', 39.8, -89.6), p('Springfield', 42.1, -72.5)])).toHaveLength(2);
  });
  it('ignores accents, case and punctuation in the name', () => {
    expect(dedupeKey('Café  Ôtel-1')).toBe(dedupeKey('cafe otel 1'));
  });
});

describe('PlaceSearch V4-05', () => {
  it('debounce is 450 ms by default', () => {
    expect(DEFAULT_DEBOUNCE_MS).toBe(450);
  });

  it('cancels the request in flight when the person keeps typing', async () => {
    const signals: AbortSignal[] = [];
    const search = vi.fn((q: string, signal?: AbortSignal) => {
      signals.push(signal!);
      return new Promise<ReturnType<typeof hit>[]>((resolve) => { setTimeout(() => resolve([hit(`${q}, Japan`)]), 2000); });
    });
    const s = new PlaceSearch({ search, mode: 'proxy' });
    s.input('Kyo');
    await vi.advanceTimersByTimeAsync(DEFAULT_DEBOUNCE_MS);
    expect(signals).toHaveLength(1);
    expect(signals[0]!.aborted).toBe(false);
    s.input('Kyot');
    expect(signals[0]!.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(DEFAULT_DEBOUNCE_MS + 2000);
    expect(s.current).toMatchObject({ status: 'results', query: 'Kyot' });
  });

  it('an aborted request that rejects does not turn into an error state', async () => {
    const search = vi.fn((_q: string, signal?: AbortSignal) => new Promise<never>((_r, reject) => {
      signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }));
    const s = new PlaceSearch({ search, mode: 'proxy' });
    const states: SearchState[] = [];
    s.subscribe((st) => states.push(st));
    const p = s.submit('Tokyo');
    s.reset();
    await p;
    expect(states.some((st) => st.status === 'error')).toBe(false);
    expect(s.current.status).toBe('idle');
  });

  it('shows matching rows of a shorter earlier search at once while the new one runs', async () => {
    const search = vi.fn(async (q: string) => [hit(`Kinkaku-ji, Kita Ward, Kyoto, Japan`), hit(`Kinkaku Hall, Nara, Japan`, '34.6', '135.8')].slice(0, q.length > 7 ? 1 : 2));
    const s = new PlaceSearch({ search, mode: 'proxy' });
    s.input('Kinkaku');
    await vi.advanceTimersByTimeAsync(DEFAULT_DEBOUNCE_MS);
    expect(s.current.status).toBe('results');
    s.input('Kinkaku-ji');
    expect(s.current).toMatchObject({ status: 'loading', preview: [{ name: 'Kinkaku-ji' }] });
    await vi.advanceTimersByTimeAsync(DEFAULT_DEBOUNCE_MS);
    expect(s.current.status).toBe('results');
  });

  it('shows a loading state on the keystroke, before the pause ends', () => {
    const s = new PlaceSearch({ search: vi.fn(async () => []), mode: 'proxy' });
    s.input('Osaka');
    expect(s.current).toEqual({ status: 'loading', query: 'Osaka' });
  });

  it('collapses duplicate rows from the geocoder', async () => {
    const search = vi.fn(async () => [hit('Kinkaku-ji, Kyoto, Japan'), hit('Kinkaku-ji, Kyoto, Japan', '35.0395', '135.7293')]);
    const s = new PlaceSearch({ search, mode: 'proxy' });
    await s.submit('Kinkaku-ji');
    expect(s.current).toMatchObject({ status: 'results', places: [{ name: 'Kinkaku-ji' }] });
    expect((s.current as { places: unknown[] }).places).toHaveLength(1);
  });

  it('caches a recent query for the session (second typing is free)', async () => {
    const search = vi.fn(async () => [hit('Nara, Japan')]);
    const s = new PlaceSearch({ search, mode: 'proxy' });
    await s.submit('Nara');
    s.input('Nara');
    expect(s.current.status).toBe('results');
    expect(search).toHaveBeenCalledTimes(1);
  });
});

describe('geocoder language and abort', () => {
  it('asks for English in the English UI and Spanish then English in the Spanish UI', () => {
    expect(geocoderLanguage()).toBe('en');
    setLocale('es');
    expect(geocoderLanguage()).toBe('es,en;q=0.5');
  });

  it('sends the UI language to the geocoder', async () => {
    setLocale('es');
    const spy = vi.spyOn(global, 'fetch').mockResolvedValue(new Response('[]', { status: 200 }));
    await searchNominatim('Kioto');
    expect(new Headers(spy.mock.calls[0]![1]?.headers).get('Accept-Language')).toBe('es,en;q=0.5');
  });

  it('fetchBounded: a caller signal aborts the request and is not reported as a timeout', async () => {
    vi.useRealTimers();
    vi.spyOn(global, 'fetch').mockImplementation((_u, init) => new Promise((_r, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }));
    const ctl = new AbortController();
    const p = fetchBounded('https://example.test/x', (r) => r.json(), 10000, { signal: ctl.signal });
    ctl.abort();
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
  });
});
