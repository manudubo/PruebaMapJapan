import type * as L from 'leaflet';

/**
 * Cooperative gestures for every Leaflet map (docs/design/MAP-INTERACTION.md): the page scrolls
 * first, the map only reacts to a deliberate gesture.
 *
 * - Mouse wheel / trackpad scroll: scrolls the page. Ctrl or Cmd + wheel zooms the map (browsers
 *   send a trackpad pinch as ctrl + wheel, so that works too). A plain wheel shows a short hint.
 * - Touch screens: one finger scrolls the page, two fingers pan and zoom the map; a one-finger
 *   drag shows a short hint.
 * - Unchanged: mouse drag pans, double click zooms, the +/- buttons and the keyboard (arrows,
 *   +/- while the map is focused) are the single-pointer / keyboard alternatives.
 */

export const HINT_CLASS = 'map-gesture-hint';
export const HINT_MS = 1500;

export type GestureLocale = 'en' | 'es';
export type HintKind = 'wheel' | 'touch';

const MESSAGES: Record<GestureLocale, { wheel: string; wheelMac: string; touch: string; zoomIn: string; zoomOut: string }> = {
  en: {
    wheel: 'Use Ctrl + scroll to zoom the map',
    wheelMac: 'Use Cmd + scroll to zoom the map',
    touch: 'Use two fingers to move the map',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
  },
  es: {
    wheel: 'Usa Ctrl + desplazamiento para hacer zoom en el mapa',
    wheelMac: 'Usa Cmd + desplazamiento para hacer zoom en el mapa',
    touch: 'Usa dos dedos para mover el mapa',
    zoomIn: 'Acercar',
    zoomOut: 'Alejar',
  },
};

/** `es*` browsers get Spanish, everything else English (the app's default). */
export function gestureLocale(languages: readonly string[] = typeof navigator === 'undefined' ? [] : navigator.languages ?? [navigator.language]): GestureLocale {
  for (const tag of languages) {
    const base = tag.toLowerCase().split('-')[0];
    if (base === 'es') return 'es';
    if (base === 'en') return 'en';
  }
  return 'en';
}

export function isApplePlatform(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
}

export function hintText(kind: HintKind, locale: GestureLocale = gestureLocale(), apple: boolean = isApplePlatform()): string {
  const m = MESSAGES[locale];
  return kind === 'touch' ? m.touch : apple ? m.wheelMac : m.wheel;
}

export function zoomTitles(locale: GestureLocale = gestureLocale()): { zoomInTitle: string; zoomOutTitle: string } {
  return { zoomInTitle: MESSAGES[locale].zoomIn, zoomOutTitle: MESSAGES[locale].zoomOut };
}

/** True on phones/tablets, where one finger must scroll the page rather than drag the map. */
export function isTouchPrimary(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
}

/** Whether a wheel event is the deliberate "zoom the map" gesture. */
export function isZoomWheel(e: Pick<WheelEvent, 'ctrlKey' | 'metaKey'>): boolean {
  return e.ctrlKey || e.metaKey;
}

export interface MapGestures {
  destroy(): void;
}

const installed = new WeakMap<L.Map, MapGestures>();

/**
 * Install the behaviour on one map. Idempotent: a second call for the same map returns the first
 * handle. `destroy()` removes the listeners, the hint and restores Leaflet's own defaults.
 */
export function installMapGestures(map: L.Map, options: { manageDragging?: boolean } = {}): MapGestures {
  const manageDragging = options.manageDragging ?? true;
  const existing = installed.get(map);
  if (existing) return existing;

  const el = map.getContainer();
  const locale = gestureLocale();
  let hint: HTMLElement | null = null;
  let timer: number | undefined;

  const hideHint = (): void => {
    window.clearTimeout(timer);
    hint?.remove();
    hint = null;
  };
  const showHint = (kind: HintKind): void => {
    if (!hint) {
      hint = document.createElement('p');
      hint.className = HINT_CLASS;
      hint.setAttribute('role', 'status');
      el.appendChild(hint);
    }
    hint.textContent = hintText(kind, locale);
    window.clearTimeout(timer);
    timer = window.setTimeout(hideHint, HINT_MS);
  };

  // Capture phase on the container: runs before Leaflet's own wheel handler (same node), so a
  // plain wheel never reaches it and the browser keeps scrolling the page.
  const onWheel = (e: WheelEvent): void => {
    if (isZoomWheel(e)) {
      hideHint();
      return;
    }
    if (e.target instanceof Element && e.target.closest('.leaflet-popup')) return;
    e.stopImmediatePropagation();
    showHint('wheel');
  };
  el.addEventListener('wheel', onWheel, { capture: true, passive: true });

  const onTouchMove = (e: TouchEvent): void => {
    if (e.touches.length === 1 && !map.dragging.enabled()) showHint('touch');
  };
  el.addEventListener('touchmove', onTouchMove, { passive: true });

  // One-finger dragging belongs to the page on touch screens; the mouse keeps it.
  const applyPointer = (): void => {
    if (isTouchPrimary()) map.dragging.disable();
    else map.dragging.enable();
  };
  const mq = manageDragging && typeof matchMedia === 'function' ? matchMedia('(pointer: coarse)') : null;
  if (manageDragging) applyPointer();
  mq?.addEventListener?.('change', applyPointer);

  const handle: MapGestures = {
    destroy() {
      el.removeEventListener('wheel', onWheel, { capture: true });
      el.removeEventListener('touchmove', onTouchMove);
      mq?.removeEventListener?.('change', applyPointer);
      hideHint();
      if (manageDragging) map.dragging.enable();
      installed.delete(map);
    },
  };
  installed.set(map, handle);
  return handle;
}
