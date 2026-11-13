import { locale as appLocale, t } from '@/i18n';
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

/**
 * The app's language (saved choice, account, browser; Spanish only when the build enables it). Given a list, only the
 * browser rule applies to it: `es*` gets Spanish, everything else English.
 */
export function gestureLocale(languages?: readonly string[]): GestureLocale {
  if (!languages) return appLocale();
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
  return t(kind === 'touch' ? 'map.gesture.touch' : apple ? 'map.gesture.wheelMac' : 'map.gesture.wheel', undefined, locale);
}

export function zoomTitles(locale: GestureLocale = gestureLocale()): { zoomInTitle: string; zoomOutTitle: string } {
  return { zoomInTitle: t('map.zoomIn', undefined, locale), zoomOutTitle: t('map.zoomOut', undefined, locale) };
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
  /** Full-screen mode: one finger pans, a plain wheel zooms, no "use two fingers" hint. Off restores the page-first rules. */
  setFullInteraction(on: boolean): void;
  destroy(): void;
}

const installed = new WeakMap<L.Map, MapGestures>();

/** The handle of a map that already has the gestures, without installing them. */
export function getMapGestures(map: L.Map): MapGestures | undefined {
  return installed.get(map);
}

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
  let full = false;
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
    if (full || isZoomWheel(e)) {
      hideHint();
      return;
    }
    if (e.target instanceof Element && e.target.closest('.leaflet-popup')) return;
    e.stopImmediatePropagation();
    showHint('wheel');
  };
  el.addEventListener('wheel', onWheel, { capture: true, passive: true });

  const onTouchMove = (e: TouchEvent): void => {
    if (!full && e.touches.length === 1 && !map.dragging.enabled()) showHint('touch');
  };
  el.addEventListener('touchmove', onTouchMove, { passive: true });

  // One-finger dragging belongs to the page on touch screens; the mouse keeps it.
  const applyPointer = (): void => {
    if (full) map.dragging.enable();
    else if (isTouchPrimary()) map.dragging.disable();
    else map.dragging.enable();
  };
  const mq = manageDragging && typeof matchMedia === 'function' ? matchMedia('(pointer: coarse)') : null;
  if (manageDragging) applyPointer();
  mq?.addEventListener?.('change', applyPointer);

  const handle: MapGestures = {
    setFullInteraction(on) {
      full = on;
      hideHint();
      if (manageDragging) applyPointer();
    },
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
