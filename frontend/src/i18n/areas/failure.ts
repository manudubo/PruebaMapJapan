/**
 * Load the `failure` text area: English now, Spanish only when the page is Spanish (its own lazy chunk).
 * modules/failure.ts imports it; a page gets these texts by importing that module.
 */
import { locale } from '../locale';
import { registerCatalog } from '../registry';
import { en } from '../catalog/en/failure';

registerCatalog('en', en);
if (locale() === 'es') registerCatalog('es', (await import('../catalog/es/failure')).es);
