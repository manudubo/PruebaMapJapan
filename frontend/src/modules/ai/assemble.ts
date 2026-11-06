/**
 * Step 3 of the staged planner: put the route and the stops that were drafted back together and run the
 * SAME final validation as a one-request draft (validateDraft). Stops that were skipped or never
 * finished are left out; the trip's dates then span the stops that are in.
 *
 * Pure: no DOM, no network.
 */

import { t } from '@/i18n';
import { validateDraft, type DraftDay, type DraftHotel, type DraftResult, type DraftWarning, type DraftWindow } from './draft';
import type { Outline, OutlineStop } from './outline';

export interface DraftedStop {
  stop: OutlineStop;
  days: DraftDay[];
  hotel: DraftHotel | null;
  warnings: DraftWarning[];
}

export function assembleDraft(outline: Outline, drafted: readonly DraftedStop[], window: DraftWindow): DraftResult {
  if (drafted.length === 0) return { ok: false, errors: [t('ai.build.noDays')] };
  const all = drafted.length === outline.stops.length;
  const starts = drafted.map((d) => d.stop.start_date).sort();
  const ends = drafted.map((d) => d.stop.end_date).sort();
  const res = validateDraft(
    {
      name: outline.name,
      description: outline.description,
      countries: outline.countries,
      start_date: all ? window.start : starts[0],
      end_date: all ? window.end : ends[ends.length - 1],
      destinations: drafted.map((d) => ({
        city_name: d.stop.city_name,
        country: d.stop.country,
        start_date: d.stop.start_date,
        end_date: d.stop.end_date,
        lat: d.stop.lat,
        lng: d.stop.lng,
        hotel: d.hotel,
        days: d.days,
      })),
    },
    window,
  );
  if (!res.ok) return res;
  // Piece warnings carry the index the stop had inside its own one-stop check: re-point them at the final position.
  const moved = drafted.flatMap((d, i) =>
    d.warnings.map((w) => ({ path: w.path.replace(/^destinations\.0(?=\.|$)/, `destinations.${i}`), message: w.message })),
  );
  const seen = new Set(res.warnings.map((w) => `${w.path}|${w.message}`));
  return { ok: true, draft: res.draft, warnings: [...res.warnings, ...moved.filter((w) => !seen.has(`${w.path}|${w.message}`))] };
}
