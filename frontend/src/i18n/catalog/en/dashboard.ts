import type { CatalogValue } from '../types';

/**
 * English, area `dashboard`: The dashboard page.
 * Keys are flat, `area.element.detail`; `{name}` placeholders, plural messages `{ one, other }`.
 * Add a key here first, then its Spanish in `../es/dashboard.ts` (the compiler insists).
 */
export const en = {
  'common.somethingWrong': 'Something went wrong. Please try again.',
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
  'sharedWithMe.invited': '{inviter} invited you to “{trip}” as {role}.',
  'sharedWithMe.inviteHelp': '{role}: {help} Anything you can see, you can copy.',
  'sharedWithMe.accept': 'Accept',
  'sharedWithMe.acceptFor': 'Accept the invitation to {trip}',
  'sharedWithMe.decline': 'Decline',
  'sharedWithMe.declineFor': 'Decline the invitation to {trip}',
  'sharedWithMe.sharedBy': 'Shared by {owner}. Your role: {role}.',
  'sharedWithMe.leave': 'Leave trip',
  'sharedWithMe.leaveFor': 'Leave {trip}',
  'sharedWithMe.leaveConfirm': 'Confirm: leave this trip',
  'sharedWithMe.left': 'You left “{trip}”.',
  'sharedWithMe.leaveFailed': 'Could not leave “{trip}”. Try again.',
  'sharedWithMe.joined': 'You joined “{trip}” as {role}.',
  'sharedWithMe.declined': 'Invitation to “{trip}” declined.',
  'sharedWithMe.expired': 'The invitation to “{trip}” has expired. Ask the owner to send it again.',
  'sharedWithMe.answerFailed': 'Could not answer the invitation. It may have been withdrawn. Reload to see the current list.',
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

  // Trip cards and list states (pages/tripCards.ts)
  'cards.public': 'Public',
  'cards.progress': 'Progress of {name}',
  'cards.edit': 'Edit',
  'cards.editNamed': 'Edit {name}',
  'cards.loading': 'Loading your trips',
  'cards.slow': 'Still loading your trips. The server is taking longer than usual.',
  'cards.empty.title': 'Plan your first trip',
  'cards.empty.body':
    "You don't have any trips saved yet. Add the cities you will visit and see them on a map, day by day, just like the demo.",
  'cards.empty.demo': 'See the demo',
  'cards.error.title': "We couldn't load your trips",
  'cards.error.body': 'Your trips are safe. Check your connection and try again.',
  'cards.conflict.title': 'This address already has an account',
  'cards.conflict.body':
    'This e-mail address belongs to an account with a different sign-in, so your trips cannot be shown here. Trying again will not change that. Contact the person who runs this site.',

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
} as const satisfies Record<string, CatalogValue>;
