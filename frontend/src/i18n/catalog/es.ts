import type { CatalogOf } from './types';
import type { en } from './en';

/**
 * Spanish, Argentine "vos" ("iniciá", "revisá", "podés", "tenés", "tu"), as in the Keycloak theme and the e-mails
 * (owner decision 2026-10-28; tests/i18n-voseo.test.ts keeps the "tú" forms out). Vocabulary: "correo", "clima",
 * "administrar". The owner reviews every string (docs/design/I18N-APP.md, section 6).
 */
export const es: CatalogOf<typeof en> = {
  // Shared
  'common.skipToMain': 'Saltar al contenido principal',
  'common.privacy': 'Privacidad',
  'common.cancel': 'Cancelar',
  'common.tryAgain': 'Reintentar',
  'common.somethingWrong': 'Algo salió mal. Intentá de nuevo.',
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
  'offline.checkAgain': 'Verificar de nuevo',

  // Dashboard page
  'dashboard.title': 'Mis viajes',
  'dashboard.metaDescription': 'Mis viajes – Itinerario de viaje interactivo',
  'dashboard.greeting': 'Hola, {name}',
  'dashboard.newTrip': 'Nuevo viaje',
  'dashboard.signedOut.prompt': 'Iniciá sesión para ver y administrar tus viajes, o creá una cuenta para empezar a planificar.',
  'dashboard.signedOut.signUp': 'Crear cuenta',
  'dashboard.signedOut.signIn': 'Iniciar sesión',
  'dashboard.signedOut.recover': '¿No podés usar tu passkey? Recuperá tu cuenta',

  // "Happening now" / "Next trip" card
  'today.inProgress': 'En curso',
  'today.activeTitle': '{name} está en marcha',
  'today.currentlyIn': 'Ahora mismo estás en {city}',
  'today.tripInProgress': 'Viaje en curso',
  'today.open': 'Abrir itinerario',
  'today.upcoming': 'Próximo',
  'today.nextTrip': 'Próximo viaje: {name}',
  'today.departing': 'Salís en {countdown}, el {date}',
  'today.view': 'Ver itinerario',

  // Create-trip dialog
  'sharedWithMe.heading': 'Compartidos conmigo',
  'sharedWithMe.invitations': 'Invitaciones',
  'create.aiText': '¿Querés un primer borrador? Describí el viaje y dejá que tu propia clave de proveedor de IA lo redacte. Lo revisás vos antes de guardar nada.',
  'create.aiButton': 'Planear con IA',
  'create.title': 'Crear un viaje nuevo',
  'create.name': 'Nombre del viaje *',
  'create.namePlaceholder': 'p. ej., Japón 2027',
  'create.description': 'Descripción',
  'create.descriptionPlaceholder': 'Descripción opcional',
  'create.start': 'Fecha de inicio',
  'create.end': 'Fecha de fin',
  'create.submit': 'Crear viaje',
  'create.checkFields': 'Revisá el nombre y las fechas.',
  'create.tooFast': 'Estás creando viajes demasiado rápido. Esperá un momento e intentá de nuevo.',
  'create.network': 'No se pudo conectar con el servidor. Revisá tu conexión e intentá de nuevo.',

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

  // Trip cards and list states
  'cards.public': 'Público',
  'cards.noDates': 'Fechas sin definir',
  'cards.glance': 'Resumen del viaje',
  'cards.progress': 'Progreso de {name}',
  'cards.edit': 'Editar',
  'cards.editNamed': 'Editar {name}',
  'cards.loading': 'Cargando tus viajes',
  'cards.slow': 'Tus viajes siguen cargando. El servidor está tardando más de lo habitual.',
  'cards.empty.title': 'Planificá tu primer viaje',
  'cards.empty.body':
    'Todavía no tenés viajes guardados. Agregá las ciudades que vas a visitar y miralas en un mapa, día por día, igual que en la demo.',
  'cards.empty.create': 'Creá tu primer viaje',
  'cards.empty.demo': 'Ver la demo',
  'cards.error.title': 'No pudimos cargar tus viajes',
  'cards.error.body': 'Tus viajes están a salvo. Revisá tu conexión e intentá de nuevo.',
  'cards.conflict.title': 'Esta dirección ya tiene una cuenta',
  'cards.conflict.body':
    'Esta dirección de e-mail pertenece a una cuenta con otro inicio de sesión, así que tus viajes no se pueden mostrar acá. Volver a intentar no lo va a cambiar. Contactá a la persona que administra este sitio.',

  // Trip summaries
  'trip.phase.undated': 'Aún sin fechas',
  'trip.phase.tomorrow': 'Mañana',
  'trip.phase.inDays': { one: 'En {n} día', other: 'En {n} días' },
  'trip.phase.completed': 'Finalizado',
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
  'otp.banner': 'Tu dispositivo no admite passkeys. Verificá tu correo para crear una contraseña.',
  'otp.sendCode': 'Enviar código',
  'otp.title': 'Verificá tu correo',
  'otp.description': 'Revisá tu correo: te enviamos un código de 6 dígitos.',
  'otp.label': 'Código de 6 dígitos',
  'otp.resend': 'Reenviar',
  'otp.resendIn': 'Reenviar ({s} s)',
  'otp.verify': 'Verificar',
  'otp.enterSix': 'Escribí un código de 6 dígitos',
  'otp.tooMany': 'Demasiados intentos. Pedí un código nuevo.',
  'otp.expired': 'El código venció. Pedí uno nuevo.',
  'otp.incorrect': 'Código incorrecto. Intentá de nuevo.',
  'otp.failed': 'No se pudo verificar. Intentá de nuevo.',

  // Navigation bar
  'nav.main': 'Navegación principal',
  'nav.home': 'Inicio',
  'nav.goHome': 'Ir al inicio',
  'nav.toggleTheme': 'Cambiar de tema',
  'nav.themeLight': 'Claro',
  'nav.themeDark': 'Oscuro',
  'nav.switchToLight': 'Cambiar al modo claro',
  'nav.switchToDark': 'Cambiar al modo oscuro',
  'nav.signIn': 'Iniciar sesión',
  'nav.signUp': 'Crear cuenta',
  'nav.signOut': 'Cerrar sesión',

  // Search bar
  'search.user.placeholder': 'Buscá en tus viajes',
  'search.user.chip': 'Tus viajes',
  'search.user.label': 'Buscá en tus viajes: ciudades, días, actividades',
  'search.demo.placeholder': 'Buscá en la demo',
  'search.demo.chip': 'Viaje de demo',
  'search.demo.label': 'Buscá en el itinerario de la demo: lugares, días, actividades',
  'search.clear': 'Borrar la búsqueda',
  'search.results': 'Resultados de la búsqueda',
  'search.checkingSignIn': 'Comprobando la sesión…',
  'search.loadingTrips': 'Cargando tus viajes…',
  'search.empty.title': 'Todavía no hay viajes',
  'search.empty.detail': 'Creá un viaje y vas a poder buscar acá sus ciudades, días y actividades.',
  'search.error.timeout': 'Tus viajes están tardando demasiado en cargar.',
  'search.error.unauthorized': 'Tu sesión venció.',
  'search.error.emailNotVerified': 'Verificá tu correo para buscar en tus viajes.',
  'search.error.network': 'No pudimos cargar tus viajes.',
  'search.note.signedOut': 'Iniciá sesión para buscar en tus propios viajes.',
  'search.note.authDown': 'No se puede conectar con el inicio de sesión ahora, así que esto es la demo.',
  'search.retry': 'Reintentar',
  'search.noResultsUser': 'No se encontraron resultados en tus viajes',
  'search.noResults': 'No se encontraron resultados',
  'search.partial': 'Algunos viajes no se pudieron cargar por completo.',
  'search.group.current': 'Este viaje',
  'search.group.other': 'Otros viajes',
  'search.live.none': 'Sin resultados',
  'search.live.count': { one: '{n} resultado', other: '{n} resultados' },
  'search.type.place': 'lugar',
  'search.type.city': 'ciudad',
  'search.type.hotel': 'hotel',
  'search.type.day': 'día',
  'search.type.trip': 'viaje',
  'search.hint.navigate': 'moverse',
  'search.hint.select': 'elegir',
  'search.hint.close': 'cerrar',
  'search.hotelIn': 'Hotel en {city}',

  // Shared again
  'common.delete': 'Eliminar',
  'common.deleting': 'Eliminando…',
  'common.network': 'No se pudo conectar con el servidor. Revisá tu conexión e intentá de nuevo.',

  // Profile page
  'profile.title': 'Mi perfil',
  'profile.metaDescription': 'Mi perfil – Planificador de viajes',
  'profile.info.title': 'Información de la cuenta',
  'profile.info.name': 'Nombre',
  'profile.info.email': 'Correo electrónico',
  'profile.info.username': 'Nombre de usuario',
  'profile.info.password': 'Contraseña',
  'profile.info.changePassword': 'Cambiar contraseña',
  'profile.passkeys.title': 'Passkeys',
  'profile.passkeys.note': 'Las passkeys te permiten iniciar sesión sin contraseña con tu huella, Face ID o una llave de seguridad.',
  'profile.passkeys.loading': 'Cargando passkeys…',
  'profile.passkeys.add': 'Agregar passkey',
  'profile.passkeys.empty': 'Todavía no tenés ninguna passkey registrada.',
  'profile.passkeys.default': 'Passkey',
  'profile.passkeys.registered': 'Registrada: {date}',
  'profile.passkeys.loadError': 'No se pudo cargar la lista de passkeys.',
  'profile.passkeys.registerError': 'No se pudo iniciar el registro de la passkey.',
  'profile.passkeys.deleteTitle': '¿Eliminar la passkey?',
  'profile.passkeys.deleteNote': 'Esta acción no se puede deshacer.',
  'profile.passkeys.checking': 'Verificando…',
  'profile.passkeys.registerFirst': 'Primero registrá otra passkey',
  'profile.passkeys.refused':
    'No se eliminó esa passkey. Puede que este servicio de inicio de sesión tenga desactivada la eliminación de passkeys, o que se haya cancelado el pedido. No se cambió nada.',
  'profile.passkeys.last': 'Tenés que registrar otra passkey en otro dispositivo antes de eliminar esta.',
  'profile.passkeys.gone': 'Esa passkey ya se había eliminado. Se actualizó la lista.',
  'profile.passkeys.checkFailed': 'No pudimos revisar tus passkeys en este momento, así que no se eliminó nada. Intentá de nuevo.',
  'profile.data.title': 'Tus datos',
  'profile.data.export': 'Descargar mis datos',
  'profile.data.exportNote': 'Tu perfil y todos tus viajes en un solo archivo JSON. Las passkeys y las contraseñas no se pueden exportar.',
  'profile.data.delete': 'Eliminar mi cuenta',
  'profile.data.deleteNote':
    'Borra tus viajes y tu acceso de inmediato. Primero te vamos a pedir que vuelvas a iniciar sesión. Las copias de seguridad conservan una copia hasta 14 días.',
  'profile.data.deleteButton': 'Eliminar mi cuenta…',
  'profile.data.notFresh':
    'No se completó el inicio de sesión, así que tu cuenta no se eliminó. Elegí «Eliminar mi cuenta» para intentarlo de nuevo.',
  'profile.session.title': 'Sesión',
  'profile.session.signOutNote': 'Cierra tu sesión en este dispositivo.',

  // Delete-account dialogs
  'accountDelete.intro.title': '¿Eliminar tu cuenta?',
  'accountDelete.intro.erases':
    'Esto borra tu cuenta de inmediato: tus viajes, destinos, días y lugares, los enlaces de los viajes compartidos y tu acceso (contraseña y passkeys). No se puede deshacer.',
  'accountDelete.intro.stays':
    'Lo que queda por un tiempo: las copias de seguridad cifradas hechas antes de hoy conservan una copia hasta 14 días y no se leen con ningún fin; si se restaura una, tu eliminación se vuelve a aplicar. Los registros del servidor no guardan ninguna dirección de correo y se renuevan solos. Los correos ya enviados quedan en el proveedor de correo.',
  'accountDelete.intro.next':
    'Descargá tus datos antes si querés conservarlos. Después te vamos a pedir que vuelvas a iniciar sesión y que escribas tu dirección de correo.',
  'accountDelete.intro.export': 'Descargar mis datos (JSON)',
  'accountDelete.intro.continue': 'Continuar y volver a iniciar sesión',
  'accountDelete.signInFailed': 'No se pudo abrir el inicio de sesión. No se eliminó nada. Intentá de nuevo.',
  'accountDelete.confirm.title': 'Confirmá: eliminar tu cuenta para siempre',
  'accountDelete.confirm.bodyEmail':
    'Para confirmar, escribí tu dirección de correo abajo. Tu cuenta y todo lo que tiene se va a borrar ahora mismo.',
  'accountDelete.confirm.bodyWord':
    'Para confirmar, escribí la palabra de abajo. Tu cuenta y todo lo que tiene se va a borrar ahora mismo.',
  'accountDelete.confirm.labelWord': 'Escribí {wanted}',
  'accountDelete.confirm.labelEmail': 'Tu dirección de correo',
  'accountDelete.confirm.hint': 'Se espera: {wanted}',
  'accountDelete.confirm.submit': 'Eliminar mi cuenta definitivamente',
  'accountDelete.confirm.signInAgain': 'Volver a iniciar sesión',
  'accountDelete.failure.reauth': 'Tu inicio de sesión es demasiado viejo para eliminar una cuenta. No se eliminó nada. Volvé a iniciar sesión para continuar.',
  'accountDelete.failure.mismatch': 'Esa no es la dirección de esta cuenta. No se eliminó nada.',
  'accountDelete.failure.rate': 'Demasiados intentos. No se eliminó nada. Esperá una hora y probá de nuevo.',
  'accountDelete.failure.unavailable':
    'Eliminar cuentas no está disponible ahora. No se eliminó nada. Probá más tarde, o consultá a quien administra este sitio.',
  'accountDelete.failure.inProgress':
    'Ya hay una eliminación de esta cuenta en curso. La cuenta ya no se puede usar y se va a terminar de eliminar sola.',
  'accountDelete.failure.session': 'Tu sesión terminó. Volvé a iniciar sesión y probá de nuevo. No se eliminó nada.',
  'accountDelete.failure.network': 'No se pudo conectar con el servidor. No se eliminó nada. Revisá tu conexión e intentá de nuevo.',
  'accountDelete.failure.other':
    'Algo salió mal. No pudimos saber si la cuenta se eliminó. Recargá la página: si todavía ves tus viajes, no se eliminó nada y podés intentarlo de nuevo.',
  'accountDelete.export.ok': 'Tus datos se descargaron como un archivo JSON.',
  'accountDelete.export.rate': 'Demasiadas exportaciones por ahora. Esperá un rato y probá de nuevo.',
  'accountDelete.export.large': 'Tus datos son demasiado grandes para exportarlos en un solo archivo. Consultá a quien administra este sitio.',
  'accountDelete.export.failed': 'No pudimos exportar tus datos. Probá de nuevo en un momento.',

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
