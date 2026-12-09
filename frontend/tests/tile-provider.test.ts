import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import * as L from 'leaflet';
import { THEME_CONFIG } from '@/modules/theme';
import { TILE_PROVIDER, KEY_REQUIRED_TILE_HOSTS, tileCspSources, resolveTileProvider, TileConfigError } from '@/data/tiles';
import { createBaseMap, switchBaseMapTheme } from '@/modules/baseMap';
import { buildCsp, tileProviderFromEnv } from '../build/cspPlugin';

// Guard for the "API KEY REQUIRED" regression: CartoDB tiles started returning a
// placeholder image (HTTP 200), and nothing in the test suite noticed because every
// e2e spec stubs tiles. These checks pin the tile configuration to an allow-list of
// keyless hosts and keep the CSP / service worker / attribution in sync with it.

const hostOf = (template: string): string => new URL(template.replace(/\{[a-z]\}/g, 'a')).hostname;
const matchesHost = (host: string, banned: string): boolean => host === banned || host.endsWith(`.${banned}`);

describe('tile provider configuration', () => {
  it.each(Object.entries(THEME_CONFIG))('%s theme uses an https tile URL on an allow-listed host', (_theme, cfg) => {
    expect(cfg.tileUrl).toMatch(/^https:\/\//);
    expect(TILE_PROVIDER.hosts).toContain(hostOf(cfg.tileUrl));
  });

  it('never points at a host that needs an API key (CartoDB, Stadia, Thunderforest, ...)', () => {
    const configured = [TILE_PROVIDER.url, ...Object.values(THEME_CONFIG).map((c) => c.tileUrl)].map(hostOf);
    for (const host of [...configured, ...TILE_PROVIDER.hosts]) {
      for (const banned of KEY_REQUIRED_TILE_HOSTS) expect(matchesHost(host, banned), `${host} ~ ${banned}`).toBe(false);
    }
  });

  it('keeps the URL template free of key/token parameters and subdomain rotation', () => {
    expect(TILE_PROVIDER.url).not.toMatch(/key|token|access/i);
    // {s} would expand to hosts that are not in the allow-list / CSP.
    expect(TILE_PROVIDER.url).not.toContain('{s}');
  });

  it('carries the attribution the OSM licence requires', () => {
    expect(TILE_PROVIDER.attribution).toContain('OpenStreetMap');
    expect(TILE_PROVIDER.attribution).toContain('contributors');
    expect(TILE_PROVIDER.attribution).toContain('href="https://www.openstreetmap.org/copyright"');
  });

  it('CSP img-src allows exactly the configured tile hosts and no longer CartoDB', () => {
    const imgSrc = buildCsp({ apiUrl: undefined, keycloakUrl: undefined, target: 'build' })
      .split('; ')
      .find((d) => d.startsWith('img-src '))!;
    for (const src of tileCspSources()) expect(imgSrc.split(' ')).toContain(src);
    expect(imgSrc).not.toContain('cartocdn');
  });

  it('service worker never caches tiles (they are network-only, per the OSM tile policy)', () => {
    const sw = readFileSync(resolve(__dirname, '../public/sw.js'), 'utf8');
    const list = /NETWORK_ONLY_DOMAINS = \[([^\]]*)\]/.exec(sw)![1]!;
    for (const host of TILE_PROVIDER.hosts) expect(list).toContain(`'${host}'`);
  });
});

describe('createBaseMap', () => {
  let el: HTMLDivElement;
  beforeEach(() => {
    document.documentElement.setAttribute('data-theme', 'light');
    el = document.createElement('div');
    el.id = 'map';
    document.body.appendChild(el);
  });
  afterEach(() => {
    el.remove();
    document.documentElement.removeAttribute('data-theme');
  });

  it('shows a visible attribution control with the OSM credit', () => {
    createBaseMap(el, [35, 135], 10);
    const attribution = el.querySelector('.leaflet-control-attribution');
    expect(attribution).not.toBeNull();
    expect(attribution!.textContent).toContain('OpenStreetMap contributors');
    expect(attribution!.querySelector('a[href="https://www.openstreetmap.org/copyright"]')).not.toBeNull();
  });

  it('uses the provider URL and zoom limit', () => {
    const { tileLayer } = createBaseMap(el, [35, 135], 10);
    expect((tileLayer as unknown as { _url: string })._url).toBe(TILE_PROVIDER.url);
    expect(tileLayer.options.maxZoom).toBe(TILE_PROVIDER.maxZoom);
  });

  it('theme switch keeps the same tile layer (dark is a CSS filter, no tile reload)', () => {
    const { map, tileLayer } = createBaseMap(el, [35, 135], 10);
    let redraws = 0;
    tileLayer.on('loading', () => redraws++);
    document.documentElement.setAttribute('data-theme', 'dark');
    const after = switchBaseMapTheme(tileLayer);
    expect(after).toBe(tileLayer);
    expect(map.hasLayer(tileLayer)).toBe(true);
    expect(redraws).toBe(0);
  });

  it('shows a polite notice when tiles fail before any loaded, and clears it on the first good tile', () => {
    const { tileLayer } = createBaseMap(el, [35, 135], 10);
    const tile = document.createElement('img');
    tileLayer.fire('tileerror', { tile, coords: L.point(0, 0) });
    tileLayer.fire('tileerror', { tile, coords: L.point(1, 0) });
    const notices = el.querySelectorAll('.map-tile-notice');
    expect(notices).toHaveLength(1);
    expect(notices[0]!.getAttribute('role')).toBe('status');
    expect(el.classList.contains('map-tiles-failed')).toBe(true);

    tileLayer.fire('tileload', { tile, coords: L.point(2, 0) });
    expect(el.querySelector('.map-tile-notice')).toBeNull();
    expect(el.classList.contains('map-tiles-failed')).toBe(false);
  });
});

describe('tile provider selection (VITE_TILE_PROVIDER / VITE_TILE_URL)', () => {
  const csp = (env: Record<string, string>): string =>
    buildCsp({ apiUrl: undefined, keycloakUrl: undefined, target: 'build', tileProvider: tileProviderFromEnv(env) });
  const imgSrc = (env: Record<string, string>): string[] => csp(env).split('; ').find((d) => d.startsWith('img-src '))!.split(' ');

  it('defaults to OSM when nothing is set, and the default build keeps the exact same img-src', () => {
    expect(resolveTileProvider(undefined)).toBe(TILE_PROVIDER);
    expect(resolveTileProvider('')).toBe(TILE_PROVIDER);
    expect(resolveTileProvider('osm', 'https://ignored.example/{z}/{x}/{y}.png').hosts).toEqual(['tile.openstreetmap.org']);
    expect(imgSrc({})).toContain('https://tile.openstreetmap.org');
  });

  it('selfhost: https URL puts exactly its host in img-src and drops OSM', () => {
    const env = { VITE_TILE_PROVIDER: 'selfhost', VITE_TILE_URL: 'https://tiles.example.org:8443/{z}/{x}/{y}.png' };
    const p = tileProviderFromEnv(env);
    expect(p.hosts).toEqual(['tiles.example.org:8443']);
    expect(p.attribution).toContain('OpenStreetMap');
    expect(imgSrc(env)).toContain('https://tiles.example.org:8443');
    expect(imgSrc(env)).not.toContain('https://tile.openstreetmap.org');
  });

  it('selfhost: a root-relative path is same-origin, so no extra host and no OSM host', () => {
    const env = { VITE_TILE_PROVIDER: 'selfhost', VITE_TILE_URL: '/tiles/{z}/{x}/{y}.png' };
    expect(tileProviderFromEnv(env).hosts).toEqual([]);
    expect(imgSrc(env)).not.toContain('https://tile.openstreetmap.org');
    expect(imgSrc(env).some((s) => s.startsWith('https://') && /tile/.test(s))).toBe(false);
  });

  it.each([
    ['unknown id', 'mapbox', undefined],
    ['missing URL', 'selfhost', undefined],
    ['missing {y}', 'selfhost', 'https://t.example.org/{z}/{x}.png'],
    ['subdomain rotation', 'selfhost', 'https://{s}.example.org/{z}/{x}/{y}.png'],
    ['http', 'selfhost', 'http://t.example.org/{z}/{x}/{y}.png'],
    ['protocol-relative', 'selfhost', '//t.example.org/{z}/{x}/{y}.png'],
    ['a key in the URL', 'selfhost', 'https://t.example.org/{z}/{x}/{y}.png?key=abc'],
    ['credentials in the URL', 'selfhost', 'https://u:p@t.example.org/{z}/{x}/{y}.png'],
    ['a key-required host', 'selfhost', 'https://a.basemaps.cartocdn.com/{z}/{x}/{y}.png'],
    ['a CSP-breaking host', 'selfhost', "https://t.example.org;script-src */{z}/{x}/{y}.png"],
  ])('rejects %s', (_name, id, url) => {
    expect(() => resolveTileProvider(id, url)).toThrow(TileConfigError);
  });

  it('the build (csp plugin) fails on a bad value instead of shipping a mismatched policy', () => {
    expect(() => tileProviderFromEnv({ VITE_TILE_PROVIDER: 'selfhost' })).toThrow(TileConfigError);
  });

  it('service worker treats any Z/X/Y tile URL as network-only, whatever the host', () => {
    const sw = readFileSync(resolve(__dirname, '../public/sw.js'), 'utf8');
    const fn = /function isTileUrl\(url\) \{[\s\S]*?\n\}/.exec(sw)![0];
    const isTileUrl = new Function(`${fn}; return isTileUrl;`)() as (u: string) => boolean;
    expect(isTileUrl('https://tiles.example.org/12/3592/1622.png')).toBe(true);
    expect(isTileUrl('https://x.test/tiles/5/10/12@2x.webp')).toBe(true);
    expect(isTileUrl('https://x.test/tiles/5/10/12.pbf')).toBe(true);
    expect(isTileUrl('https://x.test/assets/main-abc123.js')).toBe(false);
    expect(isTileUrl('https://x.test/index.html')).toBe(false);
    expect(sw).toMatch(/isTileUrl\(url\) \|\|/);
  });
});
