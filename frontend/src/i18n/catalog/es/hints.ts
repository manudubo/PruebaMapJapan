import type { CatalogOf } from '../types';
import type { en } from '../en/hints';

/** Spanish (voseo), area `hints`. Typed against the English area: a missing key is a compile error. */
export const es: CatalogOf<typeof en> = {
  'hints.region': 'Pistas para este día',
  'hints.count': { one: '{n} pista', other: '{n} pistas' },
  'hints.stops': 'Este día tiene {n} lugares, más de los {max} que suelen entrar.',
  'hints.stopsWhy': 'Por qué: con más de {max} lugares queda poco tiempo en cada uno. Podrías pasar algunos a otro día. Es solo una pista.',
  'hints.hours': 'Este día parece de unas {hours} horas, más de {max}.',
  'hints.hoursWhy': 'Por qué: se cuenta una hora por lugar más el viaje estimado entre lugares, o el tramo entre los horarios que pusiste. Es una estimación.',
  'hints.transfer': 'Unos {min} min entre {from} y {to}.',
  'hints.transferWhy': 'Por qué: {km} en línea recta son unos {min} min en transporte público, más de {limit} min. Es una estimación, no horarios en vivo. Si es una excursión, ignorá esto.',
  'hints.dismiss': 'Descartar',
  'hints.dismissLabel': 'Descartar la pista: {hint}',
  'hints.dismissed': 'Pista descartada.',
  'hints.sort': 'Ordenar por cercanía',
  'hints.sortWhy': 'Propone un orden que va siempre al lugar más cercano. Los lugares con horario o sin ubicación se quedan donde están. Lo ves antes y podés deshacerlo.',
  'hints.previewTitle': 'Orden propuesto',
  'hints.before': 'Ahora',
  'hints.after': 'Propuesto',
  'hints.stays': 'se queda acá',
  'hints.saving': 'Unos {before} ahora, {after} después: {saved} menos (líneas rectas entre lugares).',
  'hints.apply': 'Aplicar este orden',
  'hints.applied': 'Ordenaste {n} lugares por cercanía. Podés deshacerlo.',
  'hints.previewOpen': 'Se muestra el orden propuesto. Aplicalo o cancelá.',
  'hints.why.near': 'Cerca de {place}, a unos {distance}',
  'hints.why.room': { one: 'Entra en un hueco libre: este día tiene solo {n} lugar', other: 'Entra en un hueco libre: este día tiene solo {n} lugares' },
  'hints.why.city': 'Alrededor del centro de la ciudad, a {distance}',
  'hints.why.cityOnly': 'Un lugar conocido de {city}',
};
