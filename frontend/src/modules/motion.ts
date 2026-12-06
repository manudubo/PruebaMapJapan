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

/**
 * Give a freshly inserted element the class `is-entering` (a short fade, see trip-edit.css) and drop it when
 * that animation ends, so moving the node later does not replay it. No-op with reduced motion.
 */
export function markEntering(el: HTMLElement): void {
  if (prefersReducedMotion()) return;
  el.classList.add('is-entering');
  el.addEventListener('animationend', (e) => { if (e.target === el) el.classList.remove('is-entering'); });
}

interface ViewTransitionLike {
  finished: Promise<void>;
  ready: Promise<void>;
  updateCallbackDone: Promise<void>;
}
interface ViewTransitionDocument {
  startViewTransition?: (update: () => void) => ViewTransitionLike;
}

/** Transitions in flight: the class stays on <html> until the last one ends. */
let active = 0;

/**
 * Run `update` inside a View Transition when the browser has them; otherwise (or with reduced motion)
 * run it at once. `update` may therefore run on the next frame: do not read its result on the next line.
 * While a transition lasts <html> carries the class `ai-vt`, which scopes the CSS to this dialog.
 * A transition skipped because a newer one started rejects its promises: they are all handled here, so
 * nothing reaches the page as an unhandled rejection.
 */
export function withStageTransition(update: () => void): void {
  const doc = document as unknown as ViewTransitionDocument;
  if (typeof doc.startViewTransition !== 'function' || prefersReducedMotion() || document.visibilityState === 'hidden') {
    update();
    return;
  }
  const root = document.documentElement;
  let ran = false;
  const once = (): void => {
    if (ran) return;
    ran = true;
    update();
  };
  try {
    const t = doc.startViewTransition(once);
    active += 1;
    root.classList.add('ai-vt');
    const done = (): void => {
      active = Math.max(0, active - 1);
      if (active === 0) root.classList.remove('ai-vt');
    };
    t.finished.then(done, done);
    t.ready.catch(() => undefined);
    t.updateCallbackDone.catch(() => undefined);
  } catch {
    // startViewTransition threw: the callback may or may not have run, never run it twice.
    once();
  }
}

/**
 * Plain in-page View Transition for callers that need no scoping class (tripDetail's stop switch). Same
 * contract as `withStageTransition`: `update` runs exactly once, now or on the next frame, and every promise
 * the browser hands back is handled. A transition that is skipped or aborted (a newer one started, the tab went
 * hidden, the document was replaced) rejects `ready`, `finished` and `updateCallbackDone` with an
 * AbortError/InvalidStateError; left unhandled they surface in the console as "Uncaught (in promise)".
 */
export function runViewTransition(update: () => void): void {
  const doc = document as unknown as ViewTransitionDocument;
  if (typeof doc.startViewTransition !== 'function' || prefersReducedMotion() || document.visibilityState === 'hidden') {
    update();
    return;
  }
  let ran = false;
  const once = (): void => {
    if (ran) return;
    ran = true;
    update();
  };
  try {
    const t = doc.startViewTransition(once);
    const swallow = (): void => undefined;
    t.ready.catch(swallow);
    t.finished.catch(swallow);
    t.updateCallbackDone.catch(swallow);
  } catch {
    once();
  }
}
