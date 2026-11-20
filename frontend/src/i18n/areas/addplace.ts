/**
 * Load the `addplace` text area: English now, Spanish only when the page is Spanish (its own lazy chunk).
 * pages/trip-edit/addPlace.ts imports it; the editor gets these texts by loading that module (a lazy chunk).
 */
import { locale } from '../locale';
import { registerCatalog } from '../registry';
import { en } from '../catalog/en/addplace';

registerCatalog('en', en);
if (locale() === 'es') registerCatalog('es', (await import('../catalog/es/addplace')).es);
