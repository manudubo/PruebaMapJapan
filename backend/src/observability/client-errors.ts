import { scrubString } from './logger';

/**
 * What a browser error report is allowed to become before it is stored (CLIENTERR-01).
 *
 * The browser is not trusted: it can send anything, so every field is reduced here, on the server, no matter
 * what the reporter does. The reporter (frontend/src/modules/clientErrors.ts) trims too, but only for cost.
 *
 *  - path: the URL path alone. A query or fragment is cut (it can hold an OIDC `code`/`state` or a share
 *    slug), and a segment that looks like an identifier (UUID, long hex, long number) becomes `:id`.
 *  - message / stack: URLs lose their query and fragment, then the shared log scrubber removes e-mail
 *    addresses, JWTs, bearer credentials, HMAC-looking strings and bare 6-digit codes. Lengths are capped.
 */

export const MAX_MESSAGE = 300;
export const MAX_STACK = 2000;
export const MAX_PATH = 200;

/** Cuts `?query` and `#fragment` from URLs inside free text, keeping a trailing `:line:col` of a stack frame. */
const URL_TAIL_RE = /[?#][^\s)'"]*?((?::\d+){0,2})(?=[\s)'"]|$)/g;

export function stripUrlTails(text: string): string {
  return text.replace(URL_TAIL_RE, '$1');
}

/** One text field: control characters out, URL tails out, secrets scrubbed, then clipped. */
export function sanitizeText(value: string, max: number): string {
  // eslint-disable-next-line no-control-regex
  const clean = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ');
  // Clip before the regexes (bounded work on hostile input), scrub, then clip again (replacements can grow it).
  const scrubbed = scrubString(stripUrlTails(clean.slice(0, max * 3)));
  return scrubbed.length > max ? scrubbed.slice(0, max) : scrubbed;
}

const UUID_SEG = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX_SEG = /^[0-9a-f]{16,}$/i;
const NUM_SEG = /^\d{5,}$/;
const SAFE_SEG = /^[A-Za-z0-9._~%:@!$&'()*+,;=-]*$/;

/** The path of a page URL, query and fragment removed, identifier-like segments generalised. `/` if unusable. */
export function sanitizePath(value: string): string {
  const cut = value.split(/[?#]/, 1)[0] ?? '';
  if (!cut.startsWith('/') || cut.startsWith('//')) return '/';
  const segments = cut.slice(0, MAX_PATH * 2).split('/');
  const out = segments.map((seg) => {
    if (UUID_SEG.test(seg) || HEX_SEG.test(seg) || NUM_SEG.test(seg)) return ':id';
    return SAFE_SEG.test(seg) ? seg : ':x';
  });
  const joined = out.join('/') || '/';
  return joined.length > MAX_PATH ? joined.slice(0, MAX_PATH) : joined;
}
