/**
 * Load the `reorder` text area: English now, Spanish only when the page is Spanish (its own lazy chunk).
 * pages/trip-edit/views/reorderMode.ts imports it; the editor gets these texts when someone turns the mode on.
 */
import { locale } from '../locale';
import { registerCatalog } from '../registry';
import { en } from '../catalog/en/reorder';

registerCatalog('en', en);
if (locale() === 'es') registerCatalog('es', (await import('../catalog/es/reorder')).es);
