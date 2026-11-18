import { markEntering } from '../../../modules/motion';

/** key -> node of the last `reconcile` of a container, so a lookup by key is one Map read, not a walk of the children. */
const indexes = new WeakMap<HTMLElement, Map<string, HTMLElement>>();

/**
 * Keyed list reconciliation: keep the DOM node of every row that still exists
 * (so focus, caret and open <details> survive an autosave or a reorder),
 * create nodes for new rows, drop the rest, and put the survivors in order
 * without touching nodes that are already in the right place.
 *
 * `onRemove` runs for every row that leaves the list (stop its effects, forget its signal). Returns the
 * key -> node index of the rows now in the list, so the caller updates each one without searching for it.
 */
export function reconcile<T>(
  container: HTMLElement,
  items: readonly T[],
  keyOf: (item: T) => string,
  create: (item: T) => HTMLElement,
  update?: (el: HTMLElement, item: T) => void,
  animate = false,
  onRemove?: (el: HTMLElement, key: string) => void,
): Map<string, HTMLElement> {
  const existing = new Map<string, HTMLElement>();
  for (const child of Array.from(container.children) as HTMLElement[]) {
    const key = child.dataset['key'];
    if (key !== undefined) existing.set(key, child);
  }
  const wanted = new Set(items.map(keyOf));
  for (const [key, el] of existing) {
    if (wanted.has(key)) continue;
    el.remove();
    existing.delete(key);
    onRemove?.(el, key);
  }

  let cursor: Element | null = container.firstElementChild;
  for (const item of items) {
    const key = keyOf(item);
    let el = existing.get(key);
    if (!el) {
      el = create(item);
      el.dataset['key'] = key;
      existing.set(key, el);
      // A row that appears in a list the person is looking at fades in (CSS .is-entering, trip-edit.css).
      // Rows built before the list is on screen (a step change) get no class.
      if (animate && container.isConnected) markEntering(el);
    } else {
      update?.(el, item);
    }
    if (el === cursor) {
      cursor = cursor.nextElementSibling;
    } else {
      container.insertBefore(el, cursor);
    }
  }
  // Anything that is not keyed (empty-state paragraphs...) after the rows is the caller's business.
  indexes.set(container, existing);
  return existing;
}

/** The keyed child of `container` with this key (no selector escaping needed). */
export function byKey(container: HTMLElement, key: string): HTMLElement | null {
  const hit = indexes.get(container)?.get(key);
  if (hit && hit.parentElement === container) return hit;
  for (const child of Array.from(container.children) as HTMLElement[]) {
    if (child.dataset['key'] === key) return child;
  }
  return null;
}
