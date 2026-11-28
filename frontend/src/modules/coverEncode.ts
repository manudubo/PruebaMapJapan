/**
 * The canvas half of the trip cover picture (the rules and the size ladder are in coverImage.ts). Loaded only when somebody
 * picks a photo, so the editor never pays for it. Needs a real browser (canvas, createImageBitmap): the Vitest suite covers
 * the pure half, tests/e2e/trip-cover.spec.ts runs this one in Chromium.
 */

import {
  COVER_HARD_BYTES,
  COVER_TARGET_BYTES,
  cropRect,
  fitToBudget,
  outputSize,
  slack,
  type Focus,
} from './coverImage';

export class CoverDecodeError extends Error {
  constructor() {
    super('cover-decode'); // a code, never shown: the editor says it in the person's language
    this.name = 'CoverDecodeError';
  }
}

/** A photo decoded in memory, with orientation applied. It is released with `close()`; the original file is never kept. */
export interface Photo {
  width: number;
  height: number;
  /** Which axes have room to slide the 16:9 frame (hide the position controls on the other). */
  slack: { x: boolean; y: boolean };
  source: CanvasImageSource;
  close(): void;
}

export async function loadPhoto(file: Blob): Promise<Photo> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return { width: bitmap.width, height: bitmap.height, slack: slack(bitmap.width, bitmap.height), source: bitmap, close: () => bitmap.close() };
  } catch {
    // Older WebKit has no options argument, and some formats only decode through an <img>.
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return { width: img.naturalWidth, height: img.naturalHeight, slack: slack(img.naturalWidth, img.naturalHeight), source: img, close: () => {} };
  } catch {
    throw new CoverDecodeError();
  } finally {
    URL.revokeObjectURL(url);
  }
}

let webp: boolean | undefined;
/** Whether this browser can encode WebP in a canvas (Safari before 17 cannot and silently answers PNG). */
function canEncodeWebp(): boolean {
  webp ??= document.createElement('canvas').toDataURL('image/webp').startsWith('data:image/webp');
  return webp;
}

export interface Cover {
  blob: Blob;
  bytes: number;
  type: 'image/webp' | 'image/jpeg';
  width: number;
  height: number;
  quality: number;
  scale: number;
  tries: number;
}

/**
 * Cut the 16:9 frame placed by `focus` out of the photo and encode it under the budget. Null when even the smallest step
 * of the ladder is over it (the caller asks for a simpler picture); a picture over the server's cap is never returned.
 */
export async function encodeCover(photo: Photo, focus: Focus, budget: number = COVER_TARGET_BYTES): Promise<Cover | null> {
  const crop = cropRect(photo.width, photo.height, focus);
  const type = canEncodeWebp() ? 'image/webp' : 'image/jpeg';
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new CoverDecodeError();

  const fitted = await fitToBudget<Blob>(async ({ quality, scale }) => {
    const { width, height } = outputSize(crop, scale);
    canvas.width = width;
    canvas.height = height;
    // Opaque: a transparent PNG must not turn black in JPEG nor carry an alpha plane in WebP.
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(photo.source, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
    if (!blob || blob.type !== type) throw new CoverDecodeError();
    return { bytes: blob.size, blob };
  }, Math.min(budget, COVER_HARD_BYTES));

  if (!fitted) return null;
  const { width, height } = outputSize(crop, fitted.scale);
  return { blob: fitted.blob, bytes: fitted.bytes, type, width, height, quality: fitted.quality, scale: fitted.scale, tries: fitted.tries };
}
