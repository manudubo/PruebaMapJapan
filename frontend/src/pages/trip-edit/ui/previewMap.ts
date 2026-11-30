/**
 * The live map of the editor: the demo's overview (numbered city squares and a
 * dashed route) and the demo's city map (day-coloured numbered places,
 * dashed-purple options, the hotel "H"), drawn from the editor's state.
 * Same marker classes and route style as map.ts / overviewMap.ts.
 */

import { t as tr } from '@/i18n';
import 'leaflet/dist/leaflet.css';
import * as L from 'leaflet';
import { createBaseMap, destroyMap } from '@/modules/baseMap';
import { getThemeConfig } from '@/modules/theme';
import { setStyle } from '@/modules/dom';
import { h, icon } from './h';
import type { RouteStop } from '../model';
import { framePoints, type CityPreview, type LatLng, type PreviewGroup } from '../previewModel';
import { paintMarker } from '@/modules/markerColors';

export interface MapHandlers {
  onSelectStop: (destKey: string) => void;
  onSelectItem: (itemKey: string) => void;
  onPick: (lat: number, lng: number) => void;
  onDragEnd: (itemKey: string, lat: number, lng: number) => void;
}

export type MapView =
  | { kind: 'route'; stops: RouteStop[]; selectedKey: string | null }
  | { kind: 'city'; city: CityPreview; groups: PreviewGroup[]; editable: boolean };

const WORLD: LatLng = [20, 10];

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

function squareIcon(label: string, color: string, size: number, optional = false, className = ''): L.DivIcon {
  const div = document.createElement('div');
  div.className = `numbered-marker${optional ? ' optional' : ''}${className ? ` ${className}` : ''}`;
  paintMarker(div, color);
  if (size !== 28) {
    setStyle(div, 'width', `${size}px`);
    setStyle(div, 'height', `${size}px`);
  }
  if (size > 28) setStyle(div, 'font-size', '13px');
  div.textContent = label;
  return L.divIcon({ className: 'custom-marker', html: div, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
}

function hotelIcon(): L.DivIcon {
  const div = document.createElement('div');
  div.className = 'hotel-marker';
  div.textContent = 'H';
  return L.divIcon({ className: 'custom-marker', html: div, iconSize: [32, 32], iconAnchor: [16, 16] });
}

function popupFor(item: { name: string; notes: string | null; time: string | null; mapsUrl: string | null; directionsUrl: string | null }, dayLabel: string, optionalLabel: string | null): HTMLElement {
  const links = item.mapsUrl || item.directionsUrl
    ? h('div', { class: 'popup-links' },
        item.mapsUrl ? h('a', { href: item.mapsUrl, target: '_blank', rel: 'noopener', class: 'popup-link' }, icon('maps', 14), h('span', { text: tr('editor.pm.viewOnMaps') })) : null,
        item.directionsUrl ? h('a', { href: item.directionsUrl, target: '_blank', rel: 'noopener', class: 'popup-link directions' }, icon('nav', 14), h('span', { text: tr('editor.pv.directions') })) : null)
    : null;
  return h('div', {},
    h('div', { class: 'day-label' }, dayLabel, optionalLabel ? h('span', { class: 'optional-badge', text: tr('editor.act.tagOption', { label: optionalLabel }) }) : null),
    h('h4', { text: item.name }),
    item.time ? h('p', { text: item.time }) : null,
    item.notes ? h('p', { text: item.notes }) : null,
    links,
  );
}

/** What a drawn place marker was made from: a render that finds the same `sig` keeps the marker (WP-14). */
interface DrawnItem {
  marker: L.Marker;
  /** Everything that needs a new marker when it changes: position, name, option flag, draggable. */
  sig: string;
  /** What a number change repaints in place: the number, the day colour, the day's name in the popup. */
  paint: string;
  /** The popup reads these when it opens, so a renumbered place never needs its popup rebuilt. */
  ref: { item: PreviewGroup['items'][number]; group: PreviewGroup };
}

export class PreviewMap {
  readonly map: L.Map;
  private readonly layer = L.layerGroup();
  private route: L.Polyline | null = null;
  private markersByKey = new Map<string, L.Marker>();
  /** The city view's markers by place key: reordering or deleting touches the ones that changed, not all of them (WP-14). */
  private drawn = new Map<string, DrawnItem>();
  private drawnKind: 'route' | 'city' | null = null;
  private hotel: L.Marker | null = null;
  private fitToken = '';
  private picking = false;
  private framed = false;
  private inset = 0;

  constructor(container: HTMLElement, private readonly handlers: MapHandlers) {
    const { map, tileLayer } = createBaseMap(container, WORLD, 2);
    this.map = map;
    window.currentMap = map;
    window.currentTileLayer = tileLayer;
    this.layer.addTo(map);
    map.on('click', (e: L.LeafletMouseEvent) => {
      if (this.picking) this.handlers.onPick(e.latlng.lat, e.latlng.lng);
    });
    window.addEventListener('theme-changed', this.onTheme);
  }

  private readonly onTheme = (): void => { this.route?.setStyle({ color: getThemeConfig().routeColor }); };

  /**
   * Leave nothing behind when the editor is unmounted inside a living document (the trip <-> editor handoff,
   * FEWER-DOCUMENTS-SESSION-CHECKS.md): the window listener, the Leaflet map and the page's current-map pointers.
   */
  destroy(): void {
    window.removeEventListener('theme-changed', this.onTheme);
    if (window.currentMap === this.map) { window.currentMap = null; window.currentTileLayer = null; }
    destroyMap(this.map);
  }

  setPickMode(on: boolean): void {
    this.picking = on;
    this.map.getContainer().classList.toggle('is-picking', on);
  }

  isPicking(): boolean {
    return this.picking;
  }

  /** Re-measure after the pane became visible (mobile tab switch, resize). */
  invalidate(): void {
    this.map.invalidateSize();
  }

  highlight(key: string | null): void {
    for (const [k, m] of this.markersByKey) m.getElement()?.classList.toggle('is-highlighted', k === key);
  }

  /**
   * Px at the bottom of the map that something else covers (the anchored day list of WP-15). A marker that is brought into view
   * is centred in the part that is left, and its popup is kept clear of the covered part.
   */
  setBottomInset(px: number): void {
    this.inset = Math.max(0, Math.round(px));
  }

  /** Draw the next render's view again (the covered part of the map changed). */
  refit(): void {
    this.fitToken = '';
  }

  openItem(key: string): void {
    const m = this.markersByKey.get(key);
    if (!m) return;
    const at = m.getLatLng();
    const target = this.inset > 0 ? this.map.unproject(this.map.project(at).add([0, this.inset / 2])) : at;
    this.map.panTo(target, { animate: !reducedMotion() });
    const popup = m.getPopup();
    if (popup) popup.options.autoPanPaddingBottomRight = [5, 5 + this.inset];
    m.openPopup();
  }

  /** Whether anything is drawn (drives the empty-map hint). */
  hasMarkers(): boolean {
    return this.markersByKey.size > 0;
  }

  render(view: MapView): void {
    let points: LatLng[] = [];
    let token = '';
    let zoomHint = 12;

    // A route view and a city view share nothing: switching clears the layer. Within a city view the markers are kept
    // by place key and only what changed is touched (a reorder renumbers the places between two positions; a delete
    // renumbers those after it; a keystroke in a name rebuilds one marker).
    if (view.kind === 'route' || this.drawnKind !== 'city') {
      this.layer.clearLayers();
      this.markersByKey.clear();
      this.drawn.clear();
      this.hotel = null;
      this.route = null;
    }
    this.drawnKind = view.kind;

    if (view.kind === 'route') {
      const located = view.stops.filter((s) => s.coords);
      for (const stop of located) {
        const marker = L.marker(stop.coords!, { icon: squareIcon(String(stop.number), stop.color, 32), alt: stop.label, title: stop.label, riseOnHover: true });
        marker.on('click', () => this.handlers.onSelectStop(stop.key));
        marker.addTo(this.layer);
        marker.getElement()?.setAttribute('aria-label', stop.dates ? tr('editor.pm.stopOpenDates', { n: stop.number, label: stop.label, dates: stop.dates }) : tr('editor.pm.stopOpen', { n: stop.number, label: stop.label }));
        this.markersByKey.set(stop.key, marker);
      }
      if (located.length > 1) {
        this.route = L.polyline(located.map((s) => s.coords!), {
          color: getThemeConfig().routeColor, weight: 2, opacity: 0.5, dashArray: '8, 8', interactive: false,
        }).addTo(this.layer);
      }
      points = located.map((s) => s.coords!);
      token = `route:${located.length}`;
      this.highlight(view.selectedKey);
    } else {
      const { city, groups, editable } = view;
      const seen = new Set<string>();
      for (const g of groups) {
        for (const item of g.items) {
          if (!item.coords) continue;
          seen.add(item.key);
          const color = item.optional ? '#af52de' : g.color;
          const sig = `${item.coords[0]},${item.coords[1]}|${item.name}|${item.optional}|${editable}`;
          const paint = `${item.label}|${color}|${g.label}`;
          const had = this.drawn.get(item.key);
          if (had && had.sig === sig) {
            had.ref.item = item;
            had.ref.group = g;
            if (had.paint !== paint) {
              had.paint = paint;
              const face = had.marker.getElement()?.querySelector<HTMLElement>('.numbered-marker');
              if (face) {
                face.textContent = item.label;
                paintMarker(face, color);
              } else {
                had.marker.setIcon(squareIcon(item.label, color, 28, item.optional));
              }
              if (had.marker.isPopupOpen()) had.marker.getPopup()?.update();
            }
            continue;
          }
          if (had) this.layer.removeLayer(had.marker);
          const marker = L.marker(item.coords, {
            icon: squareIcon(item.label, color, 28, item.optional),
            alt: item.name, title: item.name, draggable: editable, riseOnHover: true,
          });
          const ref = { item, group: g };
          marker.bindPopup(() => popupFor(ref.item, ref.group.label, ref.item.optional ? ref.item.label : null));
          marker.on('click', () => this.handlers.onSelectItem(item.key));
          marker.on('dragend', () => {
            const ll = marker.getLatLng();
            this.handlers.onDragEnd(item.key, ll.lat, ll.lng);
          });
          marker.addTo(this.layer);
          this.markersByKey.set(item.key, marker);
          this.drawn.set(item.key, { marker, sig, paint, ref });
        }
      }
      for (const [key, d] of this.drawn) {
        if (seen.has(key)) continue;
        this.layer.removeLayer(d.marker);
        this.drawn.delete(key);
        this.markersByKey.delete(key);
      }
      if (this.hotel) this.layer.removeLayer(this.hotel); // one marker: drawn again each time, as before
      this.hotel = city.hotel?.coords
        ? L.marker(city.hotel.coords, { icon: hotelIcon(), alt: city.hotel.name, title: city.hotel.name })
          .bindPopup(popupFor({ name: city.hotel.name, notes: tr('editor.pm.accommodation'), time: null, mapsUrl: city.hotel.mapsUrl, directionsUrl: city.hotel.directionsUrl }, tr('editor.place.hotel'), null))
          .addTo(this.layer)
        : null;
      points = framePoints(city, groups);
      if (points.length === 0 && city.center) points = [city.center];
      zoomHint = city.zoom;
      token = `city:${city.key}:${groups.map((g) => g.key).join(',')}:${points.length}`;
    }

    if (token !== this.fitToken) {
      this.fitToken = token;
      this.frame(points, zoomHint);
    }
    // Causal readiness: drawn and fitted at least once (never set while the tab was hidden). Specs await it.
    this.map.getContainer().dataset['ready'] = 'true';
  }

  private frame(points: LatLng[], zoom: number): void {
    // The first fit has nothing to animate from (the world view): jump, so a tap on +/- right after cannot be overridden.
    const animate = this.framed && !reducedMotion();
    this.framed = true;
    if (points.length === 0) {
      this.map.setView(WORLD, 2, { animate });
    } else if (points.length === 1) {
      const z = Math.min(zoom, 15);
      const centre = this.inset > 0 ? this.map.unproject(this.map.project(points[0]!, z).add([0, this.inset / 2]), z) : points[0]!;
      this.map.setView(centre, z, { animate });
    } else {
      this.map.fitBounds(L.latLngBounds(points).pad(0.25), { maxZoom: 15, animate, paddingBottomRight: [0, this.inset] });
    }
  }
}
