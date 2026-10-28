import type { CatalogOf } from './types';
import type { en } from './en';

/**
 * Spanish. Register: informal singular second person ("tu", "revisa", "inicia"), as in
 * `auth/authMessages.ts`. The owner reviews every string (docs/design/I18N-APP.md, section 6).
 */
export const es: CatalogOf<typeof en> = {
  // Shared
  'common.notifications': 'Notificaciones',
  'common.dismiss': 'Cerrar',
  'common.unexpectedError': 'Ocurrió un error inesperado',
};
