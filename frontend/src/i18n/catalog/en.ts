import type { CatalogValue } from './types';

/**
 * English, the source of truth and the default language. Keys are flat, `area.element.detail`.
 * `{name}` placeholders are filled by `t(key, { name })`; plural messages use `{ one, other }` and `{n}`.
 * Add a key here first, then its Spanish in `es.ts` (the compiler insists).
 */
export const en = {
  // Shared
  'common.skipToMain': 'Skip to main content',
  'common.privacy': 'Privacy',
  'common.cancel': 'Cancel',
  'common.tryAgain': 'Try again',
  'common.somethingWrong': 'Something went wrong. Please try again.',
  'common.notifications': 'Notifications',
  'common.dismiss': 'Dismiss',
  'common.unexpectedError': 'An unexpected error occurred',
  'common.days': { one: '{n} day', other: '{n} days' },

  // Offline banner (modules/offlineBanner.ts)
  'offline.offline.title': 'You are offline',
  'offline.offline.detail':
    'Your device has no internet connection. Pages you opened before still work; weather, news and saving changes wait until you are back online.',
  'offline.unreachable.title': 'Cannot reach the server',
  'offline.unreachable.detail':
    'Your device is online, but the last requests to this app failed. Some information may be out of date. It will update by itself when the connection recovers.',
  'offline.checkAgain': 'Check again',

  // Dashboard page (dashboard.html, pages/dashboard.ts)
  'dashboard.title': 'My Trips',
  'dashboard.metaDescription': 'My Trips – Interactive travel itinerary',
  'dashboard.greeting': 'Hello, {name}',
  'dashboard.newTrip': 'New Trip',
  'dashboard.signedOut.prompt': 'Sign in to view and manage your trips, or sign up to start planning.',
  'dashboard.signedOut.signUp': 'Sign up',
  'dashboard.signedOut.signIn': 'Sign in',
  'dashboard.signedOut.recover': "Can't use your passkey? Recover your account",

  // "Happening now" / "Next trip" card on the dashboard
  'today.inProgress': 'In progress',
  'today.activeTitle': '{name} is happening now',
  'today.currentlyIn': 'Currently in {city}',
  'today.tripInProgress': 'Trip in progress',
  'today.open': 'Open itinerary',
  'today.upcoming': 'Upcoming',
  'today.nextTrip': 'Next trip: {name}',
  'today.departing': 'Departing in {countdown} on {date}',
  'today.view': 'View itinerary',

  // Create-trip dialog
  'sharedWithMe.heading': 'Shared with me',
  'sharedWithMe.invitations': 'Invitations',
  'create.aiText': 'Want a first draft? Describe the trip and let your own AI provider key draft it. You review it before anything is saved.',
  'create.aiButton': 'Plan with AI',
  'create.title': 'Create New Trip',
  'create.name': 'Trip name *',
  'create.namePlaceholder': 'e.g. Japan 2027',
  'create.description': 'Description',
  'create.descriptionPlaceholder': 'Optional description',
  'create.start': 'Start date',
  'create.end': 'End date',
  'create.submit': 'Create trip',
  'create.checkFields': 'Check the name and the dates.',
  'create.tooFast': 'You are creating trips too quickly. Wait a moment and try again.',
  'create.network': 'Could not reach the server. Check your connection and try again.',

  // Trip form validation (pages/trip-edit/model.ts), shown by the dashboard dialog and the editor
  'validation.nameRequired': 'Give your trip a name.',
  'validation.nameNul': 'The name has a character that cannot be saved.',
  'validation.nameTooLong': 'Keep the name under {max} characters.',
  'validation.nameCheck': 'Check the trip name.',
  'validation.startInvalid': 'Enter a valid start date.',
  'validation.endInvalid': 'Enter a valid end date.',
  'validation.year': 'The year must have four digits, from 0001 to 9999.',
  'validation.endBeforeStart': 'The trip cannot end before it starts.',
  'validation.coverScheme': 'The link must start with http:// or https://',
  'validation.descriptionNul': 'The description has a character that cannot be saved.',

  // Trip cards and list states (pages/tripCards.ts)
  'cards.public': 'Public',
  'cards.noDates': 'Dates not set yet',
  'cards.glance': 'Trip at a glance',
  'cards.progress': 'Progress of {name}',
  'cards.edit': 'Edit',
  'cards.editNamed': 'Edit {name}',
  'cards.loading': 'Loading your trips',
  'cards.slow': 'Still loading your trips. The server is taking longer than usual.',
  'cards.empty.title': 'Plan your first trip',
  'cards.empty.body':
    "You don't have any trips saved yet. Add the cities you will visit and see them on a map, day by day, just like the demo.",
  'cards.empty.create': 'Create your first trip',
  'cards.empty.demo': 'See the demo',
  'cards.error.title': "We couldn't load your trips",
  'cards.error.body': 'Your trips are safe. Check your connection and try again.',
  'cards.conflict.title': 'This address already has an account',
  'cards.conflict.body':
    'This e-mail address belongs to an account with a different sign-in, so your trips cannot be shown here. Trying again will not change that. Contact the person who runs this site.',

  // Trip summaries shared by the dashboard cards and the trip page (modules/tripView.ts)
  'trip.phase.undated': 'No dates yet',
  'trip.phase.tomorrow': 'Tomorrow',
  'trip.phase.inDays': { one: 'In {n} day', other: 'In {n} days' },
  'trip.phase.completed': 'Completed',
  'trip.phase.dayOf': 'Day {n} of {total}',
  'trip.count.cities': { one: '{n} city', other: '{n} cities' },
  'trip.count.days': { one: '{n} day', other: '{n} days' },
  'trip.count.places': { one: '{n} place', other: '{n} places' },
  'trip.group.active': 'In progress',
  'trip.group.upcoming': 'Upcoming',
  'trip.group.undated': 'No dates yet',
  'trip.group.past': 'Past trips',
  'trip.range.from': 'From {date}',
  'trip.range.until': 'Until {date}',
  'trip.stop.fallback': 'Stop {n}',
  'trip.stop.return': '{name} (return)',
  'trip.stop.visit': '{name} (visit {n})',

  // Deleted-trip notice (modules/tripDeletedNotice.ts)
  'tripDeleted.named': 'Trip “{name}” was deleted',
  'tripDeleted.plain': 'Trip deleted',

  // Email-code dialog for devices without passkeys (pages/dashboard.ts)
  'otp.banner': "Your device doesn't support passkeys. Verify your email to set a password.",
  'otp.sendCode': 'Send code',
  'otp.title': 'Verify your email',
  'otp.description': 'Check your email for a 6-digit code.',
  'otp.label': '6-digit code',
  'otp.resend': 'Resend',
  'otp.resendIn': 'Resend ({s}s)',
  'otp.verify': 'Verify',
  'otp.enterSix': 'Enter a 6-digit code',
  'otp.tooMany': 'Too many attempts. Request a new code.',
  'otp.expired': 'Code expired. Request a new one.',
  'otp.incorrect': 'Incorrect code. Try again.',
  'otp.failed': 'Verification failed. Try again.',

  // Navigation bar (components/Navbar.ts, modules/theme.ts)
  'nav.main': 'Main navigation',
  'nav.home': 'Home',
  'nav.goHome': 'Go to home',
  'nav.toggleTheme': 'Toggle theme',
  'nav.themeLight': 'Light',
  'nav.themeDark': 'Dark',
  'nav.switchToLight': 'Switch to light mode',
  'nav.switchToDark': 'Switch to dark mode',
  'nav.signIn': 'Sign in',
  'nav.signUp': 'Sign up',
  'nav.signOut': 'Sign out',

  // Search bar (components/SearchBar.ts, modules/searchScope.ts, modules/tripEntries.ts)
  'search.user.placeholder': 'Search your trips',
  'search.user.chip': 'Your trips',
  'search.user.label': 'Search your trips: cities, days, activities',
  'search.demo.placeholder': 'Search the demo',
  'search.demo.chip': 'Demo trip',
  'search.demo.label': 'Search the demo itinerary: places, days, activities',
  'search.clear': 'Clear search',
  'search.results': 'Search results',
  'search.checkingSignIn': 'Checking sign-in…',
  'search.loadingTrips': 'Loading your trips…',
  'search.empty.title': 'No trips yet',
  'search.empty.detail': 'Create a trip and you can search its cities, days and activities here.',
  'search.error.timeout': 'Your trips are taking too long to load.',
  'search.error.unauthorized': 'Your session has expired.',
  'search.error.emailNotVerified': 'Verify your email to search your trips.',
  'search.error.network': "Couldn't load your trips.",
  'search.note.signedOut': 'Sign in to search your own trips.',
  'search.note.authDown': "Can't reach sign-in right now, so this is the demo.",
  'search.retry': 'Retry',
  'search.noResultsUser': 'No results found in your trips',
  'search.noResults': 'No results found',
  'search.partial': 'Some trips could not be fully loaded.',
  'search.group.current': 'This trip',
  'search.group.other': 'Other trips',
  'search.live.none': 'No results',
  'search.live.count': { one: '{n} result', other: '{n} results' },
  'search.type.place': 'place',
  'search.type.city': 'city',
  'search.type.hotel': 'hotel',
  'search.type.day': 'day',
  'search.type.trip': 'trip',
  'search.hint.navigate': 'navigate',
  'search.hint.select': 'select',
  'search.hint.close': 'close',
  'search.hotelIn': 'Hotel in {city}',

  // Shared again
  'common.delete': 'Delete',
  'common.deleting': 'Deleting…',
  'common.network': 'Could not reach the server. Check your connection and try again.',

  // Profile page (profile.html, pages/profile.ts, modules/passkeyList.ts, modules/passkeyDelete.ts)
  'profile.title': 'My Profile',
  'profile.metaDescription': 'My Profile – Travel Planner',
  'profile.info.title': 'Account Information',
  'profile.info.name': 'Name',
  'profile.info.email': 'Email',
  'profile.info.username': 'Username',
  'profile.info.password': 'Password',
  'profile.info.changePassword': 'Change password',
  'profile.passkeys.title': 'Passkeys',
  'profile.passkeys.note': 'Passkeys let you sign in without a password using your fingerprint, Face ID, or security key.',
  'profile.passkeys.loading': 'Loading passkeys…',
  'profile.passkeys.add': 'Add passkey',
  'profile.passkeys.empty': "You don't have any passkeys registered yet.",
  'profile.passkeys.default': 'Passkey',
  'profile.passkeys.registered': 'Registered: {date}',
  'profile.passkeys.loadError': 'Could not load passkey list.',
  'profile.passkeys.registerError': 'Error starting passkey registration.',
  'profile.passkeys.deleteTitle': 'Delete passkey?',
  'profile.passkeys.deleteNote': 'This action cannot be undone.',
  'profile.passkeys.checking': 'Checking…',
  'profile.passkeys.registerFirst': 'Register another passkey first',
  'profile.passkeys.refused':
    'That passkey was not removed. Removing passkeys may be turned off for this sign-in service, or the request was cancelled. Nothing was changed.',
  'profile.passkeys.last': 'You must register another passkey on another device before deleting this one.',
  'profile.passkeys.gone': 'That passkey was already removed. The list has been refreshed.',
  'profile.passkeys.checkFailed': 'Could not check your passkeys just now, so nothing was deleted. Try again.',
  'profile.data.title': 'Your data',
  'profile.data.export': 'Download my data',
  'profile.data.exportNote': 'Your profile and all your trips as one JSON file. Passkeys and passwords cannot be exported.',
  'profile.data.delete': 'Delete my account',
  'profile.data.deleteNote':
    'Erases your trips and your sign-in right away. You will be asked to sign in again first. Backups keep a copy for up to 14 days.',
  'profile.data.deleteButton': 'Delete my account…',
  'profile.data.notFresh':
    'The sign-in was not completed, so your account was not deleted. Choose Delete my account to try again.',
  'profile.session.title': 'Session',
  'profile.session.signOutNote': 'Signs you out on this device.',

  // Delete-account dialogs (modules/accountDeleteDialog.ts, accountDeleteMessages.ts)
  'accountDelete.intro.title': 'Delete your account?',
  'accountDelete.intro.erases':
    'This erases your account right away: your trips, destinations, days and places, the links of shared trips, and your sign-in (password and passkeys). It cannot be undone.',
  'accountDelete.intro.stays':
    'What stays for a while: encrypted backups made before today keep a copy for up to 14 days and are not read for any purpose; if one is restored, your deletion is applied again. Server logs hold no e-mail address and rotate out by themselves. E-mails already sent stay with the mail provider.',
  'accountDelete.intro.next':
    'Download your data first if you want to keep it. Next we will ask you to sign in again, then to type your e-mail address.',
  'accountDelete.intro.export': 'Download my data (JSON)',
  'accountDelete.intro.continue': 'Continue to sign in again',
  'accountDelete.signInFailed': 'Could not start the sign-in. Nothing was deleted. Try again.',
  'accountDelete.confirm.title': 'Confirm: delete your account for good',
  'accountDelete.confirm.bodyEmail':
    'To confirm, type your e-mail address below. Your account and everything in it will be erased right now.',
  'accountDelete.confirm.bodyWord':
    'To confirm, type the word below. Your account and everything in it will be erased right now.',
  'accountDelete.confirm.labelWord': 'Type {wanted}',
  'accountDelete.confirm.labelEmail': 'Your e-mail address',
  'accountDelete.confirm.hint': 'Expected: {wanted}',
  'accountDelete.confirm.submit': 'Delete my account permanently',
  'accountDelete.confirm.signInAgain': 'Sign in again',
  'accountDelete.failure.reauth': 'Your sign-in is too old to delete an account. Nothing was deleted. Sign in again to continue.',
  'accountDelete.failure.mismatch': 'That is not the address of this account. Nothing was deleted.',
  'accountDelete.failure.rate': 'Too many attempts. Nothing was deleted. Wait an hour and try again.',
  'accountDelete.failure.unavailable':
    'Deleting accounts is not available right now. Nothing was deleted. Try again later, or ask the person who runs this site.',
  'accountDelete.failure.inProgress':
    'A deletion of this account is already in progress. It cannot be used any more and will be finished by itself.',
  'accountDelete.failure.session': 'Your session has ended. Sign in again, then try again. Nothing was deleted.',
  'accountDelete.failure.network': 'Could not reach the server. Nothing was deleted. Check your connection and try again.',
  'accountDelete.failure.other':
    'Something went wrong. We could not tell whether the account was deleted. Reload the page: if you can still see your trips, nothing was deleted, and you can try again.',
  'accountDelete.export.ok': 'Your data was downloaded as a JSON file.',
  'accountDelete.export.rate': 'Too many exports for now. Wait a while and try again.',
  'accountDelete.export.large': 'Your data is too large to export in one file. Ask the person who runs this site.',
  'accountDelete.export.failed': 'Could not export your data. Try again in a moment.',

  // Account deleted page (account-deleted.html)
  'deleted.title': 'Account deleted',
  'deleted.metaDescription': 'Your account was deleted.',
  'deleted.heading': 'Your account was deleted',
  'deleted.done':
    'Your trips, places, shared links and sign-in were erased from the server and from the sign-in service. You have been signed out everywhere.',
  'deleted.pending':
    'Your account was closed and can no longer be used. The last part of the erasure is waiting for the sign-in service and finishes by itself. If it is not done within a day, ask the person who runs this site.',
  'deleted.stays': 'What stays for a while',
  'deleted.backups.label': 'Backups:',
  'deleted.backups.text':
    'backups made before today keep a copy for up to 14 days. They are not read for any purpose, and if one is restored your deletion is applied again before the service starts.',
  'deleted.logs.label': 'Server logs:',
  'deleted.logs.text': 'they hold no e-mail address, password, code or token, and old lines are dropped automatically.',
  'deleted.emails.label': 'E-mails already sent:',
  'deleted.emails.text': 'the mail provider may keep a copy of the codes and notices sent to your address.',
  'deleted.details': 'Details:',
  'deleted.newAccount': 'You can create a new account with the same address at any time; it starts empty.',
  'deleted.home': 'Go to the home page',
} as const satisfies Record<string, CatalogValue>;
