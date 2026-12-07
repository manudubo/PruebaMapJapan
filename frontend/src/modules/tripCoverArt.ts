/**
 * The generated cover of a trip card that has no photo (V4-02): calm, flat, square, the same for the same name every time.
 *
 * Nothing random and nothing stored: a 32-bit FNV-1a hash of the trip name picks
 *  - `colour`: one of the eight marker tokens (`--jp-marker-1` to `-8`, the app's own city colours), which the stylesheet mixes into the
 *    page surface at a low strength, so light and dark both stay quiet;
 *  - `shape`: one of six flat compositions (two bands, a base, a diagonal, a block, stripes, steps), drawn in CSS with hard colour stops;
 *  - `x`: where the composition breaks, 30 to 70 per cent of the width.
 * Different trips look different at a glance, and a rename is the only thing that changes a cover. No emoji, no glyph, no letter.
 */

export interface CoverArt {
  /** 1 to 8: which `--jp-marker-N` token tints the cover. */
  colour: number;
  /** 0 to 5: which composition `dashboard.css` draws (`data-art`). */
  shape: number;
  /** 30 to 70: where the composition breaks, in per cent of the width. */
  x: number;
}

export const COVER_SHAPES = 6;
export const COVER_COLOURS = 8;

/** FNV-1a, 32 bit, over the UTF-16 code units of the text. */
export function hashName(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function coverArt(name: string): CoverArt {
  const h = hashName(name.normalize('NFC').trim().toLowerCase());
  return {
    colour: (h % COVER_COLOURS) + 1,
    shape: Math.floor(h / COVER_COLOURS) % COVER_SHAPES,
    x: 30 + (Math.floor(h / (COVER_COLOURS * COVER_SHAPES)) % 41),
  };
}
