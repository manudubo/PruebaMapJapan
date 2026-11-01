/**
 * Load the `mapText` text area (not named `map`: that would give its chunk the name of the lazy map chunk, which tests/e2e/map-chunk-failure.spec.ts blocks): English now, Spanish only when the page is Spanish (its own lazy chunk).
 * A page imports this for the areas it shows; `tests/i18n-areas.test.ts` fails when one is missing.
 */
import { locale } from '../locale';
import { registerCatalog } from '../registry';
import { en } from '../catalog/en/mapText';

registerCatalog('en', en);
if (locale() === 'es') registerCatalog('es', (await import('../catalog/es/mapText')).es);
