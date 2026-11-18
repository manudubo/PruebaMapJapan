/**
 * A signals-style reactive core, about 1 KB: `signal` (a value that knows who read it), `effect` (code that
 * re-runs when a signal it read changes), `computed` (a derived signal) and `batch` (many writes, one run).
 * No dependency: the editor's store owns one signal per row, so typing in one place wakes that row and nothing
 * else (WP-08, docs/design/mobile-ux-v2/WP-08-editor-performance.md).
 *
 * Effects run synchronously after a write (or at the end of the outermost `batch`), in the order they were
 * first subscribed; an effect that writes a signal it reads is not re-entered.
 */

interface Effect {
  run: () => void;
  deps: Set<Set<Effect>>;
  live: boolean;
}

export interface Signal<T> {
  value: T;
  /** Read without subscribing the running effect. */
  peek(): T;
}

let current: Effect | null = null;
let depth = 0;
const queue = new Set<Effect>();

function flush(): void {
  if (depth > 0) return;
  for (const e of queue) {
    queue.delete(e);
    if (e.live) e.run();
  }
}

export function signal<T>(initial: T): Signal<T> {
  let v = initial;
  const subs = new Set<Effect>();
  return {
    get value(): T {
      if (current) { subs.add(current); current.deps.add(subs); }
      return v;
    },
    set value(next: T) {
      if (Object.is(next, v)) return;
      v = next;
      for (const e of subs) if (e !== current) queue.add(e);
      flush();
    },
    peek: () => v,
  };
}

/** Run `fn` now and again whenever a signal it read changes. Returns the function that stops it. */
export function effect(fn: () => void): () => void {
  const e: Effect = {
    deps: new Set(),
    live: true,
    run() {
      for (const d of e.deps) d.delete(e);
      e.deps.clear();
      const prev = current;
      current = e;
      try { fn(); } finally { current = prev; }
    },
  };
  e.run();
  return () => {
    e.live = false;
    for (const d of e.deps) d.delete(e);
    e.deps.clear();
  };
}

/** A signal whose value is `fn()`, kept up to date while anything reads it through an effect. */
export function computed<T>(fn: () => T): Signal<T> {
  const out = signal<T>(undefined as T);
  effect(() => { out.value = fn(); });
  return out;
}

/** Apply several writes, then run each affected effect once. */
export function batch(fn: () => void): void {
  depth += 1;
  try { fn(); } finally {
    depth -= 1;
    flush();
  }
}
