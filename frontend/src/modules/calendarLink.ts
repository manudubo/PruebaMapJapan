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

export const CALENDAR_TEXT = {
  toggle: 'Add to calendar',
  intro:
    'Add this trip to Google Calendar, Apple Calendar, Outlook or another calendar app once, and it keeps itself up to date when you change the plan. For that, this makes a private link that your calendar app reads.',
  contents:
    'The link lists activities with their times, hotel check-in and check-out, your stays and the legs between them. Booking codes, the budget and the people on the trip are never included.',
  refresh:
    'Calendar apps check the link by themselves, so a change can take a while to appear: Apple Calendar and Outlook usually within a few hours, Google Calendar can take much longer.',
  privacy:
    'Anyone who has this link can see the whole plan. Do not post it. If it gets out, use Reset link: the old link stops working.',
  privateHost:
    'This site is reachable only from a private network or this computer. Google Calendar reads the link from the internet, so it cannot use it. Apple Calendar and Outlook on a device inside that network can.',
  enable: 'Create calendar link',
  google: 'Google Calendar',
  googleHint: 'Opens Google Calendar in a new tab to add the link',
  apple: 'Apple Calendar / Outlook',
  appleHint: 'Opens the calendar app on this device to add the link',
  copy: 'Copy link',
  copied: 'Link copied',
  copyFailed: 'Could not copy. Select the link in the box and copy it.',
  linkLabel: 'Calendar link, for any other calendar app',
  reset: 'Reset link',
  turnOff: 'Turn off',
  download: 'Download file',
  downloadHint: 'A one-time copy of the trip as an .ics file. It does not update by itself.',
  downloaded: 'Calendar file downloaded',
  loading: 'Checking the calendar link',
  loadFailed: 'Could not check the calendar link.',
  retry: 'Try again',
  stateOn: 'Calendar link is on.',
  stateOff: 'Calendar link is off. Nothing is shared.',
  enabledDone: 'Calendar link created.',
  resetDone: 'New calendar link created. The old link no longer works.',
  offDone: 'Calendar link turned off. The link no longer works.',
  confirmReset:
    'Reset the link? Calendars that use the old link stop updating, and you add the trip again with the new link.',
  confirmOff: 'Turn off the calendar link? Calendars that use it stop updating and the link stops working. You can create a new link later.',
  confirmYesReset: 'Yes, reset the link',
  confirmYesOff: 'Yes, turn it off',
  cancel: 'Cancel',
} as const;

/** What went wrong, in words, for an ApiError status (or none for a network failure). */
export function calendarErrorText(status: number | undefined): string {
  if (status === 429) return 'Too many changes in a short time. Wait a little and try again.';
  if (status === 403) return 'Only the owner of the trip can change the calendar link.';
  if (status === 404) return 'This trip was not found. Reload the page.';
  return 'Could not reach the server. Check your connection and try again.';
}
