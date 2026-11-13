import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as L from 'leaflet';
import '@/i18n/areas/mapText';
import { attachMapExpand } from '@/modules/mapExpand';

function fakeMap(container: HTMLElement) {
  let dragging = false;
  return {
    getContainer: () => container,
    dragging: { enable: vi.fn(() => { dragging = true; }), disable: vi.fn(() => { dragging = false; }), enabled: () => dragging },
    invalidateSize: vi.fn(),
    closePopup: vi.fn(),
    once: vi.fn(),
  };
}

describe('expand map', () => {
  let host: HTMLElement;
  let map: ReturnType<typeof fakeMap>;

  beforeEach(() => {
    document.body.innerHTML = '<div class="map-container"><div id="map"></div></div>';
    host = document.querySelector<HTMLElement>('.map-container')!;
    map = fakeMap(document.getElementById('map')!);
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  });
  afterEach(() => document.documentElement.classList.remove('map-expanded'));

  it('adds a button with a visible word and an icon', () => {
    attachMapExpand(map as unknown as L.Map, host);
    const btn = host.querySelector<HTMLButtonElement>('.map-expand-btn')!;
    expect(btn.textContent).toBe('Expand map');
    expect(btn.querySelector('svg')).not.toBeNull();
    expect(btn.hasAttribute('aria-expanded')).toBe(false); // the words carry the state
  });

  it('opens full screen with one-finger pan, keeps the page height, and closes with the button', () => {
    attachMapExpand(map as unknown as L.Map, host);
    const btn = host.querySelector<HTMLButtonElement>('.map-expand-btn')!;
    btn.click();
    expect(host.classList.contains('is-expanded')).toBe(true);
    expect(document.documentElement.classList.contains('map-expanded')).toBe(true);
    expect(host.style.height).not.toBe('');
    expect(map.dragging.enable).toHaveBeenCalled();
    expect(map.invalidateSize).toHaveBeenCalled();
    expect(btn.textContent).toBe('Close map');
    btn.click();
    expect(host.classList.contains('is-expanded')).toBe(false);
    expect(host.style.height).toBe('');
    expect(document.documentElement.classList.contains('map-expanded')).toBe(false);
    expect(window.scrollTo).toHaveBeenCalled();
  });

  it('Escape closes an open popup first (map.closePopup), then the full-screen view', () => {
    const api = attachMapExpand(map as unknown as L.Map, host);
    api.toggle(true);
    host.insertAdjacentHTML('beforeend', '<div class="leaflet-popup"></div>');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(map.closePopup).toHaveBeenCalled();
    expect(api.isExpanded()).toBe(true);
    host.querySelector('.leaflet-popup')!.remove();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(api.isExpanded()).toBe(false);
  });
});

describe('expand map as a modal', () => {
  it('makes everything outside the map inert while open and restores it on close', () => {
    document.body.innerHTML = '<nav id="n"></nav><main><div class="map-container"><div id="map"></div></div><p id="after"></p></main><footer id="f"></footer>';
    const host = document.querySelector<HTMLElement>('.map-container')!;
    const api = attachMapExpand(fakeMap(document.getElementById('map')!) as unknown as L.Map, host);
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    api.toggle(true);
    expect(['n', 'after', 'f'].every((id) => (document.getElementById(id) as HTMLElement).inert === true)).toBe(true);
    expect(host.inert).toBeFalsy();
    api.toggle(false);
    expect(['n', 'after', 'f'].every((id) => (document.getElementById(id) as HTMLElement).inert === false)).toBe(true);
  });

  it('releases the lock when the map is removed (unload) while expanded', () => {
    document.body.innerHTML = '<div class="map-container"><div id="map"></div></div>';
    const host = document.querySelector<HTMLElement>('.map-container')!;
    const map = fakeMap(document.getElementById('map')!);
    let unload: (() => void) | undefined;
    map.once = vi.fn((_e: string, fn: () => void) => { unload = fn; });
    attachMapExpand(map as unknown as L.Map, host).toggle(true);
    expect(document.documentElement.classList.contains('map-expanded')).toBe(true);
    unload!();
    expect(document.documentElement.classList.contains('map-expanded')).toBe(false);
    expect(host.querySelector('.map-expand-btn')).toBeNull();
  });
});
