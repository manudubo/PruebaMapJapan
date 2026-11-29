/**
 * Checks for an uploaded trip cover (docs/design/ux-redesign-v3/02-cover-image.md).
 *
 * The browser decodes the person's photo, crops it to 16:9 and re-encodes it as a small WebP or JPEG; the bytes that
 * reach the server are therefore never the original file. The server still does not trust the client: a hand-made
 * request can send anything, so every upload is checked here, structurally, before a single byte is stored:
 *
 *   - a hard size cap (COVER_MAX_BYTES) and a floor (an empty body is not a picture);
 *   - only two types, WebP and JPEG, recognised by their own signature, never by the Content-Type the caller claims
 *     (which must agree with the signature). No SVG, GIF, PNG, AVIF, HEIC: a vector or script-capable format has no
 *     way in, and the browser's own encoder only produces these two;
 *   - the container must be well formed to the point of its size field (RIFF length, JPEG start/end markers) and
 *     must declare a still image of at most COVER_MAX_SIDE pixels on each side (the client sends 1280x720), read from the
 *     header, so a small file that decodes to a huge bitmap is refused.
 *
 * Still not done: a decode. The Worker has no image library, so a file that is well formed but not decodable is
 * stored and simply fails to render in the browser (which falls back to the calm tint). It is served with a fixed
 * image content type, `nosniff` and a sandbox CSP, never inside HTML, so it cannot be anything but an image to a client.
 */

/** Hard cap on the stored picture. The client aims at 100 000 bytes; this leaves room for an encoder that overshoots. */
export const COVER_MAX_BYTES = 120_000;
/** Below this it is not a picture (the smallest valid WebP is a few dozen bytes; a real cover is tens of KB). */
export const COVER_MIN_BYTES = 64;
/** Either side, in pixels. The client sends 1280x720; 1920 leaves room for another client and no more. */
export const COVER_MAX_SIDE = 1920;
/** Total picture bytes one owner may keep (about 170 covers at the cap, 330 at the typical 60 KB). */
export const COVER_QUOTA_BYTES = 20 * 1024 * 1024;

export type CoverContentType = 'image/webp' | 'image/jpeg';

export type CoverProblem =
  | 'empty'
  | 'too_large'
  | 'unsupported_type'
  | 'type_mismatch'
  | 'malformed'
  | 'dimensions';

export type CoverCheck =
  | { ok: true; contentType: CoverContentType; width: number; height: number }
  | { ok: false; problem: CoverProblem };

const ascii = (b: Uint8Array, at: number, text: string): boolean => {
  for (let i = 0; i < text.length; i++) if (b[at + i] !== text.charCodeAt(i)) return false;
  return true;
};
const le16 = (b: Uint8Array, at: number): number => (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8);
const le24 = (b: Uint8Array, at: number): number => le16(b, at) | ((b[at + 2] ?? 0) << 16);
const le32 = (b: Uint8Array, at: number): number => (le24(b, at) | ((b[at + 3] ?? 0) << 24)) >>> 0;

type Dimensions = { width: number; height: number } | 'malformed';

/** Width and height of a still WebP (lossy, lossless or extended), read from the first chunk; 'malformed' otherwise. */
function webpDimensions(b: Uint8Array): Dimensions {
  // RIFF <size> WEBP, and the declared size must be the file's own (a truncated or padded file is not trusted).
  if (b.length < 30 || le32(b, 4) + 8 !== b.length) return 'malformed';
  if (ascii(b, 12, 'VP8 ')) {
    // Frame tag (3 bytes), start code 9D 01 2A, then 14-bit width and height.
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return 'malformed';
    return { width: le16(b, 26) & 0x3fff, height: le16(b, 28) & 0x3fff };
  }
  if (ascii(b, 12, 'VP8L')) {
    if (b[20] !== 0x2f) return 'malformed';
    const bits = le32(b, 21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (ascii(b, 12, 'VP8X')) {
    // Flags: bit 1 (0x02) is "animation". A cover is a still picture.
    if (((b[20] ?? 0) & 0x02) !== 0) return 'malformed';
    return { width: le24(b, 24) + 1, height: le24(b, 27) + 1 };
  }
  return 'malformed';
}

/** Width and height of a JPEG, read from its first SOF marker; 'malformed' without start/end markers or a frame header. */
function jpegDimensions(b: Uint8Array): Dimensions {
  if (b.length < 4 || b[b.length - 2] !== 0xff || b[b.length - 1] !== 0xd9) return 'malformed';
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return 'malformed';
    const marker = b[i + 1] ?? 0;
    if (marker === 0xff) { i += 1; continue; } // fill byte
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    const length = ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0);
    if (length < 2) return 'malformed';
    const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrame) {
      // Baseline (C0), extended (C1) and progressive (C2) only; arithmetic and lossless variants are not produced by a browser.
      if (marker > 0xc2) return 'malformed';
      if (length < 8 || i + 9 > b.length) return 'malformed';
      return { height: ((b[i + 5] ?? 0) << 8) | (b[i + 6] ?? 0), width: ((b[i + 7] ?? 0) << 8) | (b[i + 8] ?? 0) };
    }
    if (marker === 0xda) return 'malformed'; // start of scan before any frame header
    i += 2 + length;
  }
  return 'malformed';
}

/** Decide whether `bytes` may be stored as a cover. `claimed` is the request's Content-Type (parameters ignored). */
export function inspectCover(bytes: Uint8Array, claimed: string | undefined): CoverCheck {
  if (bytes.length === 0) return { ok: false, problem: 'empty' };
  if (bytes.length > COVER_MAX_BYTES) return { ok: false, problem: 'too_large' };
  if (bytes.length < COVER_MIN_BYTES) return { ok: false, problem: 'malformed' };

  let contentType: CoverContentType;
  if (ascii(bytes, 0, 'RIFF') && ascii(bytes, 8, 'WEBP')) contentType = 'image/webp';
  else if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) contentType = 'image/jpeg';
  else return { ok: false, problem: 'unsupported_type' };

  const mime = (claimed ?? '').split(';')[0]!.trim().toLowerCase();
  if (mime !== contentType) return { ok: false, problem: mime === 'image/webp' || mime === 'image/jpeg' ? 'type_mismatch' : 'unsupported_type' };

  const dims = contentType === 'image/webp' ? webpDimensions(bytes) : jpegDimensions(bytes);
  if (dims === 'malformed') return { ok: false, problem: 'malformed' };
  if (dims.width < 1 || dims.height < 1 || dims.width > COVER_MAX_SIDE || dims.height > COVER_MAX_SIDE) {
    return { ok: false, problem: 'dimensions' };
  }
  return { ok: true, contentType, width: dims.width, height: dims.height };
}

/** The version of a stored cover: the first 16 hex digits of its SHA-256 (ETag and cache key). */
export async function coverVersion(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest).subarray(0, 8)].map((n) => n.toString(16).padStart(2, '0')).join('');
}

/** A `?v=` value the route will treat as "this exact version" (16 hex digits). */
export const COVER_VERSION_RE = /^[0-9a-f]{16}$/;
