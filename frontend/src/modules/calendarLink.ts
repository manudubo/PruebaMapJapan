import { lazyMessages, t } from '@/i18n';
/**
 * Pure helpers for the calendar subscription panel (EXPORT-02): the addresses each calendar app needs, the
 * words the panel uses and the error messages. No DOM, no network: unit tested on their own.
 *
 * A subscription is a URL a calendar app fetches by itself and re-fetches from time to time. Three doors to
 * the same https address:
 *  - Google Calendar: a plain link to its "add by URL" page with the address in `cid` (navigation only; no
 *    script of ours talks to Google, so the page's CSP needs no new source);
 *  - Apple Calendar and Outlook: the same address with the `webcal:` scheme, which the operating system
 *    hands to the default calendar app;
 *  - any other app: copy the https address.
 */

const GOOGLE_ADD_BY_URL = 'https://calendar.google.com/calendar/r';

/** `https://host/api/calendar/<token>.ics` -> `webcal://host/api/calendar/<token>.ics`. */
export function webcalUrl(feedUrl: string): string {
  return feedUrl.replace(/^https?:/i, 'webcal:');
}

/** Google's "subscribe to this calendar" page for a feed address. */
export function googleSubscribeUrl(feedUrl: string): string {
  return `${GOOGLE_ADD_BY_URL}?cid=${encodeURIComponent(webcalUrl(feedUrl))}`;
}

/**
 * True when the address can only be reached from a private network or this computer. Google's servers read
 * the feed from the internet, so for such an address "Google Calendar" cannot work (the other doors can,
 * on a device inside that network). An address that merely LOOKS public is not proof it is reachable.
 */
export function isPrivateHost(feedUrl: string): boolean {
  let host: string;
  try {
    host = new URL(feedUrl).hostname.toLowerCase();
  } catch {
    return false;
  }
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.lan')) {
    return true;
  }
  if (host === '[::1]' || host.startsWith('[fc') || host.startsWith('[fd') || host.startsWith('[fe80')) return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return (
    a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127) // carrier-grade NAT, also Tailscale addresses
  );
}

/** The panel's words. Properties read the catalog when used, so they follow the active language. */
export const CALENDAR_TEXT = lazyMessages({
  toggle: 'calendar.toggle',
  intro: 'calendar.intro',
  contents: 'calendar.contents',
  refresh: 'calendar.refresh',
  privacy: 'calendar.privacy',
  privateHost: 'calendar.privateHost',
  enable: 'calendar.enable',
  google: 'calendar.google',
  googleHint: 'calendar.googleHint',
  apple: 'calendar.apple',
  appleHint: 'calendar.appleHint',
  copy: 'calendar.copy',
  copied: 'calendar.copied',
  copyFailed: 'calendar.copyFailed',
  linkLabel: 'calendar.linkLabel',
  reset: 'calendar.reset',
  turnOff: 'calendar.turnOff',
  download: 'calendar.download',
  downloadHint: 'calendar.downloadHint',
  downloaded: 'calendar.downloaded',
  loading: 'calendar.loading',
  loadFailed: 'calendar.loadFailed',
  stateOn: 'calendar.stateOn',
  stateOff: 'calendar.stateOff',
  enabledDone: 'calendar.enabledDone',
  resetDone: 'calendar.resetDone',
  offDone: 'calendar.offDone',
  confirmReset: 'calendar.confirmReset',
  confirmOff: 'calendar.confirmOff',
  confirmYesReset: 'calendar.confirmYesReset',
  confirmYesOff: 'calendar.confirmYesOff',
  downloadFile: 'calendar.downloadFile',
  groupLabel: 'calendar.groupLabel',
  retry: 'common.tryAgain',
  cancel: 'common.cancel',
});

/** What went wrong, in words, for an ApiError status (or none for a network failure). */
export function calendarErrorText(status: number | undefined): string {
  if (status === 429) return t('calendar.error.rate');
  if (status === 403) return t('calendar.error.forbidden');
  if (status === 404) return t('calendar.error.notFound');
  return t('common.network');
}
