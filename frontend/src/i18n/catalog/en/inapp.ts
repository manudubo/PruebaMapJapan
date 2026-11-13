import type { CatalogValue } from '../types';

/**
 * English, area `inapp`: the notice shown inside another app's browser (modules/inAppBanner.ts).
 * Keys are flat, `area.element.detail`. Add a key here first, then its Spanish in `../es/inapp.ts`.
 */
export const en = {
  'inapp.title': 'Open this link in your browser.',
  'inapp.detail': 'Inside another app some features, like sign-in with a passkey, may not work. Copy the link and open it in Safari or Chrome.',
  'inapp.copy': 'Copy link',
  'inapp.copied': 'Link copied',
  'inapp.copyFailed': 'Could not copy the link',
  'inapp.share': 'Share link',
  'inapp.dismiss': 'Dismiss',
} as const satisfies Record<string, CatalogValue>;
