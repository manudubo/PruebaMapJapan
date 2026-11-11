/**
 * Publishes the on-screen keyboard height as `--jp-kb` (px) on <html>, so bottom-anchored UI (sheets, sticky footers)
 * can lift above it: `padding-bottom: var(--jp-kb, 0px)`.
 *
 * iOS Safari and Android Chrome (default "resizes-visual") keep the layout viewport still and shrink only the visual
 * viewport, so `innerHeight - visualViewport.height - offsetTop` is the covered strip. Without `window.visualViewport`
 * (or on desktop, where the two heights match) the value stays 0 and nothing else happens.
 *
 * Idempotent: a second init returns the same disposer. Updates are coalesced to one per animation frame.
 */

export const KEYBOARD_VAR = '--jp-kb';

/** Below this the difference is browser chrome (collapsing URL bar), not a keyboard. */
const MIN_KEYBOARD_PX = 80;

/** Covered strip at the bottom of the layout viewport, 0 when it is not a keyboard (or the page is pinch-zoomed). */
export function keyboardInset(innerHeight: number, vv: Pick<VisualViewport, 'height' | 'offsetTop' | 'scale'>): number {
  if (vv.scale > 1.01) return 0;
  const covered = Math.round(innerHeight - vv.height - vv.offsetTop);
  return covered >= MIN_KEYBOARD_PX ? covered : 0;
}

let dispose: (() => void) | null = null;

export function initViewportKeyboard(): () => void {
  if (dispose) return dispose;
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  if (!vv) return () => {};

  const root = document.documentElement;
  let frame = 0;
  let last = -1;

  const apply = (): void => {
    frame = 0;
    const px = keyboardInset(window.innerHeight, vv);
    if (px === last) return;
    last = px;
    root.style.setProperty('--jp-kb', `${px}px`);
  };
  const schedule = (): void => {
    if (frame === 0) frame = requestAnimationFrame(apply);
  };

  vv.addEventListener('resize', schedule);
  vv.addEventListener('scroll', schedule);
  window.addEventListener('orientationchange', schedule);
  apply();

  dispose = () => {
    vv.removeEventListener('resize', schedule);
    vv.removeEventListener('scroll', schedule);
    window.removeEventListener('orientationchange', schedule);
    if (frame !== 0) cancelAnimationFrame(frame);
    root.style.removeProperty(KEYBOARD_VAR);
    dispose = null;
  };
  return dispose;
}
