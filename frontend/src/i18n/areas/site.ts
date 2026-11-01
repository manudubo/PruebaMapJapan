/**
 * Load the `site` text area (the landing page, the demo city pages with their map, widgets and search entries):
 * English now, Spanish only when the page is Spanish (its own lazy chunk). A page imports this for the areas it
 * shows; `tests/i18n-areas.test.ts` fails when one is missing.
 */
import { locale } from '../locale';
import { registerCatalog } from '../registry';
import { en } from '../catalog/en/site';

registerCatalog('en', en);
if (locale() === 'es') registerCatalog('es', (await import('../catalog/es/site')).es);
