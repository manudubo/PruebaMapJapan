/**
 * Load the `ai` text area (the "Plan with AI" dialog, loaded with its lazy chunk):
 * English now, Spanish only when the page is Spanish (its own lazy chunk). The planner imports this; `tests/i18n-areas.test.ts` fails when one is missing.
 */
import { locale } from '../locale';
import { registerCatalog } from '../registry';
import { en } from '../catalog/en/ai';

registerCatalog('en', en);
if (locale() === 'es') registerCatalog('es', (await import('../catalog/es/ai')).es);
