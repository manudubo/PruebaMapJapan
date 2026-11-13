import { describe, it, expect, vi, afterEach } from 'vitest';
import * as L from 'leaflet';
import { destroyMap } from '@/modules/baseMap';

// BUG-LEAFLET-01: Leaflet's zoom animation ends with a 250 ms setTimeout that map.remove() does not cancel.

type Internals = { _animatingZoom: boolean; _onZoomTransitionEnd: () => void };

describe('destroyMap', () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  /** A map mid zoom animation: the flag and the pending 250 ms callback Leaflet leaves behind. */
  function mapMidZoomAnimation(): L.Map {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const map = L.map(el).setView([35, 135], 5);
    const internals = map as unknown as Internals;
    internals._animatingZoom = true;
    setTimeout(() => internals._onZoomTransitionEnd.call(map), 250);
    return map;
  }

  it('lets the pending zoom-transition callback run on a removed map without throwing', () => {
    vi.useFakeTimers();
    destroyMap(mapMidZoomAnimation());
    expect(() => vi.advanceTimersByTime(300)).not.toThrow();
  });

  it('documents the Leaflet behaviour it works around (a plain remove() throws)', () => {
    vi.useFakeTimers();
    mapMidZoomAnimation().remove();
    expect(() => vi.advanceTimersByTime(300)).toThrow();
  });

  it('removes the pointer-type listener the gestures put on matchMedia (no map kept alive)', async () => {
    const add = vi.fn();
    const remove = vi.fn();
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: add, removeEventListener: remove })));
    const { createBaseMap } = await import('@/modules/baseMap');
    const el = document.createElement('div');
    document.body.appendChild(el);
    const { map } = createBaseMap(el, [35, 135], 5);
    expect(add).toHaveBeenCalledWith('change', expect.any(Function));
    destroyMap(map);
    expect(remove).toHaveBeenCalledWith('change', add.mock.calls[0]![1]);
    vi.unstubAllGlobals();
  });
});
