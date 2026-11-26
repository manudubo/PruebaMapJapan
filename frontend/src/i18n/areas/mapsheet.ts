/**
 * Load the `mapsheet` text area: English now, Spanish only when the page is Spanish (its own lazy chunk).
 * pages/trip-edit/ui/mapSheet.ts imports it; the editor gets these texts only when the sheet layout is on.
 */
import { locale } from '../locale';
import { registerCatalog } from '../registry';
import { en } from '../catalog/en/mapsheet';

registerCatalog('en', en);
if (locale() === 'es') registerCatalog('es', (await import('../catalog/es/mapsheet')).es);
