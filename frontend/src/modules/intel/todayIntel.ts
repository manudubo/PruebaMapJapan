/**
 * The intelligence lines of the in-trip Today card (V4-07), under the "Up next" meta:
 *
 *   Scheduled in 25 minutes                                  (only when the next place has a time; refreshed each minute while visible)
 *   From Nishiki Market: about 1.2 km, around 20 min on foot. Estimate, straight line.   (only when both places have a location)
 *   Partly cloudy, 14° now                                   (only with a location and either the cache or the network)
 *
 * Everything is derived from data already on the page: no location is read from the device, no routing service is
 * called, and the weather uses the trip weather card's cache (no request when offline). A line that cannot be known is
 * simply not drawn. Text goes through textContent. A lazy chunk: todayNowCard loads it after the card is on screen.
 */
import { t, intlLocale } from '@/i18n';
import type { Activity, ApiDestination } from '@/types';
import { toCoords } from '../tripAdapter';
import { formatDifference, startMinuteTicker } from '../tripClock';
import { formatRelativeMinutes, minutesUntil } from './clock';
import { estimateTravel, formatKm } from './travel';
import { loadStopWeather, weatherLineText, type StopWeatherDeps } from './stopWeather';

export interface TodayIntelOptions {
  stop: ApiDestination;
  /** The day's places in order, and the index of the next one. */
  activities: readonly Activity[];
  nextIndex: number;
  now: () => Date;
  /** IANA zone of the stop when known (any country, modules/stopZone.ts); null reads the viewer's clock. */
  zone: string | null;
  weather?: StopWeatherDeps;
}

function line(className: string, text?: string): HTMLParagraphElement {
  const p = document.createElement('p');
  p.className = `today-now-intel-line ${className}`;
  if (text !== undefined) p.textContent = text;
  return p;
}

/** The travel sentence for the leg `from` -> `to`, or null when it cannot be measured. Pure apart from t(). */
export function travelText(from: Activity, to: Activity, intlTag: string): string | null {
  const a = toCoords(from.coords?.[0], from.coords?.[1]);
  const b = toCoords(to.coords?.[0], to.coords?.[1]);
  if (!a || !b) return null;
  const est = estimateTravel({ lat: a[0], lng: a[1] }, { lat: b[0], lng: b[1] });
  if (!est) return null;
  const distance = formatKm(est.km, intlTag);
  return t(est.mode === 'walk' ? 'todayIntel.travelWalk' : 'todayIntel.travelTransit', { from: from.name, distance, time: formatDifference(est.minutes) });
}

/** Fill `host` and keep the relative time running; returns the stop function. */
export function mountTodayIntel(host: HTMLElement, o: TodayIntelOptions): () => void {
  const tag = intlLocale();
  const next = o.activities[o.nextIndex];
  let stopTicker: (() => void) | null = null;
  let alive = true;
  if (!next) return () => {};

  if (next.time) {
    const rel = line('today-now-rel');
    const paint = (): void => {
      const mins = minutesUntil(next.time, o.now(), o.zone);
      if (mins === null) { rel.hidden = true; return; }
      rel.hidden = false;
      rel.textContent = t('todayIntel.scheduled', { when: formatRelativeMinutes(mins, tag) });
    };
    paint();
    host.appendChild(rel);
    stopTicker = startMinuteTicker(paint); // a hidden tab runs no timer
  }

  const prev = o.nextIndex > 0 ? o.activities[o.nextIndex - 1] : undefined;
  const travel = prev ? travelText(prev, next, tag) : null;
  if (travel) host.appendChild(line('today-now-travel', travel));

  if (toCoords(o.stop.lat, o.stop.lng)) {
    // A static placeholder of one line's height until the weather is known, so the card does not jump; removed when there is none.
    const wx = line('today-now-weather is-pending');
    wx.setAttribute('aria-hidden', 'true');
    host.appendChild(wx);
    void loadStopWeather({ lat: o.stop.lat, lng: o.stop.lng, start: o.stop.start_date, end: o.stop.end_date }, o.now(), o.weather).then((w) => {
      if (!alive) return;
      if (!w) { wx.remove(); return; }
      wx.classList.remove('is-pending');
      wx.removeAttribute('aria-hidden');
      wx.textContent = weatherLineText(w);
    });
  }

  return () => {
    alive = false;
    stopTicker?.();
    stopTicker = null;
  };
}
