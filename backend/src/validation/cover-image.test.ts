import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { COVER_MAX_BYTES, COVER_MAX_SIDE, coverVersion, inspectCover } from './cover-image';

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`../test-utils/fixtures/${name}`, import.meta.url).pathname));
const WEBP = fixture('cover.webp'); // 640x360, a real encode of a photo
const JPEG = fixture('cover.jpg'); // 640x360

/** A copy of `bytes` with the RIFF size field fixed up, after a patch that changed the length. */
function rewrap(bytes: Uint8Array): Uint8Array {
  const out = bytes.slice();
  new DataView(out.buffer).setUint32(4, out.length - 8, true);
  return out;
}

describe('inspectCover: what may be stored', () => {
  it('accepts a real WebP and a real JPEG and reads their size from the header', () => {
    expect(inspectCover(WEBP, 'image/webp')).toEqual({ ok: true, contentType: 'image/webp', width: 640, height: 360 });
    expect(inspectCover(JPEG, 'image/jpeg')).toEqual({ ok: true, contentType: 'image/jpeg', width: 640, height: 360 });
  });

  it('ignores Content-Type parameters and case', () => {
    expect(inspectCover(WEBP, 'IMAGE/WEBP; charset=binary').ok).toBe(true);
  });

  it('decides by the bytes, and the claimed type must agree', () => {
    expect(inspectCover(WEBP, 'image/jpeg')).toEqual({ ok: false, problem: 'type_mismatch' });
    expect(inspectCover(JPEG, 'image/webp')).toEqual({ ok: false, problem: 'type_mismatch' });
    expect(inspectCover(WEBP, 'image/png')).toEqual({ ok: false, problem: 'unsupported_type' });
    expect(inspectCover(WEBP, undefined)).toEqual({ ok: false, problem: 'unsupported_type' });
  });

  it('refuses SVG, PNG, GIF, HTML and script, whatever they claim to be', () => {
    const text = (s: string) => new TextEncoder().encode(s.padEnd(200, ' '));
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(200).fill(0)]);
    const gif = new Uint8Array([...new TextEncoder().encode('GIF89a'), ...new Array(200).fill(0)]);
    for (const [bytes, claim] of [
      [text('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'image/svg+xml'],
      [text('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'image/webp'],
      [text('<!doctype html><script>alert(1)</script>'), 'image/jpeg'],
      [png, 'image/png'],
      [png, 'image/webp'],
      [gif, 'image/gif'],
    ] as const) {
      expect(inspectCover(bytes, claim), claim).toEqual({ ok: false, problem: 'unsupported_type' });
    }
  });

  it('refuses an empty body, a body over the cap and a stub too small to be a picture', () => {
    expect(inspectCover(new Uint8Array(0), 'image/webp')).toEqual({ ok: false, problem: 'empty' });
    const big = new Uint8Array(COVER_MAX_BYTES + 1);
    big.set(WEBP.subarray(0, 30));
    expect(inspectCover(big, 'image/webp')).toEqual({ ok: false, problem: 'too_large' });
    expect(inspectCover(WEBP.subarray(0, 20), 'image/webp')).toEqual({ ok: false, problem: 'malformed' });
  });

  it('refuses a truncated or padded file: the container must be the size it declares', () => {
    expect(inspectCover(WEBP.subarray(0, WEBP.length - 2), 'image/webp')).toEqual({ ok: false, problem: 'malformed' });
    const padded = new Uint8Array(WEBP.length + 4);
    padded.set(WEBP);
    expect(inspectCover(padded, 'image/webp')).toEqual({ ok: false, problem: 'malformed' });
    expect(inspectCover(JPEG.subarray(0, JPEG.length - 2), 'image/jpeg')).toEqual({ ok: false, problem: 'malformed' });
  });

  it('refuses a picture whose header declares more than 1920 pixels on a side', () => {
    // VP8 (lossy) keeps the size in 14-bit fields at offset 26 and 28: patch the width to 4000.
    const wide = WEBP.slice();
    expect(String.fromCharCode(...wide.subarray(12, 16))).toBe('VP8 ');
    new DataView(wide.buffer).setUint16(26, 4000, true);
    expect(inspectCover(wide, 'image/webp')).toEqual({ ok: false, problem: 'dimensions' });
    // The same for a JPEG: the SOF segment holds height then width.
    const tall = JPEG.slice();
    const sof = tall.findIndex((b, i) => b === 0xff && tall[i + 1] === 0xc0);
    expect(sof).toBeGreaterThan(0);
    new DataView(tall.buffer).setUint16(sof + 5, COVER_MAX_SIDE + 1, false);
    expect(inspectCover(tall, 'image/jpeg')).toEqual({ ok: false, problem: 'dimensions' });
  });

  it('refuses an animated WebP and a RIFF that is not WebP', () => {
    const animated = new Uint8Array(80);
    animated.set(new TextEncoder().encode('RIFF'));
    animated.set(new TextEncoder().encode('WEBPVP8X'), 8);
    animated[20] = 0x02; // animation flag
    expect(inspectCover(rewrap(animated), 'image/webp')).toEqual({ ok: false, problem: 'malformed' });
    const wav = new Uint8Array(80);
    wav.set(new TextEncoder().encode('RIFF'));
    wav.set(new TextEncoder().encode('WAVEfmt '), 8);
    expect(inspectCover(rewrap(wav), 'image/webp')).toEqual({ ok: false, problem: 'unsupported_type' });
  });

  it('coverVersion is a stable 16-hex digest of the bytes', async () => {
    const a = await coverVersion(WEBP);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(await coverVersion(WEBP)).toBe(a);
    expect(await coverVersion(JPEG)).not.toBe(a);
  });
});
