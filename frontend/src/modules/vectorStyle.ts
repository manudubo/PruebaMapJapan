/**
 * V4-09 prototype: the calm map style for the optional MapLibre basemap (docs/design/ux-redesign-v4/V4-09-map.md).
 *
 * Pure: a palette in, a style object out, so it is unit-tested without WebGL. The point of the style is what it
 * leaves out. The stock OSM raster draws every road number, shield, POI symbol and local-language label; this one
 * draws land, water, parks, roads as quiet lines and a handful of place names, so the ~40 numbered squares read first.
 *   - no `transportation_name` layer (no road names, no route numbers or shields), no `poi`, no `housenumber`;
 *   - place labels only: city, town, suburb and neighbourhood (district names), small, in a mid tone;
 *   - Latin name first (`name_en`, `name:latin`), local name as the last resort: a Kyoto tourist reads "Gion", the
 *     glyph range of the local script is only fetched when a label has no Latin name.
 * Colours come from the design tokens (see `paletteFromTokens` in vectorBasemap.ts), mixed here, because MapLibre
 * cannot read CSS variables or `color-mix()`.
 */
import type { StyleSpecification, LayerSpecification } from 'maplibre-gl';
import { VECTOR_TILE_PROVIDER } from '@/data/tiles';

export interface VectorPalette {
  /** Land (the page background token). */
  land: string;
  water: string;
  park: string;
  /** Minor and main roads: a hair lighter (light) or lighter (dark) than land, never outlined. */
  road: string;
  /** Motorways and trunk roads: the only roads with a little weight. */
  roadMajor: string;
  building: string;
  label: string;
  /** Halo of every label: the land colour, so a label cuts the lines under it. */
  halo: string;
}

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

function parseHex(hex: string): [number, number, number] | null {
  const m = HEX.exec(hex.trim());
  if (!m) return null;
  let h = m[1]!;
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** `a` toward `b` by `t` (0..1), as `#rrggbb`. An unparsable input returns `a` unchanged. */
export function mix(a: string, b: string, t: number): string {
  const ca = parseHex(a);
  const cb = parseHex(b);
  if (!ca || !cb) return a;
  const out = ca.map((v, i) => Math.round(v + (cb[i]! - v) * t));
  return `#${out.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

export interface PaletteTokens {
  bg: string;
  surface: string;
  text: string;
  accent: string;
}

/** Calm palette from the tokens. Park is a sage tint of the land, water a tint of the accent. */
export function buildPalette(tok: PaletteTokens, dark: boolean): VectorPalette {
  const sage = dark ? '#6f8f72' : '#8aa58a';
  return {
    land: tok.bg,
    water: mix(tok.bg, tok.accent, dark ? 0.2 : 0.17),
    park: mix(tok.bg, sage, dark ? 0.2 : 0.22),
    road: dark ? mix(tok.bg, tok.text, 0.08) : tok.surface,
    roadMajor: mix(tok.bg, tok.text, dark ? 0.16 : 0.1),
    building: mix(tok.bg, tok.text, dark ? 0.05 : 0.04),
    label: mix(tok.bg, tok.text, dark ? 0.62 : 0.58),
    halo: tok.bg,
  };
}

const SOURCE = 'ofm';
/** Name shown on a label: Latin first, the local script only when no Latin name exists. */
const NAME = ['coalesce', ['get', 'name_en'], ['get', 'name:latin'], ['get', 'name']] as const;
const FONT = [...VECTOR_TILE_PROVIDER.fontStack];

/** Layer ids that must never appear in the calm style (guarded by the unit test). */
export const FORBIDDEN_SOURCE_LAYERS = ['transportation_name', 'poi', 'housenumber', 'aerodrome_label', 'mountain_peak'] as const;

export function buildVectorStyle(p: VectorPalette): StyleSpecification {
  const road = (id: string, classes: string[], minzoom: number, color: string, width: unknown): LayerSpecification => ({
    id,
    type: 'line',
    source: SOURCE,
    'source-layer': 'transportation',
    minzoom,
    filter: ['all', ['in', ['get', 'class'], ['literal', classes]], ['!=', ['get', 'brunnel'], 'tunnel']],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': color, 'line-width': width as never },
  });
  const place = (id: string, classes: string[], minzoom: number, maxzoom: number, size: unknown): LayerSpecification => ({
    id,
    type: 'symbol',
    source: SOURCE,
    'source-layer': 'place',
    minzoom,
    maxzoom,
    filter: ['in', ['get', 'class'], ['literal', classes]],
    layout: {
      'text-field': [...NAME] as never,
      'text-font': FONT,
      'text-size': size as never,
      'text-max-width': 7,
      'text-letter-spacing': 0.04,
      'text-padding': 6,
    },
    paint: { 'text-color': p.label, 'text-halo-color': p.halo, 'text-halo-width': 1.4, 'text-halo-blur': 0.4 },
  });

  return {
    version: 8,
    name: 'tplan-calm',
    glyphs: VECTOR_TILE_PROVIDER.glyphs,
    sources: { [SOURCE]: { type: 'vector', url: VECTOR_TILE_PROVIDER.tilejson } },
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': p.land } },
      {
        id: 'landcover-green', type: 'fill', source: SOURCE, 'source-layer': 'landcover',
        filter: ['in', ['get', 'class'], ['literal', ['wood', 'grass']]],
        paint: { 'fill-color': p.park, 'fill-opacity': 0.55 },
      },
      { id: 'park', type: 'fill', source: SOURCE, 'source-layer': 'park', paint: { 'fill-color': p.park, 'fill-opacity': 0.8 } },
      { id: 'water', type: 'fill', source: SOURCE, 'source-layer': 'water', paint: { 'fill-color': p.water } },
      {
        id: 'waterway', type: 'line', source: SOURCE, 'source-layer': 'waterway', minzoom: 9,
        paint: { 'line-color': p.water, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.6, 16, 3] },
      },
      {
        id: 'building', type: 'fill', source: SOURCE, 'source-layer': 'building', minzoom: 15,
        paint: { 'fill-color': p.building },
      },
      road('road-minor', ['minor', 'service', 'track'], 13, p.road, ['interpolate', ['exponential', 1.4], ['zoom'], 13, 0.6, 18, 7]),
      road('road-main', ['secondary', 'tertiary'], 10, p.road, ['interpolate', ['exponential', 1.4], ['zoom'], 10, 0.6, 18, 11]),
      road('road-major', ['motorway', 'trunk', 'primary'], 5, p.roadMajor, ['interpolate', ['exponential', 1.4], ['zoom'], 5, 0.4, 10, 1.1, 18, 14]),
      place('label-city', ['city'], 4, 12, ['interpolate', ['linear'], ['zoom'], 4, 12, 11, 16]),
      place('label-town', ['town', 'village'], 8, 14, ['interpolate', ['linear'], ['zoom'], 8, 11, 13, 13]),
      place('label-district', ['suburb', 'neighbourhood', 'quarter'], 11, 18, ['interpolate', ['linear'], ['zoom'], 11, 10.5, 16, 12.5]),
    ],
  };
}
