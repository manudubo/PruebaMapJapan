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
    expect(btn.getAttribute('aria-expanded')).toBe('false');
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
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    btn.click();
    expect(host.classList.contains('is-expanded')).toBe(false);
    expect(host.style.height).toBe('');
    expect(document.documentElement.classList.contains('map-expanded')).toBe(false);
    expect(window.scrollTo).toHaveBeenCalled();
  });

  it('Escape closes it, but first leaves an open popup to Leaflet', () => {
    const api = attachMapExpand(map as unknown as L.Map, host);
    api.toggle(true);
    host.insertAdjacentHTML('beforeend', '<div class="leaflet-popup"></div>');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(api.isExpanded()).toBe(true);
    host.querySelector('.leaflet-popup')!.remove();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(api.isExpanded()).toBe(false);
  });
});
