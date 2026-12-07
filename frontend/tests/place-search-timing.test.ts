import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { PlaceSearch, DEFAULT_DEBOUNCE_MS, type SearchState } from '@/pages/trip-edit/placeSearch';

/**
 * V4-05 measurement with a stub geocoder in virtual time (no network, deterministic). The stub answers after
 * UPSTREAM_MS, the figure production showed for one search (about 1.5 s of proxy + upstream; the 2.3 s seen by a
 * person includes the debounce). Numbers are written in docs/design/ux-redesign-v4/V4-05-fluidity.md.
 *
 * Scenario A: a person types "Kinkaku-ji" at 120 ms per key and stops. Measure the time from the last key to the
 * first results on screen.
 * Scenario B: the person had already searched "Kinkaku" and then types "-ji": time to first rows on screen.
 */
const UPSTREAM_MS = 1500;
const KEY_MS = 120;
const DEBOUNCE_MS = DEFAULT_DEBOUNCE_MS;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

function rig() {
  let calls = 0;
  let aborted = 0;
  const search = vi.fn(async (q: string, signal?: AbortSignal) => {
    calls += 1;
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(resolve, UPSTREAM_MS);
      signal?.addEventListener('abort', () => { clearTimeout(t); aborted += 1; reject(new DOMException('aborted', 'AbortError')); });
    });
    return [{ lat: '35.0394', lon: '135.7292', display_name: `${q}, Kita Ward, Kyoto, Japan` }];
  });
  const s = new PlaceSearch({ search, mode: 'proxy' });
  const states: { at: number; st: SearchState }[] = [];
  const t0 = Date.now();
  const nowFn = (): number => Date.now() - t0;
  s.subscribe((st) => states.push({ at: nowFn(), st }));
  const type = async (text: string): Promise<void> => {
    for (let i = 3; i <= text.length; i += 1) {
      s.input(text.slice(0, i));
      await vi.advanceTimersByTimeAsync(KEY_MS);
    }
  };
  const advance = async (ms: number): Promise<void> => { await vi.advanceTimersByTimeAsync(ms); };
  return { s, states, type, advance, stats: () => ({ calls, aborted }), clock: nowFn };
}

function firstRowsAfter(states: { at: number; st: SearchState }[], from: number): number | null {
  const hit = states.find((x) => x.at >= from && (x.st.status === 'results' || (x.st.status === 'loading' && (x.st.preview?.length ?? 0) > 0)));
  return hit ? hit.at - from : null;
}

describe('place search timing (virtual time, stub geocoder 1500 ms)', () => {
  it('A: last key to first results', async () => {
    const r = rig();
    await r.type('Kinkaku-ji');
    const lastKey = r.clock();
    await r.advance(5000);
    const ms = firstRowsAfter(r.states, lastKey - KEY_MS);
    console.log(`[V4-05 timing] A first results after last key: ${ms} ms; requests ${JSON.stringify(r.stats())}`);
    expect(ms).toBe(DEBOUNCE_MS + UPSTREAM_MS); // before V4-05: 650 + 1500 = 2150 ms
  });

  it('B: refining a query already searched', async () => {
    const r = rig();
    await r.type('Kinkaku');
    await r.advance(5000);
    r.states.length = 0;
    const from = r.clock();
    r.s.input('Kinkaku-');
    await r.advance(KEY_MS);
    r.s.input('Kinkaku-j');
    await r.advance(KEY_MS);
    r.s.input('Kinkaku-ji');
    await r.advance(6000);
    const ms = firstRowsAfter(r.states, from);
    console.log(`[V4-05 timing] B first rows after refining: ${ms} ms; requests ${JSON.stringify(r.stats())}`);
    expect(ms).toBe(0); // before V4-05: 2390 ms from the first key (nothing shown until the answer)
  });
});
