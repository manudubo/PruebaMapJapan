import type { CatalogOf } from '../types';
import type { en } from '../en/quick';

/** Spanish (voseo), area `quick`. Typed against the English area: a missing key is a compile error. */
export const es: CatalogOf<typeof en> = {
  'quick.start.group': 'Atajos para la fecha de inicio',
  'quick.start.today': 'Hoy',
  'quick.start.nextMonday': 'Próximo lunes',
  'quick.start.nextMonth': 'Mes que viene',
  'quick.length.group': 'Atajos de duración',
  'quick.length.week': { one: '{n} semana', other: '{n} semanas' },
  'quick.length.custom': 'Días',
  'quick.length.invalid': 'Escribí una cantidad de días del 1 al 366.',
  'quick.pick': 'Elegir fechas',
  'quick.applied': 'Fechas puestas: del {start} al {end}.',
  'quick.time.type': 'Escribir horas',
  'quick.time.picker': 'Usar el selector de hora',
  'quick.time.hint': 'Escribí una hora como 0930, o 9:30 pm.',
  'quick.time.placeholder': 'HH:MM',
  'quick.time.errFormat': 'Usá una hora como 09:30 o 9:30 pm.',
  'quick.time.errHour': 'Las horas van de 00 a 23, o de 1 a 12 con am o pm.',
  'quick.time.errMinute': 'Los minutos van de 00 a 59.',
};
