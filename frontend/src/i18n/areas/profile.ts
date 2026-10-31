/**
 * Load the `profile` text area: English now, Spanish only when the page is Spanish (its own lazy chunk).
 * A page imports this for the areas it shows; `tests/i18n-areas.test.ts` fails when one is missing.
 */
import { locale } from '../locale';
import { registerCatalog } from '../registry';
import { en } from '../catalog/en/profile';

registerCatalog('en', en);
if (locale() === 'es') registerCatalog('es', (await import('../catalog/es/profile')).es);
