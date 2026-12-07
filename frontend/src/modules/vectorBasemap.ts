/**
 * V4-09 prototype: a MapLibre GL vector basemap that sits under the existing Leaflet map
 * (docs/design/ux-redesign-v4/V4-09-map.md).
 *
 * Why under Leaflet and not instead of it: the markers, the declutter pass, the day focus, the route line, the popups,
 * the gestures and the expand/sheet behaviour are all Leaflet code with their own tests. A drop-in basemap keeps every
 * one of them and lets the calm style be judged on its own. The cost is that this layer follows Leaflet's integer-zoom
 * view (MapLibre only draws what Leaflet says), which is measured and written down in the document.
 *
 * Only reachable when the build was made with `VITE_MAP_VECTOR=1` AND the URL has `?map=vector` (see baseMap.ts); the
 * dynamic import in baseMap.ts sits behind the build constant, so a default build contains none of this and none of
 * MapLibre. Never imported statically.
 */
import * as L from 'leaflet';
import { Map as GlMap, setWorkerUrl } from 'maplibre-gl';
// The worker is served as a file of this origin (`worker-src 'self'` stays as it is: no `blob:`).
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { VECTOR_TILE_PROVIDER } from '@/data/tiles';
import { buildPalette, buildVectorStyle, type PaletteTokens } from './vectorStyle';

const FALLBACK_TOKENS: Record<'light' | 'dark', PaletteTokens> = {
  light: { bg: '#f6f3ee', surface: '#fffdf9', text: '#14110f', accent: '#234a8f' },
  dark: { bg: '#121214', surface: '#1a1a1e', text: '#f3f0ea', accent: '#8fabe8' },
};

function isDark(): boolean {
  return document.documentElement.getAttribute('data-theme') === 'dark';
}

/** The design tokens as the page resolves them now (light or dark), with the shipped values as a fallback. */
export function readTokens(): PaletteTokens {
  const fb = FALLBACK_TOKENS[isDark() ? 'dark' : 'light'];
  const cs = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string): string => {
    const v = cs.getPropertyValue(name).trim();
    return /^#[0-9a-f]{3,6}$/i.test(v) ? v : fallback;
  };
  return {
    bg: read('--jp-bg', fb.bg),
    surface: read('--jp-surface', fb.surface),
    text: read('--jp-text', fb.text),
    accent: read('--jp-accent', fb.accent),
  };
}

function currentStyle(): ReturnType<typeof buildVectorStyle> {
  return buildVectorStyle(buildPalette(readTokens(), isDark()));
}

/** Leaflet zoom z is MapLibre zoom z - 1 (512 px vs 256 px tiles). */
const toGlZoom = (z: number): number => z - 1;

/** A Leaflet layer that draws the vector style on a MapLibre canvas kept in step with the Leaflet view. */
export class VectorBaseLayer extends L.Layer {
  private el: HTMLDivElement | null = null;
  private gl: GlMap | null = null;
  private themeObserver: MutationObserver | null = null;
  private lmap: L.Map | null = null;

  constructor(private readonly onFailure: (reason: string) => void) {
    super();
  }

  /** The credit the OpenFreeMap and OpenStreetMap licences ask for, shown by Leaflet's attribution control. */
  getAttribution(): string { return VECTOR_TILE_PROVIDER.attribution; }

  /** The MapLibre map, for measurements and tests (null before the layer is added). */
  get glMap(): GlMap | null { return this.gl; }

  onAdd(map: L.Map): this {
    this.lmap = map;
    const el = L.DomUtil.create('div', 'jp-vector-basemap');
    el.setAttribute('aria-hidden', 'true');
    // The canvas must not take pointer events: Leaflet's own handlers keep the drag, wheel and tap.
    el.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;overflow:hidden;';
    map.getPane('tilePane')!.appendChild(el);
    this.el = el;
    this.fit();

    let failed = false;
    const fail = (reason: string): void => {
      if (failed) return;
      failed = true;
      // Never remove a layer from inside its own onAdd: let Leaflet finish adding it first.
      queueMicrotask(() => this.onFailure(reason));
    };

    try {
      setWorkerUrl(workerUrl);
      const c = map.getCenter();
      this.gl = new GlMap({
        container: el,
        style: currentStyle(),
        center: [c.lng, c.lat],
        zoom: toGlZoom(map.getZoom()),
        interactive: false,
        attributionControl: false,
        fadeDuration: 0,
        // A map that needs no text for the controls and shows no logo: the credit is Leaflet's attribution control.
        maplibreLogo: false,
      });
    } catch (e) {
      // No WebGL (old device, blocked context): the raster map takes over.
      fail(e instanceof Error ? e.message : 'webgl');
      return this;
    }
    const canvas = this.gl.getCanvas();
    canvas.style.position = 'absolute';
    canvas.style.left = '0';
    canvas.style.top = '0';
    // Until the first style and tile arrive nothing is drawn: a failed style falls back to raster tiles.
    this.gl.once('load', () => { el.dataset['ready'] = 'true'; });
    this.gl.on('error', (ev) => {
      if (el.dataset['ready'] !== 'true') fail(ev.error?.message ?? 'style');
    });

    map.on('move', this.sync, this);
    map.on('zoomanim', this.zoomAnim as L.LeafletEventHandlerFn, this);
    map.on('resize', this.onResize, this);
    this.themeObserver = new MutationObserver(() => this.gl?.setStyle(currentStyle(), { diff: true }));
    this.themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return this;
  }

  onRemove(map: L.Map): this {
    map.off('move', this.sync, this);
    map.off('zoomanim', this.zoomAnim as L.LeafletEventHandlerFn, this);
    map.off('resize', this.onResize, this);
    this.themeObserver?.disconnect();
    this.themeObserver = null;
    this.gl?.remove();
    this.gl = null;
    this.el?.remove();
    this.el = null;
    this.lmap = null;
    return this;
  }

  private fit(): void {
    if (!this.el || !this.lmap) return;
    const s = this.lmap.getSize();
    this.el.style.width = `${s.x}px`;
    this.el.style.height = `${s.y}px`;
    L.DomUtil.setPosition(this.el, this.lmap.containerPointToLayerPoint([0, 0]));
  }

  private onResize = (): void => {
    this.fit();
    this.gl?.resize();
    this.sync();
  };

  /** Called on every Leaflet `move` (a pan frame, a zoom end): keep the canvas on the viewport and jump the camera. */
  private sync = (): void => {
    if (!this.lmap || !this.gl || !this.el) return;
    L.DomUtil.setPosition(this.el, this.lmap.containerPointToLayerPoint([0, 0]));
    const c = this.lmap.getCenter();
    this.gl.jumpTo({ center: [c.lng, c.lat], zoom: toGlZoom(this.lmap.getZoom()) });
  };

  /** Leaflet animates its zoom over 250 ms: do the same on the canvas so it does not snap after the markers moved. */
  private zoomAnim = (e: L.ZoomAnimEvent): void => {
    this.gl?.easeTo({ center: [e.center.lng, e.center.lat], zoom: toGlZoom(e.zoom), duration: 250, animate: true });
  };
}

export interface VectorHandle {
  layer: VectorBaseLayer;
}

/**
 * Put the vector basemap under `map`. `onFallback` runs once if it cannot work (no WebGL, style or first tile error):
 * the caller then adds the raster layer, so the map is never left empty.
 */
export function attachVectorBasemap(map: L.Map, onFallback: () => void): VectorHandle {
  const layer: VectorBaseLayer = new VectorBaseLayer(() => {
    map.removeLayer(layer);
    onFallback();
  });
  layer.addTo(map);
  return { layer };
}
