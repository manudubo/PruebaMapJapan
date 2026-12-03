/**
 * Records every listener added to the page-level targets (window, document, each MediaQueryList) so a test can prove a
 * view left none behind after it was torn down inside a living document
 * (docs/design/FEWER-DOCUMENTS-SESSION-CHECKS.md). A listener counts as gone when it was removed with removeEventListener
 * or its AbortSignal was aborted.
 */
export interface PageListener { target: EventTarget; type: string; fn: unknown; capture: boolean; signal?: AbortSignal; removed: boolean; where: string }

export interface PageListenerTracker {
  /** Page-level listeners still registered. */
  live(): PageListener[];
  /** Every listener added since tracking started, gone or not. */
  all(): PageListener[];
  stop(): void;
}

/** window (jsdom hands out a different object for `this` than the `window` global), document, or a MediaQueryList. */
const isPageTarget = (t: EventTarget): boolean =>
  t === window || t === document || (t as { window?: unknown }).window === t || 'matches' in (t as object);

export function trackPageListeners(): PageListenerTracker {
  const regs: PageListener[] = [];
  const restore: Array<() => void> = [];

  const patch = (proto: EventTarget): void => {
    const add = proto.addEventListener;
    const rem = proto.removeEventListener;
    proto.addEventListener = function (this: EventTarget, type: string, fn: unknown, opt?: boolean | AddEventListenerOptions) {
      const o = typeof opt === 'object' ? opt : { capture: opt === true };
      regs.push({ target: this, type, fn, capture: !!o.capture, signal: o.signal, removed: false, where: new Error().stack ?? '' });
      return (add as (...a: unknown[]) => void).call(this, type, fn, opt);
    } as typeof proto.addEventListener;
    proto.removeEventListener = function (this: EventTarget, type: string, fn: unknown, opt?: boolean | EventListenerOptions) {
      const capture = typeof opt === 'object' ? !!opt.capture : opt === true;
      for (const r of regs) if (r.target === this && r.type === type && r.fn === fn && r.capture === capture) r.removed = true;
      return (rem as (...a: unknown[]) => void).call(this, type, fn, opt);
    } as typeof proto.removeEventListener;
    restore.push(() => { proto.addEventListener = add; proto.removeEventListener = rem; });
  };
  // vitest's jsdom environment gives `window` its own addEventListener (the prototype's is not the one called): patch the object.
  patch(window);
  patch(Document.prototype as unknown as EventTarget);

  // MediaQueryList objects are made one per matchMedia() call: track each instance as it is handed out.
  const original = window.matchMedia;
  window.matchMedia = ((q: string): MediaQueryList => {
    const base = original
      ? original.call(window, q)
      : ({ matches: false, media: q, onchange: null, addListener() {}, removeListener() {}, dispatchEvent: () => false, addEventListener() {}, removeEventListener() {} } as unknown as MediaQueryList);
    const add = base.addEventListener.bind(base);
    const rem = base.removeEventListener.bind(base);
    base.addEventListener = ((type: string, fn: unknown, opt?: boolean | AddEventListenerOptions) => {
      const o = typeof opt === 'object' ? opt : { capture: opt === true };
      regs.push({ target: base, type, fn, capture: !!o.capture, signal: o.signal, removed: false, where: new Error().stack ?? '' });
      (add as (...a: unknown[]) => void)(type, fn, opt);
    }) as typeof base.addEventListener;
    base.removeEventListener = ((type: string, fn: unknown, opt?: boolean | EventListenerOptions) => {
      const capture = typeof opt === 'object' ? !!opt.capture : opt === true;
      for (const r of regs) if (r.target === base && r.type === type && r.fn === fn && r.capture === capture) r.removed = true;
      (rem as (...a: unknown[]) => void)(type, fn, opt);
    }) as typeof base.removeEventListener;
    return base;
  }) as typeof window.matchMedia;
  restore.push(() => { window.matchMedia = original; });

  return {
    // jsdom's own selector engine (nwsapi) puts two `document` listeners the first time anything calls querySelector: not the page's.
    live: () => regs.filter((r) => !r.where.includes('nwsapi') && isPageTarget(r.target) && !r.removed && !r.signal?.aborted),
    all: () => [...regs],
    stop: () => { restore.splice(0).reverse().forEach((f) => f()); },
  };
}
