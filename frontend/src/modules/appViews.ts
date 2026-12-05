/**
 * The view that owns the document right now (the trip page, the editor), so the in-document handoff can tear it down
 * without importing it: importing a page module runs its init (docs/design/FEWER-DOCUMENTS-SESSION-CHECKS.md).
 * Holds no state of the page itself, only the way to stop it.
 */
export interface AppView {
  readonly name: 'dashboard' | 'trip' | 'editor';
  /**
   * Stop everything the view started on the document (listeners, timers, maps, subscriptions, answers still in flight)
   * and leave its DOM for the caller to remove. Idempotent. The caller decides BEFORE whether leaving is allowed.
   */
  teardown(): void;
  /**
   * Optional: called BEFORE teardown when the document is about to be handed to another view. Sends what is waiting and
   * answers whether leaving loses nothing; false means "use the normal navigation", where the browser asks as it always did.
   */
  settle?(): Promise<boolean>;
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

// ---------------------------------------------------------------------------
// Entry deferral: a page module starts itself when it is imported. The handoff imports the editor BEFORE it tears the
// trip page down (so a failed download leaves the trip page untouched), and starts it afterwards by hand.
// ---------------------------------------------------------------------------
let entryDeferred = false;

/** Called by the router right before it imports a page module: that module must not start itself. */
export function deferEntryStart(): void {
  entryDeferred = true;
}

/** True once the router asked for it; page modules check this where they would self-start. */
export function isEntryStartDeferred(): boolean {
  return entryDeferred;
}
