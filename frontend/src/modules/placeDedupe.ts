/**
 * Duplicate geocoder rows. Nominatim often answers the same real place twice (a node and a way for one temple,
 * or a relation and its label point); the owner saw "Kinkaku-ji" listed two times. Two rows are the same place
 * when their short names match (case, accents and punctuation ignored) and they lie within DEDUPE_RADIUS_M of each
 * other. The first row, the one the geocoder ranked higher, is kept. The backend applies the same rule before it
 * caches (backend/src/routes/geocode.ts); this copy covers the demo build, which calls the geocoder directly.
 */

/** Rows closer than this with the same name are one place. */
export const DEDUPE_RADIUS_M = 150;
/** Rows with the same full label look identical in the list: one is enough within this distance (a city node and its municipality). */
export const SAME_LABEL_RADIUS_M = 50_000;

const EARTH_M = 6371008;

/** Name, lower case, without accents or punctuation, so "Kinkaku-ji" and "kinkakuji" are the same. */
export function dedupeKey(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

function metres(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLng = (bLng - aLng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_M * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** Keep the first of every group of same-name rows within the radius. Order is preserved. */
export function dedupePlaces<T extends { name: string; lat: number; lng: number; label?: string }>(rows: readonly T[], radiusM: number = DEDUPE_RADIUS_M): T[] {
  const kept: T[] = [];
  for (const r of rows) {
    const key = dedupeKey(r.name);
    const full = r.label ? dedupeKey(r.label) : '';
    const dup = key !== '' && kept.some((k) => {
      const d = metres(k.lat, k.lng, r.lat, r.lng);
      return (dedupeKey(k.name) === key && d <= radiusM) || (full !== '' && k.label !== undefined && dedupeKey(k.label) === full && d <= SAME_LABEL_RADIUS_M);
    });
    if (!dup) kept.push(r);
  }
  return kept;
}
