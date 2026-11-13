/**
 * Load the `sheet` text area: English now, Spanish only when the page is Spanish (its own lazy chunk).
 * modules/sheet.ts imports it, so any page that opens a sheet carries it.
 */
import { locale } from '../locale';
import { registerCatalog } from '../registry';
import { en } from '../catalog/en/sheet';

registerCatalog('en', en);
if (locale() === 'es') registerCatalog('es', (await import('../catalog/es/sheet')).es);
