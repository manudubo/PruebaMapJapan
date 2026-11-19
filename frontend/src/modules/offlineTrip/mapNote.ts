/**
 * "Map not available offline" (WP-12, option A, the owner's decision): without a connection the trip page draws its
 * markers on a plain background (no tile request: tiles are never cached by this app, OSM's usage policy, and the
 * attribution stays visible) and says so, with "Open in Maps" buttons that hand each place to the phone's own maps app,
 * which can work offline if the person downloaded the area there (Google Maps), and "Open in Apple Maps" on iPhone and iPad.
 *
 * The note sits above the map, not on it. In a city the places are already listed with their own Maps links under the map,
 * so the note offers only the city itself; on the overview, where the city cards have no Maps link, it lists the cities.
 */
import '@/i18n/areas/savedTrip';
import '@/styles/offline-trip.css';
import { t } from '@/i18n';
import { appleMapsPlaceUrl, googleMapsPlaceUrl, prefersAppleMaps } from '@/modules/mapsLink';

export const OFFLINE_MAP_NOTE_CLASS = 'offline-map-note';

export interface OfflinePlace {
  /** Name used for the search. */
  name: string;
  /** Name shown in the list and read out (the second Tokyo stay is "Tokyo (return)"); defaults to `name`. */
  label?: string;
  country?: string;
  lat: number;
  lng: number;
}

/** Remove every offline note (a view is being left, or the connection is back). */
export function removeOfflineMapNotes(root: ParentNode = document): void {
  root.querySelectorAll(`.${OFFLINE_MAP_NOTE_CLASS}`).forEach((n) => n.remove());
}

function link(href: string | null, visible: string, label: string): HTMLAnchorElement | null {
  if (!href) return null;
  const a = document.createElement('a');
  a.className = 'btn btn-secondary';
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = visible; // the visible words come first in the accessible name (WCAG 2.5.3)
  a.setAttribute('aria-label', label);
  return a;
}

function buttons(place: OfflinePlace, apple: boolean): HTMLAnchorElement[] {
  const base = { name: place.name, country: place.country, lat: place.lat, lng: place.lng };
  const shown = place.label ?? place.name;
  return [
    link(googleMapsPlaceUrl(base), t('todayNow.openMaps'), t('savedTrip.map.open', { name: shown })),
    apple ? link(appleMapsPlaceUrl(base), t('todayNow.openAppleMaps'), t('savedTrip.map.openApple', { name: shown })) : null,
  ].filter((a): a is HTMLAnchorElement => a !== null);
}

/**
 * Put the note before `slot` (the map's container). `kind` 'overview' lists the places; 'city' offers the one place
 * (the city itself). Replaces a note that is already there.
 */
export function renderOfflineMapNote(slot: HTMLElement, kind: 'overview' | 'city', places: OfflinePlace[], apple: boolean = prefersAppleMaps()): HTMLElement {
  removeOfflineMapNotes(slot.parentElement ?? document);
  const note = document.createElement('section');
  note.className = OFFLINE_MAP_NOTE_CLASS;
  note.setAttribute('aria-labelledby', 'offline-map-title');
  const title = document.createElement('h3');
  title.id = 'offline-map-title';
  title.textContent = t('savedTrip.map.title');
  const body = document.createElement('p');
  body.textContent = t(kind === 'overview' ? 'savedTrip.map.bodyOverview' : 'savedTrip.map.body');
  note.append(title, body);

  if (kind === 'overview') {
    const list = document.createElement('ul');
    list.className = 'offline-map-places';
    for (const place of places) {
      const item = document.createElement('li');
      item.className = 'offline-map-place';
      const name = document.createElement('span');
      name.className = 'offline-map-place-name';
      name.textContent = place.label ?? place.name;
      item.append(name, ...buttons(place, apple));
      list.appendChild(item);
    }
    note.appendChild(list);
  } else if (places[0]) {
    const row = document.createElement('div');
    row.className = 'offline-map-actions';
    row.append(...buttons(places[0], apple));
    note.appendChild(row);
  }
  slot.before(note);
  return note;
}
