// Contract of the PWA shell: theme-color in the manifest matches the metas the plugin injects, the maskable
// icon is a real separate file with its content inside the 80% safe zone, and the shortcut exists.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { THEME_COLOR_LIGHT } from '../build/mobileMetaPlugin';

const root = resolve(__dirname, '..');
const manifest = JSON.parse(readFileSync(resolve(root, 'public/manifest.json'), 'utf8')) as {
  id: string;
  lang: string;
  start_url: string;
  theme_color: string;
  background_color: string;
  icons: Array<{ src: string; purpose?: string; sizes: string }>;
  shortcuts: Array<{ name: string; url: string }>;
};

/** Decode the RGB PNGs the generator writes (filter 0, 8-bit truecolour). */
function decode(file: string): { size: number; px: (x: number, y: number) => [number, number, number] } {
  const buf = readFileSync(file);
  const size = buf.readUInt32BE(16);
  let off = 8;
  const idat: Buffer[] = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    if (buf.toString('ascii', off + 4, off + 8) === 'IDAT') idat.push(buf.subarray(off + 8, off + 8 + len));
    off += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = 1 + size * 3;
  return {
    size,
    px: (x, y) => {
      const i = y * stride + 1 + x * 3;
      return [raw[i]!, raw[i + 1]!, raw[i + 2]!];
    },
  };
}

describe('manifest shell', () => {
  it('has a stable id and a language', () => {
    expect(manifest.id).toBeTruthy();
    // Before the manifest had an id, the browser used the start_url as the app identity. Keeping the id
    // equal to it means an already installed PWA is not treated as a different app.
    expect(manifest.id).toBe(manifest.start_url);
    expect(manifest.lang).toBe('en');
  });

  it('theme and background colours match the light theme-color meta', () => {
    expect(manifest.theme_color).toBe(THEME_COLOR_LIGHT);
    expect(manifest.background_color).toBe(THEME_COLOR_LIGHT);
  });

  it('shortcut "Mis viajes" opens the dashboard with a relative (base-safe) url', () => {
    const s = manifest.shortcuts.find((x) => x.name === 'Mis viajes');
    expect(s?.url).toBe('./dashboard.html');
  });

  it('maskable icon is its own file, not the "any" 512', () => {
    const mask = manifest.icons.find((i) => i.purpose === 'maskable')!;
    const any = manifest.icons.find((i) => i.sizes === '512x512' && i.purpose === 'any')!;
    expect(mask.src).not.toBe(any.src);
    expect(readFileSync(resolve(root, 'public', mask.src)).equals(readFileSync(resolve(root, 'public', any.src)))).toBe(false);
  });

  it('maskable icon keeps all non-background pixels inside the central 80% circle, with a full-bleed background', () => {
    const mask = manifest.icons.find((i) => i.purpose === 'maskable')!;
    const img = decode(resolve(root, 'public', mask.src));
    const c = (img.size - 1) / 2;
    const safe = img.size * 0.4;
    expect(img.px(0, 0)).toEqual([255, 255, 255]);
    expect(img.px(img.size - 1, img.size - 1)).toEqual([255, 255, 255]);
    let drawn = 0;
    for (let y = 0; y < img.size; y++) {
      for (let x = 0; x < img.size; x++) {
        if (img.px(x, y).join() === '255,255,255') continue;
        drawn++;
        expect(Math.hypot(x - c, y - c)).toBeLessThanOrEqual(safe);
      }
    }
    expect(drawn).toBeGreaterThan(1000);
  });
});
