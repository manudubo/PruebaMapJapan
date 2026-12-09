/**
 * The in-trip "Today" card on trip.html (WP-09), shown while the trip is under way instead of the plain list:
 *
 *   Today in Kyoto
 *   Japan 21:40, 8 h ahead of you                      (the stop's country and zone, once known; refreshed each minute while visible)
 *   Up next / Stop 2 of 5 or 10:30 / name / notes
 *   [Directions] [Open in Maps] [Open in Apple Maps (iOS, macOS Safari)] [Done]
 *   the rest of the day: place links with "Next" / "Done" in words and Undo
 *
 * "Next" is the first place of today's day, in the day's order, that is not marked done: the data has no
 * "now", so none is invented. Done marks stay on this device (modules/todayNow.ts). All text goes through
 * textContent; nothing here reads the location or calls the server.
 */
import { t, intlLocale } from '@/i18n';
import type { ApiDestination, ApiTrip } from '@/types';
import { toIsoDate } from './dates';
import { placeLinks, type PlaceLinks } from './activityLinks';
import { prefersAppleMaps } from './mapsLink';
import { destinationPlaceName, destinationTimeZone, findTodayDay, loadDone, nextPlace, placeKey, saveDone } from './todayNow';
import { resolveStopZone, type StopZoneDeps } from './stopZone';
import { clockText, homeTimeZone, readClock, startMinuteTicker } from './tripClock';
import { announceToScreenReader } from './utils';
import type { TodayDraw, TodayExtras } from './todayExtras';

export interface TodayNowOptions {
  trip: ApiTrip;
  stop: ApiDestination;
  now?: () => Date;
  /** Offer the Apple Maps link (default: decided from the user agent). */
  appleMaps?: boolean;
  /** Called when the calendar day changed while the page stayed open (the card is then stale). */
  onNewDay?: () => void;
  /** The change queue's additions (WP-11): waiting changes in the list and a row of quick actions. Absent: the WP-09 card. */
  extras?: TodayExtras | undefined;
  /** How an unknown zone is looked up (a fake in the tests); default: the cache, then one small Open-Meteo request. */
  zoneDeps?: StopZoneDeps;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function link(href: string, className: string, text: string, label?: string): HTMLAnchorElement {
  const a = el('a', className, text);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener';
  if (label) a.setAttribute('aria-label', label);
  return a;
}

let seq = 0;

/**
 * Fill `host` (the `#today-section`) and keep its clock running. Returns the stop function; call it before
 * rendering something else into `host`.
 */
export function renderTodayNow(host: HTMLElement, options: TodayNowOptions): (() => void) & { refresh(extras?: TodayExtras): void } {
  const { trip, stop } = options;
  const now = options.now ?? ((): Date => new Date());
  const apple = options.appleMaps ?? prefersAppleMaps();
  const today = toIsoDate(now());
  const day = findTodayDay(stop, today);
  const activities = day?.activities ?? [];
  const dayKey = day?.dayKey ?? today;
  let zone = destinationTimeZone(stop, now());
  const place = destinationPlaceName(stop);
  // A zone not known locally is looked up once, lazily, after the card is on screen; each draw waits on the same answer.
  // No answer (offline, failure, unknown place): no clock line, never a wrong one.
  const zoneLookup: Promise<string | null> | null = zone ? null : resolveStopZone(stop, now(), options.zoneDeps);
  let drawSeq = 0;
  const titleId = `today-now-title-${++seq}`;
  let stopClock: (() => void) | null = null;
  // V4-07: the lines under "Up next" (relative time, travel estimate, weather) are a lazy chunk; `intelSeq` drops a late answer.
  let stopIntel: (() => void) | null = null;
  let intelSeq = 0;

  // What the last draw put on screen, so the queue's additions can be updated without replacing the whole card.
  let lastCard: HTMLElement | null = null;
  let lastList: HTMLElement | null = null;
  let lastDrawn: TodayDraw | null = null;
  let lastNotes = '';
  const waitingItem = (name: string, label: string): HTMLElement => {
    const li = el('li', 'today-place is-waiting');
    li.appendChild(el('span', 'today-place-name', name));
    li.appendChild(el('span', 'today-place-status', label));
    return li;
  };

  const draw = (focusAfter: boolean): void => {
    lastCard = lastList = null;
    lastDrawn = null;
    stopClock?.();
    stopClock = null;
    stopIntel?.();
    stopIntel = null;
    intelSeq += 1;
    const done = loadDone(trip.id);
    const next = nextPlace(dayKey, activities, done);
    const drawn: TodayDraw = { trip, stop, dayKey, dayLabel: day?.label ?? dayKey, today, activities, next: next ? { index: next.index, activity: next.activity } : null };
    const waiting = options.extras ? options.extras.overlay(drawn) : null;

    const card = el('div', 'today-card today-card--now');
    const title = el('h2', undefined, t('todayCard.today', { city: stop.city_name }));
    card.appendChild(title);

    const mountClock = (zoneName: string): void => {
      const line = el('p', 'today-clock');
      const timeEl = el('time');
      line.appendChild(timeEl);
      title.after(line);
      const home = homeTimeZone();
      stopClock?.();
      stopClock = startMinuteTicker(() => {
        const at = now();
        const reading = readClock(at, zoneName, home, intlLocale());
        if (reading) {
          timeEl.textContent = clockText(reading, place);
          timeEl.dateTime = at.toISOString();
        }
        if (toIsoDate(at) !== today) options.onNewDay?.();
      });
    };
    const mine = ++drawSeq;
    if (zone) mountClock(zone);
    else if (zoneLookup) {
      void zoneLookup.then((found) => {
        if (!found) return;
        zone = found;
        if (mine === drawSeq) mountClock(found);
      });
    }

    if (activities.length === 0) {
      card.appendChild(el('p', 'today-widget-line', t('todayCard.none')));
      host.replaceChildren(card);
      host.hidden = false;
      return;
    }

    const panel = el('section', 'today-now');
    panel.setAttribute('aria-labelledby', titleId);
    panel.tabIndex = -1;
    const doneCount = activities.filter((a, i) => done.has(placeKey(dayKey, i, a))).length;
    if (next) {
      const a = next.activity;
      const links: PlaceLinks = placeLinks(a, stop.city_name, apple);
      panel.appendChild(el('p', 'today-widget-eyebrow', t('todayNow.next')));
      const heading = el('h3', 'today-now-title', a.name);
      heading.id = titleId;
      panel.appendChild(heading);
      const meta = el('p', 'today-now-meta');
      if (a.time) {
        const timeEl = el('time', 'today-now-time', a.time);
        timeEl.dateTime = a.time;
        meta.appendChild(timeEl);
      } else {
        meta.append(t('todayNow.position', { n: next.index + 1, total: next.total }));
      }
      const extras: string[] = [];
      if (a.optional) extras.push(t('tripPage.option', { option: a.optional }));
      if (doneCount > 0) extras.push(t('todayNow.progress', { done: doneCount, total: next.total }));
      if (a.time && extras.length > 0) {
        // The time is the large figure of the card; what goes with it sits on its own line, without a dangling separator.
        meta.appendChild(el('span', 'today-now-extra', extras.join(' · ')));
      } else if (extras.length > 0) {
        meta.append(` · ${extras.join(' · ')}`);
      }
      panel.appendChild(meta);
      const waitingNote = waiting && a.id !== undefined ? waiting.notes[a.id] : undefined;
      if (waitingNote !== undefined) {
        panel.appendChild(el('p', 'today-now-notes', waitingNote));
        panel.appendChild(el('p', 'today-now-note', waiting!.waitingLabel));
      } else if (a.notes) panel.appendChild(el('p', 'today-now-notes', a.notes));

      const intelHost = el('div', 'today-now-intel');
      panel.appendChild(intelHost);
      const seq = intelSeq;
      void import('./intel/todayIntel').then((m) => {
        if (seq !== intelSeq) return;
        stopIntel = m.mountTodayIntel(intelHost, { stop, activities, nextIndex: next.index, now, zone });
      }, () => { /* the chunk did not load: the card is the WP-09 card */ });

      const actions = el('div', 'today-now-actions');
      actions.setAttribute('role', 'group');
      actions.setAttribute('aria-labelledby', titleId);
      if (links.directions) actions.appendChild(link(links.directions, 'btn btn-primary', t('todayNow.directions')));
      if (links.maps) actions.appendChild(link(links.maps, 'btn btn-secondary', t('todayNow.openMaps')));
      if (links.apple) actions.appendChild(link(links.apple, 'btn btn-secondary', t('todayNow.openAppleMaps')));
      const doneBtn = el('button', 'btn btn-secondary today-done', t('todayNow.done'));
      doneBtn.type = 'button';
      doneBtn.addEventListener('click', () => {
        done.add(placeKey(dayKey, next.index, a));
        saveDone(trip.id, done);
        announceToScreenReader(t('todayNow.markedDone', { name: a.name }));
        draw(true);
      });
      actions.appendChild(doneBtn);
      panel.appendChild(actions);
      panel.appendChild(el('p', 'today-now-note', t('todayNow.deviceOnly')));
    } else {
      const heading = el('h3', 'today-now-title', t('todayNow.allDone'));
      heading.id = titleId;
      panel.appendChild(heading);
      panel.appendChild(el('p', 'today-now-meta', t('todayNow.progress', { done: doneCount, total: activities.length })));
    }
    card.appendChild(panel);

    const list = el('ul', 'today-activities today-places');
    list.setAttribute('aria-label', t('todayNow.placesLabel'));
    activities.forEach((a, i) => {
      const key = placeKey(dayKey, i, a);
      const isDone = done.has(key);
      const li = el('li', `today-place${isDone ? ' is-done' : ''}`);
      const links = placeLinks(a, stop.city_name, false);
      const name = links.maps ? link(links.maps, 'today-place-link', a.name) : el('span', 'today-place-name', a.name);
      li.appendChild(name);
      if (a.time) {
        const timeEl = el('time', 'today-place-time', a.time);
        timeEl.dateTime = a.time;
        li.appendChild(timeEl);
      }
      if (isDone) li.appendChild(el('span', 'today-place-status', t('todayNow.statusDone')));
      else if (next && next.index === i) li.appendChild(el('span', 'today-place-status is-next', t('todayNow.statusNext')));
      if (isDone) {
        const undo = el('button', 'btn btn-secondary today-undo', t('todayNow.undo'));
        undo.type = 'button';
        undo.setAttribute('aria-label', t('todayNow.undoLabel', { name: a.name }));
        undo.addEventListener('click', () => {
          done.delete(key);
          saveDone(trip.id, done);
          announceToScreenReader(t('todayNow.markedUndone', { name: a.name }));
          draw(true);
        });
        li.appendChild(undo);
      }
      list.appendChild(li);
    });
    for (const place of waiting?.places ?? []) list.appendChild(waitingItem(place.name, waiting!.waitingLabel));
    card.appendChild(list);
    const extra = options.extras ? options.extras.render(drawn) : null;
    if (extra) card.appendChild(extra);
    lastCard = card;
    lastList = list;
    lastDrawn = drawn;
    lastNotes = JSON.stringify(waiting?.notes ?? {});

    host.replaceChildren(card);
    host.hidden = false;
    if (focusAfter) {
      // Keyboard and screen reader users stay at the same spot: the Done button of the new "next" place, or the card.
      (card.querySelector<HTMLElement>('.today-done') ?? panel).focus({ preventScroll: true });
    }
  };

  draw(false);
  const halt = (): void => {
    stopClock?.();
    stopClock = null;
    stopIntel?.();
    stopIntel = null;
    intelSeq += 1;
  };
  // The queue's additions changed (WP-11): update the waiting places and the quick actions in place. The card is replaced
  // only when a waiting note changes what the "up next" panel says; otherwise nothing the person is reading moves.
  const refresh = (next?: TodayExtras): void => {
    if (next) options.extras = next;
    const extras = options.extras;
    if (!extras || !lastCard || !lastList || !lastDrawn) return draw(false);
    const waiting = extras.overlay(lastDrawn);
    if (JSON.stringify(waiting.notes) !== lastNotes) return draw(false);
    lastCard.querySelectorAll('.cq-tools').forEach((n) => { n.remove(); });
    lastList.querySelectorAll('li.is-waiting').forEach((n) => { n.remove(); });
    for (const place of waiting.places) lastList.appendChild(waitingItem(place.name, waiting.waitingLabel));
    const extra = extras.render(lastDrawn);
    if (extra) lastCard.appendChild(extra);
  };
  return Object.assign(halt, { refresh });
}
