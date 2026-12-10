/**
 * Load the `hints` text area: English now, Spanish only when the page is Spanish (its own lazy chunk).
 * pages/trip-edit/views/dayHints.ts imports it; the editor gets these texts when a day has hints to show.
 */
import { locale } from '../locale';
import { registerCatalog } from '../registry';
import { en } from '../catalog/en/hints';

registerCatalog('en', en);
if (locale() === 'es') registerCatalog('es', (await import('../catalog/es/hints')).es);
