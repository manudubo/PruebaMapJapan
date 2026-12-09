// A11Y-05: landing / city-page LCP regressions. Static checks on the page sources and public assets
// (the production build copies them verbatim; Vite only prefixes the base path).
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync, statSync } from 'fs';
import { resolve } from 'path';

const root = resolve(__dirname, '..');
const read = (p: string): string => readFileSync(resolve(root, p), 'utf8');
const pages = readdirSync(root).filter((f) => f.endsWith('.html'));
const kb = (p: string): number => statSync(resolve(root, 'public', p)).size / 1024;

describe('no font-load opacity gate', () => {
  it.each(pages)('%s does not hide <body> until fonts/load', (page) => {
    const html = read(page);
    expect(html).not.toMatch(/body\s*\{[^}]*opacity:\s*0/);
    expect(html).not.toContain('document.fonts.ready');
    expect(html).not.toMatch(/addEventListener\('load',[^)]*classList\.add\('ready'\)/);
  });

  it('web font stays non-blocking with font-display: swap', () => {
    // Self-hosted (PRIV-01): every Inter face swaps in, and none is requested by a blocking link.
    const faces = read('src/styles/core.css').match(/@font-face\s*\{[^}]*font-family:\s*'Inter'[^}]*\}/g) ?? [];
    expect(faces.length).toBeGreaterThan(0);
    for (const f of faces) expect(f).toMatch(/font-display:\s*swap/);
    expect(read('index.html')).not.toMatch(/fonts\.googleapis\.com/);
  });

  it('declares a metric-matched Inter fallback so the swap does not shift layout', () => {
    const css = read('src/styles/core.css');
    expect(css).toMatch(/@font-face\s*\{[^}]*font-family:\s*'Inter Fallback'[^}]*size-adjust:\s*[\d.]+%[^}]*ascent-override/s);
    expect(css).toMatch(/--jp-font:\s*'Inter',\s*'Inter Fallback'/);
  });

  it('reserves the one nav row until the nav upgrades (CLS); the search field lives inside that row', () => {
    const css = read('src/styles/core.css');
    expect(css).toMatch(/travel-nav:not\(:defined\)\s*\{[^}]*min-height:\s*57px/);
    // No second row to reserve: <search-bar> is slotted into the nav row.
    expect(css).not.toMatch(/search-bar:not\(:defined\)/);
  });
});

describe('landing hero image (LCP)', () => {
  const html = read('index.html');
  const widths = [1170, 1600, 2000]; // real pixel widths: phones at 3x, desktop, large screens (native size of the art, never enlarged)

  it('is preloaded as a high-priority image for every size bucket', () => {
    for (const w of widths) {
      const re = new RegExp(`<link rel="preload" as="image" href="/landing-photo-v4-${w}\\.avif" type="image/avif" media="[^"]+" fetchpriority="high">`);
      expect(html).toMatch(re);
    }
  });

  it('is declared in CSS (image-set avif -> webp -> jpg), not injected by JS after load', () => {
    for (const w of widths) {
      expect(html).toContain(`url('/landing-photo-v4-${w}.avif') type('image/avif'), url('/landing-photo-v4-${w}.webp') type('image/webp'), url('/landing-photo-v4.jpg') type('image/jpeg')`);
    }
    expect(html).not.toContain("setProperty('--landing-hero-image'");
  });

  it('only references files that exist', () => {
    const urls = [...html.matchAll(/(?:href=|url\()['"]?\/(landing-photo[^'")\s]*)/g)].map((m) => m[1]);
    expect(urls.length).toBeGreaterThanOrEqual(9);
    for (const u of urls) expect(existsSync(resolve(root, 'public', u)), u).toBe(true);
  });

  it('keeps the file sizes within budget', () => {
    expect(kb('landing-photo-v4-1170.avif')).toBeLessThanOrEqual(30); // phones
    expect(kb('landing-photo-v4-1600.avif')).toBeLessThanOrEqual(60);
    expect(kb('landing-photo-v4-2000.avif')).toBeLessThanOrEqual(120);
    for (const w of widths) expect(kb(`landing-photo-v4-${w}.webp`)).toBeLessThanOrEqual(130);
    expect(kb('landing-photo-v4.jpg')).toBeLessThanOrEqual(150); // was 677 KB
  });
});

describe('non-critical JS stays off the critical path', () => {
  const main = read('src/main.ts');

  it('main.ts does not statically import Leaflet-backed modules', () => {
    expect(main).not.toMatch(/from '@\/modules\/(map|overviewMap|baseMap)'/);
    expect(main).not.toMatch(/from 'leaflet'/);
  });

  it('loads the map code on demand', () => {
    expect(main).toContain("import('@/modules/map')");
    expect(main).toContain("import('@/modules/overviewMap')");
  });

  it('each lazily loaded map module brings its own leaflet.css (it no longer rides in the entry chunk)', () => {
    expect(read('src/modules/overviewMap.ts')).toContain("import 'leaflet/dist/leaflet.css'");
    expect(read('src/modules/map.ts')).toContain("import 'leaflet/dist/leaflet.css'");
  });

  it('the landing observer module does not import Leaflet', () => {
    expect(read('src/modules/overviewLazy.ts')).not.toMatch(/from 'leaflet'/);
    expect(read('src/modules/nav.ts')).not.toMatch(/from 'leaflet'/);
  });
});
