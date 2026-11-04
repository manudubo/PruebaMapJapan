/**
 * Motion helpers for the "Plan with AI" dialog. Progressive enhancement: everything here is a no-op when
 * the browser lacks the feature or the person asked for reduced motion (prefers-reduced-motion), and the
 * page works exactly the same without it. Only transform and opacity are ever animated (see dashboard.css).
 */

export function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

interface ViewTransitionDocument {
  startViewTransition?: (update: () => void) => { finished: Promise<void> };
}

/**
 * Run `update` inside a View Transition when the browser has them; otherwise (or with reduced motion)
 * run it at once. `update` may therefore run on the next frame: do not read its result on the next line.
 * While the transition lasts <html> carries the class `ai-vt`, which scopes the CSS to this dialog.
 */
export function withStageTransition(update: () => void): void {
  const doc = document as unknown as ViewTransitionDocument;
  if (typeof doc.startViewTransition !== 'function' || prefersReducedMotion() || document.visibilityState === 'hidden') {
    update();
    return;
  }
  const root = document.documentElement;
  root.classList.add('ai-vt');
  try {
    const t = doc.startViewTransition(update);
    const clear = (): void => root.classList.remove('ai-vt');
    t.finished.then(clear, clear);
  } catch {
    root.classList.remove('ai-vt');
    update();
  }
}
