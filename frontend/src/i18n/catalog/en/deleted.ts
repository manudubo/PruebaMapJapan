import type { CatalogValue } from '../types';

/**
 * English, area `deleted`: The account-deleted page.
 * Keys are flat, `area.element.detail`; `{name}` placeholders, plural messages `{ one, other }`.
 * Add a key here first, then its Spanish in `../es/deleted.ts` (the compiler insists).
 */
export const en = {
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
