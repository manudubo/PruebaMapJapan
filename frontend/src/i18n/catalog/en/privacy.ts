import type { CatalogValue } from '../types';

/**
 * English, area `privacy`: the privacy page (privacy.html).
 * Keys are flat, `area.element.detail`; `{name}` placeholders, plural messages `{ one, other }`.
 * Add a key here first, then its Spanish in `../es/privacy.ts` (the compiler insists).
 */
export const en = {
  'privacy.title': 'Privacy',
  'privacy.metaDescription': 'What the Travel Planner stores about you, what it does not collect, how to download your data and how deleting your account works.',
  'privacy.heading': 'Privacy',
  'privacy.updated': 'Last updated 29 October 2026. This is a private trip planner run by one person for friends and family, not a company.',
  'privacy.stored': 'What is stored about you',
  'privacy.account.label': 'Your account:',
  'privacy.account.text': 'the e-mail address you signed up with and the way you sign in (a password stored only as a hash, or a passkey, of which only the public part is kept). The sign-in service is Keycloak, running on the same server.',
  'privacy.trips.label': 'Your trips:',
  'privacy.trips.text': 'the destinations, dates, activities and notes you write, and the address of the public link if you choose to share a trip. Trips you do not share are visible only to you.',
  'privacy.codes.label': 'Codes by e-mail:',
  'privacy.codes.text': 'a one-time code is e-mailed to prove your address. Only a hash of the code is kept, and it expires.',
  'privacy.browser.label': 'In your browser:',
  'privacy.browser.text': 'your sign-in session, and settings such as light or dark theme. Nothing is used for tracking.',
  'privacy.logs.heading': 'Server logs',
  'privacy.logs.before': 'The server keeps technical logs to find faults: the page or API route, the status code and how long it took. The logs do not contain query strings, e-mail addresses, passwords, codes or tokens. The backend log holds no IP address; the web server log keeps only a shortened one (the last part is zeroed, for example',
  'privacy.logs.after': '). Old lines are dropped automatically: the server keeps only the most recent ones, so how long a line lives depends on how busy the site is, not on the calendar. Deleting your account does not rewrite the logs; they hold nothing that names you.',
  'privacy.email.heading': 'E-mail',
  'privacy.email.text': 'Sign-in codes and security notices are sent through an e-mail provider. Messages already sent stay in that provider\'s own records, which this site cannot edit or delete, so deleting your account does not remove them.',
  'privacy.notCollected': 'What is not collected',
  'privacy.notCollected.tracking': 'No analytics, advertising or tracking scripts, and no profile built from what you do.',
  'privacy.notCollected.fonts': 'No third-party fonts: the typeface (Inter, SIL Open Font License) is served from this site.',
  'privacy.notCollected.sold': 'Your data is not sold or shared.',
  'privacy.services.heading': 'Services your browser contacts',
  'privacy.services.text': 'Some features load content from other services, and those services see your IP address when they do: map tiles from OpenStreetMap, weather from Open-Meteo, news through public RSS proxies, and place photos from Wikimedia. They are used only for the map, weather, news and photos on the page.',
  'privacy.download.heading': 'Downloading your data',
  'privacy.download.before': 'On your profile page,',
  'privacy.download.button': 'Download my data',
  'privacy.download.after': 'gives you one JSON file with your profile and all your trips (destinations, hotels, days and places, the legs between stops, your budget, and for each trip the role and dates of the people it is shared with). It does not contain your password or passkeys, which cannot be exported, the names or e-mail addresses of other people, or the addresses of shared links and calendar links. It is generated when you ask and is never e-mailed.',
  'privacy.delete.heading': 'Deleting your account',
  'privacy.delete.before': 'On your profile page,',
  'privacy.delete.button': 'Delete my account',
  'privacy.delete.after': 'erases your account right away, after you sign in again and type your e-mail address. It removes your trips, places, shared links and one-time codes from the database, the product events recorded under your account, and your sign-in (password and passkeys) from the sign-in service. It cannot be undone, and you may download your data first. There is no waiting period.',
  'privacy.kept': 'What is kept, and for how long:',
  'privacy.backups.label': 'Backups:',
  'privacy.backups.text': 'the server makes an encrypted backup every day and keeps the last 14, so a copy of your account can remain in backups for up to 14 days after you delete it. Backups are not read for any purpose. If one is ever restored, your deletion is applied again before the service starts.',
  'privacy.record.label': 'The deletion record:',
  'privacy.record.text': 'the random identifier your account had in the sign-in service (it contains no e-mail address or name and points to nobody once the account is gone) is kept in a short list, so that a restored backup can delete your account again.',
  'privacy.logsMails.label': 'Logs and e-mails already sent:',
  'privacy.logsMails.text': 'see above.',
  'privacy.noSignIn': 'If you cannot sign in, contact the person who runs this site and ask them to delete your account: they remove it from the sign-in service and your trips are erased with it.',
} as const satisfies Record<string, CatalogValue>;
