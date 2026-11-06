/**
 * Load the `collab` text area (collaborators, invitations, ownership transfer): English now, Spanish only when the page is
 * Spanish (its own lazy chunk). The dashboard's Shared with me list and the editor's people panel import this, so the
 * pages themselves do not carry the text; `tests/i18n-areas.test.ts` fails when one is missing.
 */
import { locale } from '../locale';
import { registerCatalog } from '../registry';
import { en } from '../catalog/en/collab';

registerCatalog('en', en);
if (locale() === 'es') registerCatalog('es', (await import('../catalog/es/collab')).es);
