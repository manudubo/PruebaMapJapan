/**
 * One-shot location for "Add a place here" (WP-11, decision 4 of docs/design/mobile-ux-v2/PLAN.md).
 *
 * The rules, pinned by tests/change-queue-geo.test.ts:
 *  - It runs only from a tap (the caller is a click handler), after the sheet has said why in words. Never on load, never
 *    from a timer, never in the background: nothing in this app follows the person's position.
 *  - One reading, no cache (`maximumAge: 0`): "used once to put a pin where you are".
 *  - The answer stays in this function's caller (the sheet); it is not stored, logged, put in a URL or sent as an event. It
 *    leaves the phone only as the coordinates of the place the person then chooses to add, like a pin dropped on the map.
 *  - Every failure is a word the sheet can say next to a way forward (add the place by name): denied, unavailable, timeout,
 *    unsupported.
 */
export type GeoFailure = 'denied' | 'unavailable' | 'timeout' | 'unsupported';

export type GeoResult =
  | { ok: true; lat: number; lng: number; accuracyM: number }
  | { ok: false; reason: GeoFailure };

export const GEO_TIMEOUT_MS = 12_000;

const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

export function locateOnce(geo: Pick<Geolocation, 'getCurrentPosition'> | undefined = typeof navigator === 'undefined' ? undefined : navigator.geolocation): Promise<GeoResult> {
  return new Promise<GeoResult>((resolve) => {
    if (!geo || typeof geo.getCurrentPosition !== 'function') {
      resolve({ ok: false, reason: 'unsupported' });
      return;
    }
    try {
      geo.getCurrentPosition(
        (position) => {
          const { latitude, longitude, accuracy } = position.coords;
          if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
            resolve({ ok: false, reason: 'unavailable' });
            return;
          }
          resolve({ ok: true, lat: round6(latitude), lng: round6(longitude), accuracyM: Math.max(1, Math.round(Number.isFinite(accuracy) ? accuracy : 0)) });
        },
        (error) => {
          // GeolocationPositionError: 1 permission denied, 2 position unavailable, 3 timeout.
          resolve({ ok: false, reason: error.code === 1 ? 'denied' : error.code === 3 ? 'timeout' : 'unavailable' });
        },
        { enableHighAccuracy: true, timeout: GEO_TIMEOUT_MS, maximumAge: 0 },
      );
    } catch {
      resolve({ ok: false, reason: 'unsupported' });
    }
  });
}
