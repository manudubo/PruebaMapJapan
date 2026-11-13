import type { CatalogOf } from '../types';
import type { en } from '../en/inapp';

/** Spanish (voseo), area `inapp`. Typed against the English area: a missing key is a compile error. */
export const es: CatalogOf<typeof en> = {
  'inapp.title': 'Abrí este enlace en tu navegador.',
  'inapp.detail': 'Dentro de otra app algunas funciones, como iniciar sesión con una passkey, pueden no andar. Copiá el enlace y abrilo en Safari o Chrome.',
  'inapp.copy': 'Copiar enlace',
  'inapp.copied': 'Enlace copiado',
  'inapp.copyFailed': 'No se pudo copiar el enlace',
  'inapp.share': 'Compartir enlace',
  'inapp.dismiss': 'Descartar',
};
