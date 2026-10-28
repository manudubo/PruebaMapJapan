import type { CatalogOf } from './types';
import type { en } from './en';

/**
 * Spanish. Register: informal singular second person ("tu", "revisa", "inicia"), as in
 * `auth/authMessages.ts`; neutral Latin American vocabulary ("clima", "correo"). The Keycloak theme and the
 * e-mails use the Argentine "vos" form ("iniciá", "podés"): the owner decides whether the app follows it.
 * The owner reviews every string (docs/design/I18N-APP.md, section 6).
 */
export const es: CatalogOf<typeof en> = {
  // Shared
  'common.skipToMain': 'Saltar al contenido principal',
  'common.privacy': 'Privacidad',
  'common.cancel': 'Cancelar',
  'common.tryAgain': 'Reintentar',
  'common.somethingWrong': 'Algo salió mal. Inténtalo de nuevo.',
  'common.notifications': 'Notificaciones',
  'common.dismiss': 'Cerrar',
  'common.unexpectedError': 'Ocurrió un error inesperado',
  'common.days': { one: '{n} día', other: '{n} días' },

  // Offline banner
  'offline.offline.title': 'Estás sin conexión',
  'offline.offline.detail':
    'Tu dispositivo no tiene conexión a internet. Las páginas que abriste antes siguen funcionando; el clima, las noticias y el guardado de cambios esperan a que vuelvas a estar en línea.',
  'offline.unreachable.title': 'No se puede conectar con el servidor',
  'offline.unreachable.detail':
    'Tu dispositivo está en línea, pero las últimas solicitudes a esta aplicación fallaron. Es posible que parte de la información esté desactualizada. Se actualizará sola cuando se recupere la conexión.',
  'offline.checkAgain': 'Comprobar de nuevo',

  // Dashboard page
  'dashboard.title': 'Mis viajes',
  'dashboard.metaDescription': 'Mis viajes – Itinerario de viaje interactivo',
  'dashboard.greeting': 'Hola, {name}',
  'dashboard.newTrip': 'Nuevo viaje',
  'dashboard.signedOut.prompt': 'Inicia sesión para ver y gestionar tus viajes, o crea una cuenta para empezar a planificar.',
  'dashboard.signedOut.signUp': 'Crear cuenta',
  'dashboard.signedOut.signIn': 'Iniciar sesión',
  'dashboard.signedOut.recover': '¿No puedes usar tu passkey? Recupera tu cuenta',

  // "Happening now" / "Next trip" card
  'today.inProgress': 'En curso',
  'today.activeTitle': '{name} está en marcha',
  'today.currentlyIn': 'Ahora mismo estás en {city}',
  'today.tripInProgress': 'Viaje en curso',
  'today.open': 'Abrir itinerario',
  'today.upcoming': 'Próximo',
  'today.nextTrip': 'Próximo viaje: {name}',
  'today.departing': 'Sales en {countdown}, el {date}',
  'today.view': 'Ver itinerario',

  // Create-trip dialog
  'create.title': 'Crear un viaje nuevo',
  'create.name': 'Nombre del viaje *',
  'create.namePlaceholder': 'p. ej., Japón 2027',
  'create.description': 'Descripción',
  'create.descriptionPlaceholder': 'Descripción opcional',
  'create.start': 'Fecha de inicio',
  'create.end': 'Fecha de fin',
  'create.submit': 'Crear viaje',
  'create.checkFields': 'Revisa el nombre y las fechas.',
  'create.tooFast': 'Estás creando viajes demasiado rápido. Espera un momento e inténtalo de nuevo.',
  'create.network': 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.',

  // Trip form validation
  'validation.nameRequired': 'Ponle un nombre a tu viaje.',
  'validation.nameNul': 'El nombre tiene un carácter que no se puede guardar.',
  'validation.nameTooLong': 'Mantén el nombre por debajo de {max} caracteres.',
  'validation.nameCheck': 'Revisa el nombre del viaje.',
  'validation.startInvalid': 'Escribe una fecha de inicio válida.',
  'validation.endInvalid': 'Escribe una fecha de fin válida.',
  'validation.year': 'El año debe tener cuatro dígitos, de 0001 a 9999.',
  'validation.endBeforeStart': 'El viaje no puede terminar antes de empezar.',
  'validation.coverScheme': 'El enlace debe empezar con http:// o https://',
  'validation.descriptionNul': 'La descripción tiene un carácter que no se puede guardar.',

  // Trip cards and list states
  'cards.public': 'Público',
  'cards.noDates': 'Fechas sin definir',
  'cards.glance': 'Resumen del viaje',
  'cards.progress': 'Progreso de {name}',
  'cards.edit': 'Editar',
  'cards.editNamed': 'Editar {name}',
  'cards.loading': 'Cargando tus viajes',
  'cards.slow': 'Tus viajes siguen cargando. El servidor está tardando más de lo habitual.',
  'cards.empty.title': 'Planifica tu primer viaje',
  'cards.empty.body':
    'Todavía no tienes viajes guardados. Agrega las ciudades que visitarás y míralas en un mapa, día por día, igual que en la demo.',
  'cards.empty.create': 'Crea tu primer viaje',
  'cards.empty.demo': 'Ver la demo',
  'cards.error.title': 'No pudimos cargar tus viajes',
  'cards.error.body': 'Tus viajes están a salvo. Revisa tu conexión e inténtalo de nuevo.',

  // Trip summaries
  'trip.phase.undated': 'Aún sin fechas',
  'trip.phase.tomorrow': 'Mañana',
  'trip.phase.inDays': { one: 'En {n} día', other: 'En {n} días' },
  'trip.phase.completed': 'Terminado',
  'trip.phase.dayOf': 'Día {n} de {total}',
  'trip.count.cities': { one: '{n} ciudad', other: '{n} ciudades' },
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

  // Email-code dialog for devices without passkeys
  'otp.banner': 'Tu dispositivo no admite passkeys. Verifica tu correo para crear una contraseña.',
  'otp.sendCode': 'Enviar código',
  'otp.title': 'Verifica tu correo',
  'otp.description': 'Revisa tu correo: te enviamos un código de 6 dígitos.',
  'otp.label': 'Código de 6 dígitos',
  'otp.resend': 'Reenviar',
  'otp.resendIn': 'Reenviar ({s} s)',
  'otp.verify': 'Verificar',
  'otp.enterSix': 'Escribe un código de 6 dígitos',
  'otp.tooMany': 'Demasiados intentos. Pide un código nuevo.',
  'otp.expired': 'El código venció. Pide uno nuevo.',
  'otp.incorrect': 'Código incorrecto. Inténtalo de nuevo.',
  'otp.failed': 'No se pudo verificar. Inténtalo de nuevo.',
};
