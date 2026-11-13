/**
 * Load the `inapp` text area: English now, Spanish only when the page is Spanish (its own lazy chunk).
 * modules/inAppBanner.ts imports it, and offlineBanner.ts (every page) loads that module only inside an in-app browser.
 */
import { locale } from '../locale';
import { registerCatalog } from '../registry';
import { en } from '../catalog/en/inapp';

registerCatalog('en', en);
if (locale() === 'es') registerCatalog('es', (await import('../catalog/es/inapp')).es);
