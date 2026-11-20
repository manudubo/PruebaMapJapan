/**
 * Reads a pasted Google Maps link without any network call (WP-13, "Paste a Google Maps link").
 *
 * What it reads: the shapes Google Maps hands out for a place, as URLs the person copied from the address bar or from Share:
 *   /maps/place/Name/@35.03,135.72,17z/data=!3m1!4b1!4m6!3m5!1s0x...!8m2!3d35.0394!4d135.7292   (the !3d!4d pin wins over @)
 *   /maps/@35.03,135.72,15z                                   /maps/search/?api=1&query=35.03,135.72
 *   /maps?q=35.03,135.72   /maps?ll=...   /maps?center=...   /maps/place/35.03,135.72   /maps/dir/?api=1&destination=lat,lng
 * on google.com, maps.google.com and the country domains (google.co.jp, google.es, google.com.ar...).
 *
 * What it does NOT do: follow a short link (maps.app.goo.gl/..., goo.gl/maps/...). Those are redirects only Google's server can
 * resolve; the browser cannot read them across origins and this app never fetches a pasted URL, so the answer is "short" and
 * the caller says how to get the long link. A long link with no coordinates (a text-only search) answers "none".
 *
 * Safety: the host is checked on the PARSED URL (not a substring), only http(s) is accepted, the coordinates are range-checked,
 * and the URL handed back (the one stored as the place's "View on Maps" link) is the canonical https href, at most
 * MAX_STORED_URL characters, never one with credentials. Pure and dependency-free.
 */

export const MAX_STORED_URL = 1000;

export type MapsLinkRead =
  | { kind: 'point'; lat: number; lng: number; name: string | null; url: string | null }
  | { kind: 'short' }
  | { kind: 'none' };

const COORD = /^\s*(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/;
const LONG_HOST = /^(?:www\.|maps\.)?google\.(?:com|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})$/;

function pair(a: string, b: string): { lat: number; lng: number } | null {
  const lat = Number(a);
  const lng = Number(b);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
}

/** The first URL-looking token of what was pasted (Google's Share text is "Place name" + newline + the link). */
function firstUrl(text: string): URL | null {
  // A scheme-less host counts only at the start of a word: "ftp://www.google.com/..." and "x//google.com/..." are not links to read.
  const m = /(?:https?:\/\/|(?<![\w@./:%+-]))(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?/i.exec(text.trim().slice(0, 4000));
  if (!m) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(m[0]) ? m[0] : `https://${m[0]}`);
    return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password ? u : null;
  } catch {
    return null;
  }
}

function isShortMapsHost(u: URL): boolean {
  return u.hostname === 'maps.app.goo.gl' || (u.hostname === 'goo.gl' && /^\/maps(?:\/|$)/.test(u.pathname));
}

function isLongMapsUrl(u: URL): boolean {
  if (!LONG_HOST.test(u.hostname)) return false;
  return u.hostname.startsWith('maps.') || /^\/maps(?:\/|$)/.test(u.pathname);
}

/** True when `text` looks like a link to Google Maps (long or short): the box then treats it as a link, not as a search. */
export function looksLikeMapsLink(text: string): boolean {
  const u = firstUrl(text);
  return u !== null && (isShortMapsHost(u) || isLongMapsUrl(u));
}

function placeName(path: string): string | null {
  const m = /\/maps\/place\/([^/@?]+)/.exec(path);
  if (!m) return null;
  try {
    const name = decodeURIComponent(m[1]!.replace(/\+/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 255);
    return name && !COORD.test(name) ? name : null;
  } catch {
    return null;
  }
}

export function readGoogleMapsLink(text: string): MapsLinkRead {
  const u = firstUrl(text);
  if (!u) return { kind: 'none' };
  if (isShortMapsHost(u)) return { kind: 'short' };
  if (!isLongMapsUrl(u)) return { kind: 'none' };

  let found: { lat: number; lng: number } | null = null;
  // The pin of a place page: !3d<lat>!4d<lng> in the data blob, more exact than the viewport centre in "@".
  const data = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/.exec(u.pathname + u.search);
  if (data) found = pair(data[1]!, data[2]!);
  if (!found) {
    let path = u.pathname;
    try { path = decodeURIComponent(path); } catch { /* keep the raw path */ }
    const at = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(path);
    if (at) found = pair(at[1]!, at[2]!);
    if (!found) {
      const seg = /\/maps\/(?:place|search)\/([^/]+)/.exec(path);
      const c = seg ? COORD.exec(seg[1]!.replace(/\+/g, ' ')) : null;
      if (c) found = pair(c[1]!, c[2]!);
    }
  }
  if (!found) {
    for (const key of ['q', 'query', 'll', 'center', 'destination', 'daddr']) {
      const c = COORD.exec(u.searchParams.get(key) ?? '');
      if (c) { found = pair(c[1]!, c[2]!); if (found) break; }
    }
  }
  if (!found) return { kind: 'none' };

  const href = `https://${u.host}${u.pathname}${u.search}`;
  return { kind: 'point', ...found, name: placeName(u.pathname), url: href.length <= MAX_STORED_URL ? href : null };
}
