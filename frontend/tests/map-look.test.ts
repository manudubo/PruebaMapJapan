import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as L from 'leaflet';
import { MARKER_SCALE_MIN, installMarkerScale, markerScaleForZoom, markerSpacingForZoom } from '../src/modules/markerScale';
import { MARKER_SPACING } from '../src/modules/declutter';

const css = readFileSync(resolve(__dirname, '../src/styles/map.css'), 'utf8');

describe('marker scale by zoom', () => {
  it('is smaller far out, full size at street level, never below the 24px target', () => {
    expect(markerScaleForZoom(10)).toBe(MARKER_SCALE_MIN);
    expect(markerScaleForZoom(12)).toBe(MARKER_SCALE_MIN);
    expect(markerScaleForZoom(13)).toBeGreaterThan(MARKER_SCALE_MIN);
    expect(markerScaleForZoom(14)).toBe(1);
    expect(markerScaleForZoom(18)).toBe(1);
    expect(28 * MARKER_SCALE_MIN).toBeGreaterThanOrEqual(24);
  });
  it('is monotonic and deterministic', () => {
    let prev = 0;
    for (let z = 1; z <= 19; z++) {
      const s = markerScaleForZoom(z);
      expect(s).toBeGreaterThanOrEqual(prev);
      expect(markerScaleForZoom(z)).toBe(s);
      prev = s;
    }
    expect(markerScaleForZoom(NaN)).toBe(1);
  });
  it('declutter spacing shrinks with the squares but keeps a gap', () => {
    expect(markerSpacingForZoom(18)).toBe(MARKER_SPACING);
    expect(markerSpacingForZoom(11)).toBeLessThan(MARKER_SPACING);
    expect(markerSpacingForZoom(11)).toBeGreaterThan(32 * MARKER_SCALE_MIN);
  });
  it('writes --jp-marker-scale on the container and follows zoomend', () => {
    const el = document.createElement('div');
    el.style.width = '400px';
    el.style.height = '300px';
    document.body.appendChild(el);
    const map = L.map(el).setView([35.68, 139.76], 12);
    const stop = installMarkerScale(map);
    expect(el.style.getPropertyValue('--jp-marker-scale')).toBe(String(MARKER_SCALE_MIN));
    map.setView([35.68, 139.76], 15, { animate: false });
    expect(el.style.getPropertyValue('--jp-marker-scale')).toBe('1');
    stop();
    map.remove();
    el.remove();
  });
});

describe('map.css look rules', () => {
  it('mutes the tiles in light mode only', () => {
    expect(css).toMatch(/html:not\(\[data-theme="dark"\]\) \.leaflet-container \.leaflet-tile-pane\s*\{[^}]*filter:[^}]*saturate\(/);
  });
  it('V4-09: both themes lower the contrast and the saturation of the basemap, markers untouched', () => {
    const num = (re: RegExp): number => Number(re.exec(css)![1]);
    const light = num(/html:not\(\[data-theme="dark"\]\) \.leaflet-container \.leaflet-tile-pane\s*\{[^}]*?filter:[^}]*?saturate\(([\d.]+)\)/);
    const lightContrast = num(/html:not\(\[data-theme="dark"\]\) \.leaflet-container \.leaflet-tile-pane\s*\{[^}]*?filter:[^}]*?contrast\(([\d.]+)\)/);
    expect(light).toBeLessThanOrEqual(0.1);
    expect(lightContrast).toBeLessThanOrEqual(0.7);
    expect(css).toMatch(/html\[data-theme="dark"\] \.leaflet-container \.leaflet-tile-pane\s*\{\s*filter: invert\(1\)[^}]*contrast\(0\.[0-7]\d*\)/);
    // the filter is on the tile pane only: never on the marker or overlay panes
    expect(css).not.toMatch(/(marker-pane|overlay-pane|popup-pane)\s*\{[^}]*filter:/);
  });
  it('brings highlighted and focused markers to the front', () => {
    expect(css).toMatch(/\.is-highlighted,[^{]*:focus-visible[^{]*\{\s*z-index: var\(--map-marker-front\) !important/);
  });
  it('separates markers with a 1px square edge and no radius', () => {
    expect(css).toMatch(/box-shadow: 0 0 0 1px var\(--jp-white\)/);
    expect(css).not.toMatch(/border-radius:\s*[1-9]/);
  });
  it('draws the route in an ink token, not a fixed blue', () => {
    expect(css).toMatch(/stroke-dasharray="8, 8"\][^}]*stroke: var\(--jp-text\)/);
    expect(css).not.toMatch(/#0071e3|#007aff|#0a84ff/i);
  });
  it('keeps 44px targets for the zoom buttons and the expand button on touch', () => {
    expect(css).toMatch(/@media \(pointer: coarse\)\s*\{\s*html \.leaflet-container \.leaflet-control-zoom\.leaflet-bar a\s*\{[^}]*var\(--jp-target\)/);
    expect(css).toMatch(/@media \(pointer: coarse\)\s*\{\s*\.map-expand-btn\s*\{\s*min-height: var\(--jp-target\)/);
  });
});
