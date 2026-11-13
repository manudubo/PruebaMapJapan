/**
 * Numbered markers (map, legend, editor rows) keep the Apple system palette as day colours, so the
 * number on top needs a matching foreground: a day colour is stored as a plain hex (itinerary data and
 * `color_hex` in the API), and white text on yellow or green is 1.5-2.2:1.
 *
 * `markerPaint` maps a palette hex to its `--jp-marker-N` / `--jp-marker-N-fg` token pair (core.css, the single
 * place the fills and their foregrounds are defined; frontend/tests/ui-marker-contrast.test.ts guards it).
 * Any other hex (a custom colour picked in the editor) keeps its own fill and gets ink or white, whichever
 * reads better on it.
 */

export interface MarkerPaint { bg: string; fg: string }

/** Palette order = `--jp-marker-1..8`. Lower-case hex as stored in the data. */
export const MARKER_PALETTE = [
  '#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#5ac8fa', '#007aff', '#af52de', '#ff2d55',
] as const;

const INK = '#1d1d1f';
/** Relative luminance above which ink beats white: (L + .05)^2 = 1.05 * (L_ink + .05). */
const INK_ABOVE = 0.206;

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const lin = (shift: number): number => {
    const c = ((n >> shift) & 255) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(16) + 0.7152 * lin(8) + 0.0722 * lin(0);
}

export function markerPaint(hex: string | undefined | null): MarkerPaint {
  const value = (hex ?? '').trim().toLowerCase();
  const i = (MARKER_PALETTE as readonly string[]).indexOf(value);
  if (i >= 0) {
    const name = `--jp-marker-${i + 1}`;
    return { bg: `var(${name})`, fg: `var(${name}-fg)` };
  }
  const known = /^#[0-9a-f]{6}$/.test(value);
  return { bg: hex || INK, fg: known && luminance(value) < INK_ABOVE ? '#ffffff' : INK };
}

/** Fill and number colour of a marker-like element (CSSOM assignment: an invalid value is dropped). */
export function paintMarker(el: HTMLElement, hex: string | undefined | null): void {
  const { bg, fg } = markerPaint(hex);
  el.style.setProperty('background', bg);
  el.style.setProperty('color', fg);
}
