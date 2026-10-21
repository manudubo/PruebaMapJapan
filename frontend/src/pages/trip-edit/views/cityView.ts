/**
 * Step 2, part 2 — one city: its dates, the day chips, the places of the
 * selected day (add by search, by pasted link or by dropping a pin; drag to
 * order; flag alternatives and general areas) and the hotel.
 */

import { toCoords } from '@/modules/tripAdapter';
import {
  cleanText, dayChips, dayColor, DAY_COLORS, DAY_COLOR_NAMES, isValid, validateDestinationFields, placeNameFromMapsUrl, validateHttpUrl,
  LIMITS, type DayChip, type EDest,
} from '../model';
import { markerLabels } from '../previewModel';
import { field } from '../ui/fields';
import { h, icon, announce, append } from '../ui/h';
import { createPlaceBox } from '../ui/placeBox';
import { isCoarsePointer, pickHintText } from '../ui/pickHint';
import { reconcile, byKey } from '../ui/reconcile';
import { makeSortable } from '../ui/sortable';
import { buildActivityRow, updateActivityRow } from './activityRow';
import type { MountedView, ViewCtx } from './types';
import { countriesToCodes, searchNominatim } from '@/modules/geocoder';
import { PlaceSearch } from '../placeSearch';

// ---------------------------------------------------------------------------
// Helpers (no DOM, no network)
// ---------------------------------------------------------------------------

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * True when [aStart, aEnd] and [bStart, bEnd] overlap (sharing exactly one
 * transition day — last of A = first of B — is allowed, not an overlap).
 */
function datesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export function mountCityView(ctx: ViewCtx, destKey: string, initialDate: string | null): MountedView {
  const { store } = ctx;
  let dest: EDest | undefined = store.dest(destKey);

  if (!dest) {
    const gone = h('div', { class: 'te-view' }, h('p', { class: 'te-empty', text: 'This destination is no longer in the trip.' }),
      h('button', { type: 'button', class: 'btn btn-secondary', on: { click: () => ctx.go({ step: 'route' }) } }, 'Back to destinations'));
    return { el: gone, update() {}, destroy() {} };
  }

  const initialChips = dayChips(dest);
  let date: string | null = initialDate && initialChips.some((c) => c.date === initialDate)
    ? initialDate
    : (initialChips.find((c) => c.activityCount > 0) ?? initialChips[0])?.date ?? null;

  // ---- header + details ---------------------------------------------------------
  const back = h('button', { type: 'button', class: 'te-back-btn', id: 'city-back', on: { click: () => { ctx.pickOnMap(null); ctx.go({ step: 'route' }); } } }, icon('back', 18), 'All destinations');
  const title = h('h2', { class: 'te-h2 te-city-title', id: 'city-title' });
  const subtitle = h('p', { class: 'te-city-sub', id: 'city-subtitle' });

  const cityInput = h('input', { type: 'text', id: 'dest-city', maxLength: LIMITS.city, autocomplete: 'off' });
  const countryInput = h('input', { type: 'text', id: 'dest-country', maxLength: LIMITS.country, autocomplete: 'off' });
  const zoomInput = h('input', { type: 'range', id: 'dest-zoom', min: '1', max: '19', step: '1' });
  const zoomOut = h('output', { class: 'te-zoom-out', htmlFor: 'dest-zoom' });
  const fCity = field('City', cityInput);
  const fCountry = field('Country', countryInput);
  const moveCity = createPlaceBox({
    label: 'Move the city pin', placeholder: 'Search to relocate this city on the map', search: ctx.createSearch(), inputId: 'dest-relocate',
    onPlace: (p) => { store.patchDestination(destKey, { lat: p.lat, lng: p.lng }, true); announce('City location updated'); },
    onLink: (pt) => { store.patchDestination(destKey, { lat: pt.lat, lng: pt.lng }, true); announce('City location updated'); },
  });
  const cityDetails = h('details', { class: 'te-more', id: 'city-details' },
    h('summary', { text: 'City details' }),
    h('div', { class: 'form-row' }, fCity.el, fCountry.el),
    h('div', { class: 'form-group' }, h('label', { htmlFor: 'dest-zoom', text: 'Map zoom' }), h('div', { class: 'range-row' }, zoomInput, zoomOut),
      h('p', { class: 'form-hint', text: 'Lower shows a wider region, higher shows streets. Big cities: 11–12; small towns: 13–14.' })),
    moveCity.el,
  );

  const startInput = h('input', { type: 'date', id: 'dest-start' });
  const endInput = h('input', { type: 'date', id: 'dest-end' });
  const fStart = field('Arrival', startInput, { className: 'te-date' });
  const fEnd = field('Departure', endInput, { className: 'te-date' });
  const datesRow = h('div', { class: 'form-row te-dates' }, fStart.el, fEnd.el);

  // ---- days ------------------------------------------------------------------------
  const chipsHost = h('div', { class: 'day-selector te-days', id: 'day-chips', attrs: { role: 'tablist', 'aria-label': 'Days in this city' } });
  const noDates = h('p', { class: 'te-empty te-empty--inline', id: 'no-dates', hidden: true, text: 'Set your arrival and departure above to plan day by day.' });
  const dayTitle = h('h3', { class: 'te-day-title', id: 'day-title' });
  const dayLabelInput = h('input', { type: 'text', id: 'day-label', maxLength: 255, placeholder: 'e.g. Temples and tea' });
  const fDayLabel = field('Day title (optional)', dayLabelInput);
  // The day's colour: its numbered markers on the map, the dot of its chip and its group in the list.
  // The demo hand-picks a colour per day; the default is the palette position, this lets the user match it.
  const colorRadios = DAY_COLORS.map((hex, i) => h('input', {
    type: 'radio', name: 'day-color', value: hex, class: 'te-swatch', title: DAY_COLOR_NAMES[i],
    attrs: { 'aria-label': DAY_COLOR_NAMES[i] }, style: `--swatch:${hex}`,
  }));
  const colorGroup = h('fieldset', { class: 'te-day-colors', id: 'day-color' },
    h('legend', { text: 'Day colour' }), h('div', { class: 'te-swatches' }, ...colorRadios));
  const dayOptions = h('details', { class: 'te-more', id: 'day-options', hidden: true }, h('summary', { text: 'Day options' }), fDayLabel.el, colorGroup);
  const list = h('ul', { class: 'te-acts', id: 'activity-list', attrs: { 'aria-label': 'Places for this day, in order' } });
  const emptyDay = h('div', { class: 'te-empty', id: 'activities-empty' },
    h('h3', { text: 'Nothing planned for this day yet' }),
    h('p', { text: 'Search for a place below, paste a Google Maps link, or drop a pin on the map. Each one gets a numbered marker in the day’s colour.' }));

  // F4: scoped place search with viewbox + countrycodes (F3)
  const actSearch = new PlaceSearch({
    search: async (q) => {
      const cityLat = Number(dest?.lat ?? 0);
      const cityLng = Number(dest?.lng ?? 0);
      const viewbox = cityLat !== 0 || cityLng !== 0
        ? `${cityLng - 1.5},${cityLat - 1.5},${cityLng + 1.5},${cityLat + 1.5}`
        : undefined;
      const countrycodes = countriesToCodes(
        store.trip.destinations.map((d) => d.country).filter(Boolean),
      );
      const results = await searchNominatim(q, { countrycodes: countrycodes || undefined, viewbox });
      // F4: annotate results far from city center with distance label
      if (cityLat !== 0 || cityLng !== 0) {
        return results.map((r) => {
          const km = haversineKm(cityLat, cityLng, parseFloat(r.lat), parseFloat(r.lon));
          if (km > 30) {
            return { ...r, display_name: `${r.display_name} · ${Math.round(km)} km from ${dest?.city_name ?? 'city'}` };
          }
          return r;
        });
      }
      return results;
    },
  });

  // F6: place-info preview panel
  const placeInfoPanel = h('div', { class: 'te-place-info', hidden: true, attrs: { 'aria-live': 'polite' } });

  const addBox = createPlaceBox({
    label: 'Add a place', placeholder: 'Search a temple, restaurant, station…', search: actSearch, inputId: 'act-search',
    onPlace: (p) => {
      addPlace({ name: p.name, lat: p.lat, lng: p.lng });
      // F6: fire place-info in parallel (fail silently)
      void loadPlaceInfo(p.name, p.lat, p.lng);
    },
    onLink: (pt, url) => addPlace({ name: placeNameFromMapsUrl(url), lat: pt.lat, lng: pt.lng, maps_url: validateHttpUrl(url) ? null : url }),
    onFreeText: (t) => addPlace({ name: cleanText(t).slice(0, LIMITS.activityName) }),
    freeTextLabel: (t) => `Add “${t}” without a map location`,
  });
  const pickBtn = h('button', { type: 'button', class: 'btn btn-secondary te-pick', id: 'pick-pin', attrs: { 'aria-pressed': 'false' } }, icon('pin', 16), 'Drop a pin on the map');
  const pickHintMsg = h('span', { id: 'pick-hint-text' });
  const pickHintCancel = h('button', { type: 'button', class: 'btn btn-secondary te-pick-cancel', id: 'pick-hint-cancel', hidden: true, on: { click: () => { ctx.pickOnMap(null); syncPick(); pickBtn.focus(); } } }, 'Cancel');
  const pickHint = h('p', { class: 'te-pick-hint form-hint', id: 'pick-hint', hidden: true, attrs: { role: 'status' } }, pickHintMsg, pickHintCancel);
  const composer = h('div', { class: 'te-composer', id: 'composer' }, addBox.el, placeInfoPanel, h('div', { class: 'te-composer-or' }, h('span', { text: 'or' })), pickBtn, pickHint);

  // ---- hotel ----------------------------------------------------------------------------
  const hotelHost = h('section', { class: 'te-hotel', id: 'hotel-section', attrs: { 'aria-labelledby': 'hotel-title' } });

  // ---- suggestions (F5) ---------------------------------------------------------------
  const suggestionsSection = h('div', { class: 'te-suggestions', hidden: true });

  const dayPanel = h('section', { class: 'te-day-panel', id: 'day-panel', attrs: { role: 'tabpanel', 'aria-labelledby': 'day-title' } }, dayTitle, dayOptions, emptyDay, list, composer);

  const el = h('div', { class: 'te-view te-city' },
    back,
    h('header', { class: 'te-city-head' }, title, subtitle),
    datesRow,
    cityDetails,
    chipsHost,
    noDates,
    dayPanel,
    suggestionsSection,
    hotelHost,
  );

  // ---- behaviour ---------------------------------------------------------------------------
  function curChips(): DayChip[] { return dest ? dayChips(dest) : []; }
  function chipOf(d: string | null): DayChip | undefined { return curChips().find((c) => c.date === d); }

  function selectDate(next: string | null): void {
    date = next;
    ctx.go({ step: 'city', destKey, date });
    render();
  }

  function addPlace(a: { name: string; lat?: number; lng?: number; maps_url?: string | null }): void {
    if (!date) return;
    const act = store.addActivity(destKey, date, { name: a.name, lat: a.lat ?? null, lng: a.lng ?? null, maps_url: a.maps_url ?? null });
    if (!act) return;
    announce(`Added ${a.name} to ${chipOf(date)?.label ?? 'this day'}`);
    requestAnimationFrame(() => {
      const row = byKey(list, act._key);
      row?.scrollIntoView?.({ block: 'nearest' });
      row?.classList.add('is-new');
      window.setTimeout(() => row?.classList.remove('is-new'), 1200);
    });
    addBox.focus();
  }

  // F6: fetch place info and render preview panel
  async function loadPlaceInfo(name: string, lat: number, lng: number): Promise<void> {
    placeInfoPanel.hidden = true;
    try {
      const [{ apiUrl }, { getToken }] = await Promise.all([import('@/api/client'), import('@/auth/keycloak')]);
      const token = await getToken();
      const url = apiUrl(`/place-info?name=${encodeURIComponent(name)}&lat=${lat}&lng=${lng}`);
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) return;
      const data = await res.json() as { thumbnail?: string | null; description?: string; wikiUrl?: string | null } | null;
      if (!data || (!data.description && !data.thumbnail)) return;
      placeInfoPanel.replaceChildren();
      const details = h('details', { class: 'te-place-info-inner' },
        h('summary', { text: name }),
        data.thumbnail ? h('img', { class: 'te-place-info-img', src: data.thumbnail, alt: name }) : null,
        data.description ? h('p', { class: 'te-place-info-desc', text: data.description.split(/\.\s/)[0] ?? data.description }) : null,
        data.wikiUrl?.startsWith('https://') ? h('a', { class: 'te-place-info-link', href: data.wikiUrl, target: '_blank', rel: 'noopener noreferrer', text: 'View on Wikipedia' }) : null,
      );
      placeInfoPanel.appendChild(details);
      placeInfoPanel.hidden = false;
    } catch { /* fail silently */ }
  }

  // F5: load suggestions from backend
  async function loadSuggestions(): Promise<void> {
    if (!dest) return;
    suggestionsSection.hidden = true;
    try {
      const [{ apiUrl }, { getToken }] = await Promise.all([import('@/api/client'), import('@/auth/keycloak')]);
      const token = await getToken();
      const lat = Number(dest.lat ?? 0);
      const lng = Number(dest.lng ?? 0);
      const city = encodeURIComponent(dest.city_name);
      const url = apiUrl(`/suggestions?lat=${lat}&lng=${lng}&city=${city}`);
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) return;
      const data = await res.json() as Array<{ name: string; lat?: number; lng?: number; description?: string; imageUrl?: string | null }> | null;
      if (!Array.isArray(data) || data.length === 0) return;
      const items = data.slice(0, 3);
      const listEl = h('div', { class: 'te-suggestions-list' });
      for (const item of items) {
        const addBtn = h('button', { type: 'button', class: 'btn btn-sm te-suggestion-add', text: '+ Add' });
        addBtn.addEventListener('click', () => {
          addPlace({ name: item.name, lat: item.lat, lng: item.lng });
          void loadSuggestions();
        });
        // No picture: no <img> (an empty one shows its alt text in a grey box); a broken one is dropped.
        let img: HTMLImageElement | null = null;
        if (item.imageUrl) {
          img = h('img', { class: 'te-suggestion-img', alt: '' }) as HTMLImageElement;
          img.addEventListener('error', () => img?.remove());
          img.src = item.imageUrl;
        }
        const card = h('div', { class: 'te-suggestion-card' },
          img,
          h('div', { class: 'te-suggestion-body' },
            h('strong', { class: 'te-suggestion-name', text: item.name }),
            h('p', { class: 'te-suggestion-desc', text: item.description ?? '' }),
            addBtn,
          ),
        );
        listEl.appendChild(card);
      }
      suggestionsSection.replaceChildren(h('h3', { class: 'te-suggestions-title', text: 'Suggested places' }), listEl);
      suggestionsSection.hidden = false;
    } catch { /* fail silently */ }
  }

  function onPin(lat: number, lng: number): void {
    ctx.pickOnMap(null);
    syncPick();
    if (!date) return;
    const act = store.addActivity(destKey, date, { name: 'Pinned place', lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 });
    if (!act) return;
    announce('Pin dropped. Name this place.');
    requestAnimationFrame(() => {
      const row = byKey(list, act._key);
      const input = row?.querySelector<HTMLInputElement>('[data-role="name"]');
      row?.scrollIntoView?.({ block: 'nearest' });
      input?.focus();
      input?.select();
    });
  }

  function syncPick(): void {
    const on = ctx.isPicking();
    pickBtn.setAttribute('aria-pressed', String(on));
    pickBtn.classList.toggle('is-on', on);
    pickHint.hidden = !on;
    if (on) {
      const coarse = isCoarsePointer();
      pickHintMsg.textContent = pickHintText(coarse);
      pickHintCancel.hidden = !coarse;
    }
  }
  pickBtn.addEventListener('click', () => {
    if (ctx.isPicking()) ctx.pickOnMap(null);
    else ctx.pickOnMap(onPin);
    syncPick();
  });
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && ctx.isPicking()) { ctx.pickOnMap(null); syncPick(); }
  };
  document.addEventListener('keydown', onKey);

  // dates + details inputs
  const readDest = (): { city_name: string; country: string; start_date: string | null; end_date: string | null } => ({
    city_name: cleanText(cityInput.value).trim(),
    country: cleanText(countryInput.value).trim(),
    start_date: startInput.value || null,
    end_date: endInput.value || null,
  });
  const onDestInput = (): void => {
    const v = readDest();
    const errors = validateDestinationFields(v);
    fCity.setError(errors.city_name ?? null);
    fCountry.setError(errors.country ?? null);
    endInput.min = startInput.value;
    startInput.max = endInput.value;

    // B3: overlap validation against sibling destinations
    if (!errors.start_date && !errors.end_date && v.start_date && v.end_date) {
      const siblings = store.trip.destinations.filter((d) => d._key !== destKey);
      for (const sib of siblings) {
        if (sib.start_date && sib.end_date && datesOverlap(v.start_date, v.end_date, sib.start_date, sib.end_date)) {
          const overlapMsg = `Overlaps with ${sib.city_name}.`;
          errors.start_date = overlapMsg;
          errors.end_date = overlapMsg;
          break;
        }
      }
    }

    fStart.setError(errors.start_date ?? null);
    fEnd.setError(errors.end_date ?? null);
    if (!isValid(errors)) return;
    store.patchDestination(destKey, { city_name: v.city_name, country: v.country, start_date: v.start_date, end_date: v.end_date });
  };
  for (const input of [cityInput, countryInput, startInput, endInput]) input.addEventListener('input', onDestInput);
  for (const input of [cityInput, countryInput]) {
    input.addEventListener('blur', () => {
      if (dest && !input.value.trim()) { cityInput.value = dest.city_name; countryInput.value = dest.country; onDestInput(); }
    });
  }
  zoomInput.addEventListener('input', () => {
    zoomOut.value = zoomInput.value;
    store.patchDestination(destKey, { zoom_level: Number(zoomInput.value) });
  });
  colorGroup.addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement;
    const d = date ? dest?.days.find((x) => x.date === date) : undefined;
    if (d && input.checked) {
      store.patchDay(d._key, { color_hex: input.value });
      announce(`Day colour set to ${DAY_COLOR_NAMES[DAY_COLORS.indexOf(input.value)] ?? input.value}`);
    }
  });
  dayLabelInput.addEventListener('input', () => {
    const d = date ? dest?.days.find((x) => x.date === date) : undefined;
    if (d) store.patchDay(d._key, { label: cleanText(dayLabelInput.value).trim() || null });
  });

  chipsHost.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-date]');
    if (btn?.dataset['date']) selectDate(btn.dataset['date']);
  });
  chipsHost.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const chips = curChips();
    const i = chips.findIndex((c) => c.date === date);
    if (i < 0) return;
    const to = e.key === 'ArrowRight' ? Math.min(chips.length - 1, i + 1) : Math.max(0, i - 1);
    e.preventDefault();
    selectDate(chips[to]!.date);
    requestAnimationFrame(() => byKey(chipsHost, chips[to]!.date)?.focus());
  });

  const stopSort = makeSortable(list, {
    handle: '[data-role="grip"]',
    onMove: (from, to) => {
      const day = date ? dest?.days.find((d) => d.date === date) : undefined;
      const act = day?.activities[from];
      if (!act) return;
      store.moveActivity(act._key, to);
      announce(`${act.name} moved to position ${to + 1} of ${day!.activities.length}`);
      requestAnimationFrame(() => byKey(list, act._key)?.querySelector<HTMLElement>('[data-role="grip"]')?.focus());
    },
  });

  // ---- hotel section ---------------------------------------------------------------------------
  let hotelKey: string | null | undefined;
  function renderHotel(): void {
    if (!dest) return;
    const hotel = dest.hotel ?? null;
    const key = hotel?._key ?? null;
    if (key === hotelKey && hotelHost.childElementCount > 0) {
      const input = hotelHost.querySelector<HTMLInputElement>('#hotel-name');
      if (input && hotel && document.activeElement !== input) input.value = hotel.name;
      return;
    }
    hotelKey = key;
    hotelHost.replaceChildren(h('h3', { class: 'te-h3', id: 'hotel-title', text: 'Hotel' }));
    if (hotel) {
      const nameInput = h('input', { type: 'text', id: 'hotel-name', maxLength: LIMITS.hotelName, value: hotel.name, attrs: { 'aria-label': 'Hotel name' } });
      nameInput.addEventListener('change', () => {
        const v = cleanText(nameInput.value).trim();
        if (!v) { nameInput.value = hotel.name; return; }
        store.setHotel(destKey, { name: v, lat: toCoords(hotel.lat, hotel.lng)?.[0] ?? null, lng: toCoords(hotel.lat, hotel.lng)?.[1] ?? null });
      });
      const where = toCoords(hotel.lat, hotel.lng);
      append(hotelHost, [h('div', { class: 'hotel-info te-hotel-card' },
        h('div', { class: 'marker', text: 'H' }),
        nameInput,
        h('button', { type: 'button', class: 'btn btn-danger btn-small', id: 'hotel-remove', on: { click: () => { store.removeHotel(destKey); announce('Hotel removed. Undo is available.'); } } }, 'Remove'),
      ), where ? null : h('p', { class: 'form-hint', text: 'This hotel has no map location. Search again to pin it.' })]);
    } else {
      const box = createPlaceBox({
        label: 'Where are you staying?', placeholder: 'Search your hotel', search: ctx.createSearch(), inputId: 'hotel-search',
        hint: 'Shown as the orange H on the map. Optional.',
        onPlace: (p) => { store.setHotel(destKey, { name: p.name, lat: p.lat, lng: p.lng }); announce(`Hotel set to ${p.name}`); },
        onLink: (pt, url) => store.setHotel(destKey, { name: placeNameFromMapsUrl(url, 'Hotel'), lat: pt.lat, lng: pt.lng }),
        onFreeText: (t) => store.setHotel(destKey, { name: cleanText(t).slice(0, LIMITS.hotelName), lat: null, lng: null }),
        freeTextLabel: (t) => `Use “${t}” without a map location`,
      });
      hotelHost.append(box.el);
    }
  }

  // ---- render ---------------------------------------------------------------------------------------
  function render(): void {
    dest = store.dest(destKey);
    if (!dest) { ctx.go({ step: 'route' }); return; }
    const d = dest;

    title.textContent = d.city_name;
    subtitle.textContent = d.country;
    const active = document.activeElement;
    if (active !== cityInput) cityInput.value = d.city_name;
    if (active !== countryInput) countryInput.value = d.country;
    if (active !== startInput) startInput.value = d.start_date ?? '';
    if (active !== endInput) endInput.value = d.end_date ?? '';
    endInput.min = startInput.value;
    startInput.max = endInput.value;
    zoomInput.value = String(d.zoom_level ?? 12);
    zoomOut.value = zoomInput.value;

    const chips = dayChips(d);
    if (date && !chips.some((c) => c.date === date)) date = chips.find((c) => c.activityCount > 0)?.date ?? chips[0]?.date ?? null;
    if (!date && chips.length > 0) date = chips[0]!.date;
    const hasChips = chips.length > 0;
    chipsHost.hidden = !hasChips;
    noDates.hidden = hasChips;
    dayPanel.hidden = !hasChips;

    reconcile(chipsHost, chips, (c) => c.date, (c) => h('button', { type: 'button', class: 'day-btn te-day', attrs: { role: 'tab', 'data-date': c.date } }));
    chips.forEach((c) => {
      const btn = byKey(chipsHost, c.date);
      if (!btn) return;
      const on = c.date === date;
      btn.replaceChildren();
      append(btn, [
        h('span', { class: 'te-day-dot', attrs: { 'aria-hidden': 'true' } }),
        h('span', { class: 'te-day-text', text: c.label }),
        c.activityCount > 0 ? h('span', { class: 'te-day-count', text: String(c.activityCount), attrs: { 'aria-label': `${c.activityCount} place${c.activityCount === 1 ? '' : 's'}` } }) : null,
      ]);
      (btn.querySelector('.te-day-dot') as HTMLElement).style.setProperty('background', c.color);
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', String(on));
      btn.tabIndex = on ? 0 : -1;
      btn.title = c.outOfRange ? `${c.label} (outside this city's dates)` : c.label;
    });

    const chip = chips.find((c) => c.date === date);
    dayTitle.textContent = chip ? `${chip.label} · Day ${chip.number}` : '';
    const day = date ? d.days.find((x) => x.date === date) : undefined;
    const acts = day?.activities ?? [];
    emptyDay.hidden = acts.length > 0;
    list.hidden = acts.length === 0;
    dayOptions.hidden = !day;
    if (day && document.activeElement !== dayLabelInput) dayLabelInput.value = day.label ?? '';
    for (const r of colorRadios) r.checked = !!chip && r.value.toLowerCase() === chip.color.toLowerCase();

    const labels = markerLabels(acts);
    reconcile(list, acts, (a) => a._key, (a) => buildActivityRow(ctx, a._key));
    acts.forEach((a, i) => {
      const li = byKey(list, a._key);
      if (li) updateActivityRow(li, { act: a, index: i, count: acts.length, label: labels[i]!, color: chip?.color ?? dayColor(0) });
    });

    const label = chip ? `Add a place to ${chip.label}` : 'Add a place';
    addBox.el.querySelector('label')!.textContent = label;
    syncPick();
    renderHotel();
  }

  render();
  void loadSuggestions();

  return {
    el,
    update(event) { if (event.kind !== 'trip') render(); },
    setDate(next) {
      if (next === date) return;
      date = next;
      render();
    },
    destroy() {
      stopSort();
      document.removeEventListener('keydown', onKey);
      ctx.pickOnMap(null);
    },
  };
}
