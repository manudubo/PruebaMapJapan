/**
 * Where the person's AI provider key lives: one module variable, in this tab's memory.
 *
 * Never in localStorage, sessionStorage, a cookie, the URL, IndexedDB or the service-worker cache, and
 * never sent to our server (docs/design/AI-ITINERARY-BYOK.md, section 5). It is dropped when the page
 * is hidden or closed (`pagehide`, which also fires on reload and navigation), when the person signs
 * out (auth/keycloak.ts logout calls clearAiKey), and whenever the dialog asks. A reload therefore
 * costs one paste; a password manager can fill the field.
 *
 * Leaf module (no imports) so keycloak.ts can call it without pulling the AI code into every page.
 */

let key = '';

export function setAiKey(value: string): void {
  key = value.trim();
}

export function getAiKey(): string {
  return key;
}

export function hasAiKey(): boolean {
  return key !== '';
}

export function clearAiKey(): void {
  key = '';
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', clearAiKey);
}
