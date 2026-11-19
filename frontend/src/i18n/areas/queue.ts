/**
 * Load the `queue` text area: English now, Spanish only when the page is Spanish (its own lazy chunk).
 * modules/changeQueue/ imports it; a page gets these texts by importing one of those modules.
 */
import { locale } from '../locale';
import { registerCatalog } from '../registry';
import { en } from '../catalog/en/queue';

registerCatalog('en', en);
if (locale() === 'es') registerCatalog('es', (await import('../catalog/es/queue')).es);
