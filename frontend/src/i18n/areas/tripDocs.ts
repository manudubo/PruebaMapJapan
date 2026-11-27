/**
 * Load the `tripDocs` text area: English now, Spanish only when the page is Spanish (its own lazy chunk).
 * modules/tripDocs/ imports it; a page gets these texts by importing one of those modules.
 */
import { locale } from '../locale';
import { registerCatalog } from '../registry';
import { en } from '../catalog/en/tripDocs';

registerCatalog('en', en);
if (locale() === 'es') registerCatalog('es', (await import('../catalog/es/tripDocs')).es);
