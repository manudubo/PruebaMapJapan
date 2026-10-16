/**
 * The map code (Leaflet + map module) is a lazy chunk. If that import fails (stale tab after a deploy
 * renamed the assets, flaky network, incomplete PWA cache) `#map` used to stay an empty box. This shows
 * a message with a retry instead. It is not the "tiles could not load" notice of baseMap.ts, which only
 * exists once the map is up.
 *
 * A browser may remember a rejected module URL, so a second failed retry offers a page reload (the
 * reliable recovery) rather than promising that importing again works.
 */

export const MAP_LOAD_ERROR_CLASS = 'map-load-error';

/**
 * Run `load` and hand the module to `ready`. On failure render the error panel in `host`;
 * Retry runs the same sequence again. Resolves when the first attempt settles.
 */
export async function loadMapWithRetry<T>(
  host: HTMLElement,
  load: () => Promise<T>,
  ready: (module: T) => void,
  reload: () => void = () => window.location.reload(),
): Promise<void> {
  let failures = 0;

  async function attempt(): Promise<void> {
    host.querySelector(`.${MAP_LOAD_ERROR_CLASS}`)?.remove();
    host.removeAttribute('aria-busy');
    let loaded: T;
    try {
      loaded = await load();
    } catch {
      failures += 1;
      renderPanel();
      return;
    }
    // Outside the try: an error while initialising a map that did load is a bug to surface, and a
    // retry would try to initialise Leaflet twice on the same container.
    ready(loaded);
  }

  function renderPanel(): void {
    const panel = document.createElement('div');
    panel.className = MAP_LOAD_ERROR_CLASS;
    panel.setAttribute('role', 'alert');

    const text = document.createElement('p');
    text.textContent =
      failures === 1
        ? 'The map could not be loaded. Check your connection and try again.'
        : 'The map still could not be loaded. Reload the page to fetch it again.';

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-secondary';
    button.textContent = failures === 1 ? 'Try again' : 'Reload page';
    button.addEventListener('click', () => {
      if (failures === 1) {
        button.disabled = true;
        button.textContent = 'Loading…';
        void attempt();
      } else {
        reload();
      }
    });

    panel.append(text, button);
    host.appendChild(panel);
    button.focus({ preventScroll: true });
  }

  await attempt();
}
