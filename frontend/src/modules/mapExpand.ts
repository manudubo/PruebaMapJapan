import type * as L from 'leaflet';
import '@/styles/map.css';
import { t } from '@/i18n';
import { installMapGestures } from './mapGestures';

/**
 * "Expand map": the map fills the screen (dvh) with every gesture on (one finger pans, pinch zooms), so a phone
 * visitor can explore it without fighting the page scroll. Closes with the button or Escape; the page keeps its
 * scroll position and the keyboard focus stays on the button. The host keeps its height while the map is out of the
 * flow, so nothing jumps.
 */

const EXPAND_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" focusable="false"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>';
const CLOSE_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18"/></svg>';

export interface MapExpand {
  isExpanded(): boolean;
  toggle(force?: boolean): void;
  destroy(): void;
}

export function attachMapExpand(map: L.Map, host: HTMLElement): MapExpand {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'map-expand-btn';
  const label = document.createElement('span');
  const render = (expanded: boolean): void => {
    button.innerHTML = expanded ? CLOSE_ICON : EXPAND_ICON;
    label.textContent = t(expanded ? 'map.collapse' : 'map.expand');
    button.appendChild(label);
    button.setAttribute('aria-expanded', String(expanded));
  };
  render(false);
  host.appendChild(button);

  let expanded = false;
  let scrollY = 0;

  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return;
    // Escape closes an open popup first (Leaflet); the next one leaves full screen.
    if (host.querySelector('.leaflet-popup')) return;
    toggle(false);
  };

  function toggle(force?: boolean): void {
    const next = force ?? !expanded;
    if (next === expanded) return;
    expanded = next;
    if (next) {
      scrollY = window.scrollY;
      host.style.height = `${host.offsetHeight}px`;
      host.classList.add('is-expanded');
      document.documentElement.classList.add('map-expanded');
      document.addEventListener('keydown', onKey);
    } else {
      host.classList.remove('is-expanded');
      host.style.height = '';
      document.documentElement.classList.remove('map-expanded');
      document.removeEventListener('keydown', onKey);
      window.scrollTo({ left: window.scrollX, top: scrollY, behavior: 'instant' });
    }
    installMapGestures(map).setFullInteraction(next);
    render(next);
    map.invalidateSize();
    button.focus({ preventScroll: true });
  }

  button.addEventListener('click', () => toggle());

  return {
    isExpanded: () => expanded,
    toggle,
    destroy() {
      if (expanded) toggle(false);
      document.removeEventListener('keydown', onKey);
      button.remove();
    },
  };
}
