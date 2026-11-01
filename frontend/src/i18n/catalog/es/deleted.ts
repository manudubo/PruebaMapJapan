import type { CatalogOf } from '../types';
import type { en } from '../en/deleted';

/** Spanish (voseo), area `deleted`. Typed against the English area: a missing key is a compile error. */
export const es: CatalogOf<typeof en> = {
  // Account deleted page
  'deleted.title': 'Cuenta eliminada',
  'deleted.metaDescription': 'Tu cuenta fue eliminada.',
  'deleted.heading': 'Tu cuenta fue eliminada',
  'deleted.done':
    'Tus viajes, lugares, enlaces compartidos y tu acceso se borraron del servidor y del servicio de inicio de sesión. Cerramos tu sesión en todos lados.',
  'deleted.pending':
    'Tu cuenta se cerró y ya no se puede usar. La última parte del borrado está esperando al servicio de inicio de sesión y se termina sola. Si en un día no terminó, consultá a quien administra este sitio.',
  'deleted.stays': 'Lo que queda por un tiempo',
  'deleted.backups.label': 'Copias de seguridad:',
  'deleted.backups.text':
    'las copias hechas antes de hoy conservan una copia hasta 14 días. No se leen con ningún fin, y si se restaura una, tu eliminación se vuelve a aplicar antes de que arranque el servicio.',
  'deleted.logs.label': 'Registros del servidor:',
  'deleted.logs.text': 'no guardan ninguna dirección de correo, contraseña, código ni token, y las líneas viejas se descartan solas.',
  'deleted.emails.label': 'Correos ya enviados:',
  'deleted.emails.text': 'el proveedor de correo puede conservar una copia de los códigos y avisos enviados a tu dirección.',
  'deleted.details': 'Más detalles:',
  'deleted.newAccount': 'Podés crear una cuenta nueva con la misma dirección cuando quieras; empieza vacía.',
  'deleted.home': 'Ir a la página de inicio',
};
