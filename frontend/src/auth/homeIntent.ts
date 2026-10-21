/**
 * The deliberate-landing marker.
 *
 * Rule for index.html while signed in (docs/design/SESSION-MANAGEMENT.md section 4):
 *   - the bare site URL or a bare index.html goes to the dashboard (owner decision: someone who
 *     opens the site and has a session wants their trips);
 *   - index.html?home is the landing, always. Every in-app Home action (navbar brand, "Back to
 *     home", the empty dashboard's demo link) uses HOME_HREF.
 *
 * Query marker for "I deliberately want the landing page". The landing page sends signed-in
 * visitors to the dashboard, which made every in-app Home link bounce straight back; links
 * inside the app carry this marker so the landing skips that redirect. It is not part of any
 * Keycloak redirect URI (those stay plain index.html), so a session found by a prompt=none round
 * trip returns WITHOUT it and the return-to restore puts it back: read it when the answer
 * arrives (isHomeIntent() at that moment), never once at page load.
 */
export const HOME_PARAM = 'home';

/** Relative link to the landing page that stays there for signed-in users. */
export const HOME_HREF = `index.html?${HOME_PARAM}`;

/** True when the current URL asks to stay on the landing page. */
export function isHomeIntent(search: string = window.location.search): boolean {
  return new URLSearchParams(search).has(HOME_PARAM);
}
