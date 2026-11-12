/**
 * Starts fetching the map code (Leaflet + the map module + leaflet.css) as soon as the city page's HTML is parsed.
 *
 * It is its own tiny entry script, listed before src/main.ts: main.ts needs the whole shared chunk (navigation, i18n,
 * search) before it can run, and only then asked for the map, so the map arrived at the end of a chain of four
 * requests and the first tile was the last thing on the page (LCP). Here the request leaves with the HTML, in
 * parallel with that chunk; main.ts's own `import('@/modules/map')` then resolves to the module already in flight.
 *
 * Nothing runs from this import: the map is only initialised by main.ts (after the legend is drawn). A failure is
 * left for main.ts, whose loadMapWithRetry shows the retry panel; swallowing it here avoids a second report.
 */
const host = document.getElementById('map');
const city = host?.dataset['city'];
if (city && city !== 'overview') {
  void import('@/modules/map').catch(() => undefined);
}
