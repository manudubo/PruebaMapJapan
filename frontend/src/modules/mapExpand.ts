import type * as L from 'leaflet';
import '@/styles/map.css';
import { t } from '@/i18n';
import { getMapGestures, installMapGestures } from './mapGestures';

/**
 * "Expand map": the map fills the screen (dvh) with every gesture on (one finger pans, pinch zooms), so a phone
 * visitor can explore it without fighting the page scroll. It behaves as a modal while open: the rest of the page is
 * `inert` (not reachable by Tab or a screen reader behind the map), Escape closes an open popup first and then the
 * full-screen view, and focus ends on the button. The page keeps its scroll position, and the host keeps its height
 * while the map is out of the flow, so nothing jumps. The state is carried by the button's own words ("Expand map" /
 * "Close map"), not also by aria-expanded, so a screen reader does not say both.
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

/** Make every element outside `host` inert; returns what to undo. Elements that were already inert are left alone. */
function inertOutside(host: HTMLElement): () => void {
  const changed: HTMLElement[] = [];
  for (let node: HTMLElement = host; node.parentElement; node = node.parentElement) {
    for (const sibling of Array.from(node.parentElement.children)) {
      if (sibling === node || !(sibling instanceof HTMLElement) || sibling.inert) continue;
      if (/^(script|style|link)$/i.test(sibling.tagName)) continue;
      sibling.inert = true;
      changed.push(sibling);
    }
  }
  return () => changed.forEach((el) => { el.inert = false; });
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
  };
  render(false);
  host.appendChild(button);

  let expanded = false;
  let scrollY = 0;
  let releaseInert: (() => void) | null = null;

  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return;
    // The first Escape closes a popup (from the keyboard the focus is on a marker or the button, where Leaflet itself
    // does not listen); the next one leaves full screen.
    if (host.querySelector('.leaflet-popup')) {
      map.closePopup();
      return;
    }
    toggle(false);
  };
  // Leaving the page (or the bfcache taking it) must never leave the next view locked.
  const onPageHide = (): void => unlock();

  function unlock(): void {
    host.classList.remove('is-expanded');
    host.style.height = '';
    document.documentElement.classList.remove('map-expanded');
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('pagehide', onPageHide);
    releaseInert?.();
    releaseInert = null;
  }

  function toggle(force?: boolean): void {
    const next = force ?? !expanded;
    if (next === expanded) return;
    expanded = next;
    if (next) {
      scrollY = window.scrollY;
      host.style.height = `${host.offsetHeight}px`;
      host.classList.add('is-expanded');
      document.documentElement.classList.add('map-expanded');
      releaseInert = inertOutside(host);
      document.addEventListener('keydown', onKey);
      window.addEventListener('pagehide', onPageHide);
    } else {
      unlock();
      window.scrollTo({ left: window.scrollX, top: scrollY, behavior: 'instant' });
    }
    (getMapGestures(map) ?? installMapGestures(map)).setFullInteraction(next);
    render(next);
    map.invalidateSize();
    button.focus({ preventScroll: true });
  }

  button.addEventListener('click', () => toggle());

  const api: MapExpand = {
    isExpanded: () => expanded,
    toggle,
    destroy() {
      if (expanded) {
        expanded = false;
        unlock();
      }
      button.remove();
    },
  };
  // map.remove() (a rebuilt view) must not leave the page inert or scroll-locked.
  map.once('unload', api.destroy);
  return api;
}
