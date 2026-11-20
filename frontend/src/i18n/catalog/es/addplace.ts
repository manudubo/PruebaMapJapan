import type { CatalogOf } from '../types';
import type { en } from '../en/addplace';

/** Spanish (voseo), area `addplace`. Typed against the English area: a missing key is a compile error. */
export const es: CatalogOf<typeof en> = {
  'addplace.added': 'Se agregó {name} a {day}.',
  'addplace.addedNear': 'Se agregó un pin con tu ubicación a {day}. Ponele un nombre.',
  'addplace.moved': 'Se movió {name} a {day}.',
  'addplace.removed': 'Se quitó {name}.',
  'addplace.changeDay': 'Cambiar día',
  'addplace.undo': 'Deshacer',
  'addplace.pickDay': '¿A qué día lo movés?',
  'addplace.dayOption': 'Mover {name} a {day}',
  'addplace.nearMe': 'Cerca de mí',
  'addplace.pasteLink': 'Pegar un enlace de Google Maps',
  'addplace.linkEmpty': 'El portapapeles no tiene un enlace de Google Maps. Copiá uno en Google Maps o pegalo en el buscador de arriba.',
  'addplace.linkBlocked': 'Este navegador no dejó que la app lea el portapapeles. Pegá el enlace en el buscador de arriba.',
  'addplace.linkShort': 'Es un enlace corto y solo Google puede abrirlo. Abrilo en Google Maps y copiá el enlace largo de la barra de direcciones, o buscá por nombre.',
};
