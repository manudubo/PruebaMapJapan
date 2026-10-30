// Cooperative map gestures: page scroll wins, Ctrl/Cmd + wheel and two fingers drive the map.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import * as L from 'leaflet';
import {
  installMapGestures, hintText, gestureLocale, zoomTitles, isZoomWheel, HINT_MS,
} from '@/modules/mapGestures';
import { createBaseMap } from '@/modules/baseMap';

function stubPointer(coarse: boolean): void {
  window.matchMedia = ((q: string) => ({
    matches: coarse && q.includes('coarse'),
    media: q,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

function box(): HTMLElement {
  const el = document.createElement('div');
  el.style.height = '200px';
  document.body.appendChild(el);
  return el;
}

function plainMap(): L.Map {
  return L.map(box(), { zoomControl: false, scrollWheelZoom: true }).setView([35, 135], 5);
}

function wheel(el: HTMLElement, init: WheelEventInit = {}): WheelEvent {
  const ev = new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true, ...init });
  el.dispatchEvent(ev);
  return ev;
}

function touchMove(el: HTMLElement, fingers: number): void {
  const ev = new Event('touchmove', { bubbles: true }) as Event & { touches: unknown[] };
  ev.touches = Array.from({ length: fingers }, () => ({}));
  el.dispatchEvent(ev);
}

const hint = (m: L.Map) => m.getContainer().querySelector('.map-gesture-hint');

beforeEach(() => { stubPointer(false); });
afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ''; });

describe('wheel', () => {
  it('a plain wheel does not reach Leaflet and shows the hint; the page keeps scrolling', () => {
    const map = plainMap();
    installMapGestures(map);
    const zoom = map.getZoom();
    const ev = wheel(map.getContainer());
    expect(ev.defaultPrevented).toBe(false);
    expect(map.getZoom()).toBe(zoom);
    expect(hint(map)?.textContent).toMatch(/Ctrl \+ scroll|Cmd \+ scroll/);
  });

  it.each([['ctrlKey'], ['metaKey']])('%s + wheel is left to Leaflet (it claims the event) with no hint', (key) => {
    const map = plainMap();
    installMapGestures(map);
    const ev = wheel(map.getContainer(), { [key]: true });
    expect(ev.defaultPrevented).toBe(true); // Leaflet handled it: no browser page zoom
    expect(hint(map)).toBeNull();
  });

  it('a wheel over a popup is not hijacked with a hint', () => {
    const map = plainMap();
    installMapGestures(map);
    const popup = document.createElement('div');
    popup.className = 'leaflet-popup';
    map.getContainer().appendChild(popup);
    wheel(popup);
    expect(hint(map)).toBeNull();
  });

  it('isZoomWheel is true only with ctrl or meta', () => {
    expect(isZoomWheel({ ctrlKey: false, metaKey: false })).toBe(false);
    expect(isZoomWheel({ ctrlKey: true, metaKey: false })).toBe(true);
    expect(isZoomWheel({ ctrlKey: false, metaKey: true })).toBe(true);
  });
});

describe('hint', () => {
  it('disappears after the timeout and re-triggering extends it without duplicating', () => {
    vi.useFakeTimers();
    const map = plainMap();
    installMapGestures(map);
    wheel(map.getContainer());
    vi.advanceTimersByTime(HINT_MS - 100);
    wheel(map.getContainer());
    expect(map.getContainer().querySelectorAll('.map-gesture-hint')).toHaveLength(1);
    vi.advanceTimersByTime(HINT_MS - 100);
    expect(hint(map)).not.toBeNull();
    vi.advanceTimersByTime(200);
    expect(hint(map)).toBeNull();
  });

  it('is a polite status message', () => {
    const map = plainMap();
    installMapGestures(map);
    wheel(map.getContainer());
    expect(hint(map)?.getAttribute('role')).toBe('status');
  });

  it('copy is localised en/es, with Cmd on Apple platforms', () => {
    expect(hintText('wheel', 'en', false)).toBe('Use Ctrl + scroll to zoom the map');
    expect(hintText('wheel', 'en', true)).toBe('Use Cmd + scroll to zoom the map');
    expect(hintText('touch', 'en')).toBe('Use two fingers to move the map');
    expect(hintText('touch', 'es')).toBe('Usá dos dedos para mover el mapa');
    expect(hintText('wheel', 'es', false)).toContain('Ctrl');
    expect(gestureLocale(['es-AR', 'en'])).toBe('es');
    expect(gestureLocale(['fr', 'en-GB'])).toBe('en');
    expect(gestureLocale(['fr'])).toBe('en');
    expect(zoomTitles('es')).toEqual({ zoomInTitle: 'Acercar', zoomOutTitle: 'Alejar' });
  });
});

describe('touch', () => {
  it('touch screens: one-finger dragging is off, pinch stays on', () => {
    stubPointer(true);
    const map = plainMap();
    installMapGestures(map);
    expect(map.dragging.enabled()).toBe(false);
    expect(map.touchZoom.enabled()).toBe(true);
  });

  it('one finger shows the hint, two fingers do not', () => {
    stubPointer(true);
    const map = plainMap();
    installMapGestures(map);
    touchMove(map.getContainer(), 2);
    expect(hint(map)).toBeNull();
    touchMove(map.getContainer(), 1);
    expect(hint(map)?.textContent).toBe('Use two fingers to move the map');
  });

  it('mouse screens: dragging stays on and a touchmove shows nothing', () => {
    const map = plainMap();
    installMapGestures(map);
    expect(map.dragging.enabled()).toBe(true);
    touchMove(map.getContainer(), 1);
    expect(hint(map)).toBeNull();
  });

  it('manageDragging: false leaves the caller in charge', () => {
    stubPointer(true);
    const map = plainMap();
    installMapGestures(map, { manageDragging: false });
    expect(map.dragging.enabled()).toBe(true);
  });
});

describe('lifecycle', () => {
  it('a second install returns the same handle and does not double the hint', () => {
    const map = plainMap();
    const a = installMapGestures(map);
    const b = installMapGestures(map);
    expect(b).toBe(a);
    wheel(map.getContainer());
    expect(map.getContainer().querySelectorAll('.map-gesture-hint')).toHaveLength(1);
  });

  it('destroy removes the hint and listeners, and can be installed again', () => {
    stubPointer(true);
    const map = plainMap();
    const g = installMapGestures(map);
    wheel(map.getContainer());
    g.destroy();
    expect(hint(map)).toBeNull();
    expect(map.dragging.enabled()).toBe(true);
    wheel(map.getContainer());
    expect(hint(map)).toBeNull();
    const again = installMapGestures(map);
    expect(again).not.toBe(g);
    g.destroy(); // a stale handle must be harmless
  });

  it('destroy clears a pending hint timer', () => {
    vi.useFakeTimers();
    const map = plainMap();
    const g = installMapGestures(map);
    wheel(map.getContainer());
    g.destroy();
    expect(() => vi.advanceTimersByTime(HINT_MS * 2)).not.toThrow();
  });
});

describe('createBaseMap', () => {
  it('every base map gets the gestures, labelled +/- buttons and keyboard support', () => {
    const el = box();
    const { map } = createBaseMap(el, [35, 135], 5);
    expect(el.querySelector('.leaflet-control-zoom-in')?.getAttribute('title')).toBe('Zoom in');
    expect(el.querySelector('.leaflet-control-zoom-out')?.getAttribute('title')).toBe('Zoom out');
    expect(map.keyboard.enabled()).toBe(true);
    wheel(el);
    expect(el.querySelector('.map-gesture-hint')).not.toBeNull();
  });

  it('+/- buttons zoom by one level', () => {
    const el = box();
    const { map } = createBaseMap(el, [35, 135], 5);
    el.querySelector<HTMLElement>('.leaflet-control-zoom-in')!.click();
    expect(map.getZoom()).toBe(6);
    el.querySelector<HTMLElement>('.leaflet-control-zoom-out')!.click();
    expect(map.getZoom()).toBe(5);
  });
});
