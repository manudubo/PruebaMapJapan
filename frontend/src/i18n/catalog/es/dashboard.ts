import type { CatalogOf } from '../types';
import type { en } from '../en/dashboard';

/** Spanish (voseo), area `dashboard`. Typed against the English area: a missing key is a compile error. */
export const es: CatalogOf<typeof en> = {
  'common.somethingWrong': 'Algo salió mal. Intentá de nuevo.',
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

  // Trip cards and list states
  'cards.public': 'Público',
  'cards.progress': 'Progreso de {name}',
  'cards.edit': 'Editar',
  'cards.editNamed': 'Editar {name}',
  'cards.loading': 'Cargando tus viajes',
  'cards.loaded': { one: '{n} viaje cargado', other: '{n} viajes cargados' },
  'cards.slow': 'Tus viajes siguen cargando. El servidor está tardando más de lo habitual.',
  'cards.empty.title': 'Planificá tu primer viaje',
  'cards.empty.body':
    'Todavía no tenés viajes guardados. Agregá las ciudades que vas a visitar y miralas en un mapa, día por día, igual que en la demo.',
  'cards.empty.demo': 'Ver la demo',
  'cards.error.title': 'No pudimos cargar tus viajes',
  'cards.error.body': 'Tus viajes están a salvo. Revisá tu conexión e intentá de nuevo.',
  'cards.conflict.title': 'Esta dirección ya tiene una cuenta',
  'cards.conflict.body':
    'Esta dirección de e-mail pertenece a una cuenta con otro inicio de sesión, así que tus viajes no se pueden mostrar acá. Volver a intentar no lo va a cambiar. Contactá a la persona que administra este sitio.',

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
};
