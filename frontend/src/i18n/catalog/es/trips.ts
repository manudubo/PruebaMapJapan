import type { CatalogOf } from '../types';
import type { en } from '../en/trips';

/** Spanish (voseo), area `trips`. Typed against the English area: a missing key is a compile error. */
export const es: CatalogOf<typeof en> = {
  // Trip form validation
  'validation.nameRequired': 'Ponele un nombre a tu viaje.',
  'validation.nameNul': 'El nombre tiene un carácter que no se puede guardar.',
  'validation.nameTooLong': 'Mantené el nombre por debajo de {max} caracteres.',
  'validation.nameCheck': 'Revisá el nombre del viaje.',
  'validation.startInvalid': 'Escribí una fecha de inicio válida.',
  'validation.endInvalid': 'Escribí una fecha de fin válida.',
  'validation.year': 'El año debe tener cuatro dígitos, de 0001 a 9999.',
  'validation.endBeforeStart': 'El viaje no puede terminar antes de empezar.',
  'validation.coverScheme': 'El enlace debe empezar con http:// o https://',
  'validation.descriptionNul': 'La descripción tiene un carácter que no se puede guardar.',
  'cards.noDates': 'Fechas sin definir',
  'cards.glance': 'Resumen del viaje',

  // Trip summaries
  'trip.phase.undated': 'Aún sin fechas',
  'trip.phase.tomorrow': 'Mañana',
  'trip.phase.inDays': { one: 'En {n} día', other: 'En {n} días' },
  'trip.phase.completed': 'Finalizado',
  'trip.phase.dayOf': 'Día {n} de {total}',
  'trip.count.days': { one: '{n} día', other: '{n} días' },
  'trip.count.places': { one: '{n} lugar', other: '{n} lugares' },
  'trip.group.active': 'En curso',
  'trip.group.upcoming': 'Próximos',
  'trip.group.undated': 'Sin fechas',
  'trip.group.past': 'Viajes pasados',
  'trip.range.from': 'Desde {date}',
  'trip.range.until': 'Hasta {date}',
  'trip.stop.fallback': 'Parada {n}',
  'trip.stop.return': '{name} (regreso)',
  'trip.stop.visit': '{name} (visita {n})',

  // Deleted-trip notice
  'tripDeleted.named': 'Se eliminó el viaje “{name}”',
  'tripDeleted.plain': 'Viaje eliminado',
  'tripPage.noAccess': 'No tenés acceso a este viaje. Pedile al dueño el enlace público.',

  // Why a trip could not be loaded
  'tripError.session.title': 'Sesión vencida',
  'tripError.session.message': 'Tu sesión terminó. Iniciá sesión para continuar.',
  'tripError.shared.title': 'El viaje compartido no está disponible',
  'tripError.shared.message': 'Este enlace no es válido, o el dueño dejó de compartir el viaje.',
  'tripError.notFound.title': 'No se encontró el viaje',
  'tripError.notFound.message': 'Este viaje no existe, o no tenés acceso a él. Pedile al dueño el enlace público.',
  'tripError.forbidden.title': 'Sin acceso a este viaje',
  'tripError.unavailable.title': 'No pudimos cargar el viaje',
  'tripError.unavailable.message': 'El servidor no respondió como se esperaba. Revisá tu conexión e intentá de nuevo.',

  // Legs between stops
  'transit.mode.flight': 'Vuelo',
  'transit.mode.train': 'Tren',
  'transit.mode.bus': 'Ómnibus',
  'transit.mode.car': 'Auto',
  'transit.mode.ferry': 'Ferry',
  'transit.mode.other': 'Otro',
  'transit.mode.unknown': 'Transporte',
  'transit.arrives': 'Llega {when}',
  'transit.arrivesAt': '{day}, llega {time}',
  'transit.range': '{from} a {to}',
};
