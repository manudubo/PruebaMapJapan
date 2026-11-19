/**
 * Load the `quick` text area: English now, Spanish only when the page is Spanish (its own lazy chunk).
 * modules/dateShortcuts.ts and modules/typedTime.ts import it; a page gets these texts by importing one of them.
 */
import { locale } from '../locale';
import { registerCatalog } from '../registry';
import { en } from '../catalog/en/quick';

registerCatalog('en', en);
if (locale() === 'es') registerCatalog('es', (await import('../catalog/es/quick')).es);
