/**
 * Which picture a trip shows as its cover, and how it reaches the screen (docs/design/ux-redesign-v3/02-cover-image.md).
 *
 *   uploaded photo  `cover_version` set: the server holds the bytes. They are fetched WITH the sign-in token (an <img> cannot send
 *                   one, and a private trip's cover is as private as the trip), kept in this device's cover cache under a key
 *                   that includes the version, and shown through a blob: URL. Second show: from the device, instantly, offline too.
 *   link            `cover_image_url` set: an https address, shown as before (the page's CSP decides which hosts load).
 *   none            the calm tint the card already paints.
 * An uploaded photo wins over a link; the server clears the other one when either is set.
 */

import { setStyle } from '@/modules/dom';
import { safeHttpUrl } from '@/modules/tripAdapter';
import { coverStore, type CoverStore } from '@/modules/coverCache';

export type CoverSource =
  | { kind: 'photo'; tripId: string; version: string }
  | { kind: 'link'; url: string }
  | { kind: 'none' };

const VERSION_RE = /^[0-9a-f]{16}$/;

export function coverSourceOf(trip: { id: string | number; cover_image_url: string | null; cover_version?: string | null }): CoverSource {
  const version = trip.cover_version;
  if (typeof version === 'string' && VERSION_RE.test(version)) return { kind: 'photo', tripId: String(trip.id), version };
  const url = safeHttpUrl(trip.cover_image_url);
  return url ? { kind: 'link', url: new URL(url).href } : { kind: 'none' };
}

/** The key of one picture in the device cache: an own-origin URL that is never fetched, only matched. */
export function coverKey(tripId: string, version: string, origin: string = location.origin): string {
  return `${origin}/__cover/${encodeURIComponent(tripId)}/${version}`;
}

export interface CoverDeps {
  store: CoverStore | null;
  fetchBlob(tripId: string, version: string): Promise<Blob>;
  createUrl(blob: Blob): string;
}

const realDeps: CoverDeps = {
  get store() { return coverStore(); },
  // Imported when a picture is actually needed: the client pulls in the whole auth stack, which a card that has no photo never needs.
  fetchBlob: async (tripId, version) => (await import('@/api/client')).getTripCoverBlob(tripId, version),
  createUrl: (blob) => URL.createObjectURL(blob),
};

/** One blob: URL per picture for the life of the page, so a list that shows it twice (banner and card) loads it once. */
const urls = new Map<string, Promise<string | null>>();

/**
 * A URL an <img> or a CSS background can show for this picture, or null when it cannot be had right now (offline and never
 * seen on this device, signed out, the owner removed it): the caller keeps the tint, never a broken-image icon.
 */
export function coverPhotoUrl(source: Extract<CoverSource, { kind: 'photo' }>, deps: CoverDeps = realDeps): Promise<string | null> {
  const key = coverKey(source.tripId, source.version);
  const known = urls.get(key);
  if (known) return known;
  const loading = (async () => {
    let blob: Blob | null = null;
    try { blob = (await deps.store?.match(key)) ?? null; } catch { blob = null; }
    if (!blob) {
      try {
        blob = await deps.fetchBlob(source.tripId, source.version);
      } catch {
        return null; // offline, 401, 404: the tint stays
      }
      // Kept for the next time, and for offline. A full disk or a private window just means no copy.
      try { await deps.store?.put(key, blob); } catch { /* not kept */ }
    }
    return deps.createUrl(blob);
  })();
  urls.set(key, loading);
  // A failure is not remembered: coming back online, the next render tries again.
  void loading.then((url) => { if (url === null) urls.delete(key); });
  return loading;
}

/** For tests and sign-out: drop the page's blob: URLs. */
export function forgetCoverUrls(): void {
  for (const pending of urls.values()) void pending.then((url) => { if (url) URL.revokeObjectURL(url); });
  urls.clear();
}

/**
 * Paint a cover on `el` (a card cover or a banner): the picture as its background once it is here, nothing before and
 * nothing when it cannot be had.
 */
export function paintCover(
  el: HTMLElement,
  source: CoverSource,
  opts: { imageClass: string; deps?: CoverDeps } = { imageClass: '' },
): void {
  const apply = (url: string): void => {
    if (opts.imageClass) el.classList.add(opts.imageClass);
    setStyle(el, 'background-image', `url("${url}")`);
  };
  if (source.kind === 'link') apply(source.url);
  else if (source.kind === 'photo') {
    void coverPhotoUrl(source, opts.deps).then((url) => { if (url) apply(url); });
  }
}

// ---------------------------------------------------------------------------
// The trip page header (trip.html): a band above the title
// ---------------------------------------------------------------------------

/** Identity of what the band shows, so a re-render with the same picture does not fetch or flicker. Null: no band. */
export function coverBandKey(source: CoverSource): string | null {
  if (source.kind === 'photo') return `photo:${source.tripId}:${source.version}`;
  if (source.kind === 'link') return `link:${source.url}`;
  return null;
}

/** The editor, opened on the cover card with "Choose a photo" focused (`#cover`, trip-edit app). */
export function coverEditHref(tripId: string | number): string {
  return `trip-edit.html?tripId=${encodeURIComponent(String(tripId))}#cover`;
}

/**
 * The cover of a trip opened through its public link: no sign-in and no device copy (a visitor's browser keeps the public
 * response in its HTTP cache for a day; the signed-in device cache is for the person's own trips). Rejects when the route
 * answers nothing (404 after "stop sharing", offline), so `coverPhotoUrl` gives null and the band is not shown.
 */
export function publicCoverDeps(slug: string, getBlob: (slug: string, version: string) => Promise<Blob | null>): CoverDeps {
  return {
    store: null,
    fetchBlob: async (_tripId, version) => {
      const blob = await getBlob(slug, version);
      if (!blob) throw new Error('public cover not available');
      return blob;
    },
    createUrl: (blob) => URL.createObjectURL(blob),
  };
}
