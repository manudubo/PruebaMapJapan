/**
 * The view that owns the document right now (the trip page, the editor), so the in-document handoff can tear it down
 * without importing it: importing a page module runs its init (docs/design/FEWER-DOCUMENTS-SESSION-CHECKS.md).
 * Holds no state of the page itself, only the way to stop it.
 */
export interface AppView {
  readonly name: 'trip' | 'editor';
  /**
   * Stop everything the view started on the document (listeners, timers, maps, subscriptions, answers still in flight)
   * and leave its DOM for the caller to remove. Idempotent. The caller decides BEFORE whether leaving is allowed.
   */
  teardown(): void;
}

let current: AppView | null = null;

export function registerView(view: AppView): void {
  current = view;
}

export function currentView(): AppView | null {
  return current;
}

export function clearView(view: AppView): void {
  if (current === view) current = null;
}
