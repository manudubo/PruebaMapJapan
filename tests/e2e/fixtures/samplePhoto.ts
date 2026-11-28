import { deflateSync } from 'node:zlib';

/**
 * A PNG made on the spot, for the file chooser of the cover specs (no binary file in the repo). `kind`:
 *   'photo'    smooth colour fields with a little grain: compresses like a real photo does
 *   'portrait' the same, taller than wide (a phone held upright): the 16:9 frame has to slide up and down
 *   'noise'    uniform random pixels: the worst case for any encoder
 */
export function samplePng(width: number, height: number, kind: 'photo' | 'portrait' | 'noise' = 'photo'): Buffer {
  const row = width * 4 + 1;
  const raw = Buffer.alloc(row * height);
  let seed = 1234567;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 0x100000000; };
  for (let y = 0; y < height; y++) {
    const base = y * row;
    raw[base] = 0;
    for (let x = 0; x < width; x++) {
      const o = base + 1 + x * 4;
      if (kind === 'noise') {
        raw[o] = (rnd() * 256) | 0; raw[o + 1] = (rnd() * 256) | 0; raw[o + 2] = (rnd() * 256) | 0;
      } else {
        const u = x / width;
        const v = y / height;
        const grain = (rnd() - 0.5) * 10;
        raw[o] = Math.max(0, Math.min(255, 40 + 190 * u + 30 * Math.sin(v * 9) + grain));
        raw[o + 1] = Math.max(0, Math.min(255, 70 + 120 * v + 50 * Math.sin(u * 14 + v * 3) + grain));
        raw[o + 2] = Math.max(0, Math.min(255, 150 - 80 * u + 60 * Math.cos(v * 6) + grain));
      }
      raw[o + 3] = 255;
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf: Buffer): number => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 3 })), chunk('IEND', Buffer.alloc(0))]);
}

/** What `setInputFiles` / a file chooser takes. */
export const asUpload = (name: string, buffer: Buffer, mimeType = 'image/png') => ({ name, mimeType, buffer });
