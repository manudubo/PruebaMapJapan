/**
 * The stylesheets the demo city pages and the saved-trip city view share. Imported from both pages' code so the bundler
 * emits them once, in the chunk both use, instead of inlining a copy into city.css and another into trip-city.css (the
 * shared CSS budget counts every byte).
 *
 * The rows and the frame are needed at the first paint. The weather, news and events cards are at the bottom and are
 * built after the page is up, so their sheet is fetched lazily (once, whichever page asks first).
 */
import '@/styles/itinerary-rows.css';

export function loadWidgetStyles(): void {
  void import('@/styles/city-widgets.css');
}
