/**
 * Add a place with a default day (WP-13, docs/design/mobile-ux-v2/WP-13-add-place-default.md). A lazy chunk of the city view,
 * loaded only with the build switch on (VITE_FEATURE_ADD_DEFAULT, modules/addPlaceFlag.ts).
 *
 * What it adds to the add-place box of a city:
 *  - A confirmation row under the box once a place is added: what was added and where, with "Change day" (a list of the city's
 *    other days) and "Undo" (the place never existed: store.undoAdd also takes its unsent calls out of the save queue). The text
 *    is a role=status region, so it is read out; there is no second announcement.
 *  - "Paste a Google Maps link": one tap reads the clipboard (a tap is the user gesture the browser needs), and a link with
 *    coordinates is added at once. It never fetches a link: a short link (maps.app.goo.gl) says how to get the long one.
 *  - "Near me", only where the browser has geolocation: the reason is on screen before anything is asked, the reading is taken
 *    once after a tap (modules/changeQueue/geo.ts, the WP-11 helper), computed on the phone and never stored; it leaves only as
 *    the coordinates of the pin the person adds.
 *  - The stricter, wider reader of pasted links for the box (modules/googleMapsLink.ts).
 */
import '@/i18n/areas/addplace';
import '@/i18n/areas/queue';
import '@/styles/trip-edit-addplace.css';
import { t } from '@/i18n';
import { locateOnce, type GeoFailure } from '@/modules/changeQueue/geo';
import { looksLikeMapsLink, readGoogleMapsLink } from '@/modules/googleMapsLink';
import type { DayChip, EActivity } from './model';
import { pinnedPlaceName } from './model';
import type { PlaceSearch } from './placeSearch';
import type { EditorStore, StoreEvent } from './store';
import { h, icon, uid } from './ui/h';

export type AddHow = 'place' | 'near' | 'link';

export interface NewPlace {
  name: string;
  lat?: number;
  lng?: number;
  maps_url?: string | null;
}

export interface AddPlaceHost {
  store: EditorStore;
  /** The add box's search: the wider reader of pasted links goes here. */
  search: PlaceSearch;
  /** Right under the search box: the confirmation row. */
  rowSlot: HTMLElement;
  /** Beside "Drop a pin on the map": Near me, Paste a Google Maps link and their messages. */
  tools: HTMLElement;
  chips(): DayChip[];
  /** Show another day of this city (the add box follows it). */
  showDate(date: string): void;
  /** Add a place to the day in view; null when none could be added. */
  add(place: NewPlace, how: AddHow): EActivity | null;
  /** Put the cursor in the name of a place's row. */
  focusName(key: string): void;
}

export interface AddPlaceUi {
  /** A place was added to the day in view (by search, suggestion, link or location). */
  added(act: EActivity, how: AddHow): void;
  /** The store changed: the row is dropped when its place was edited or is gone. */
  onStoreEvent(event: StoreEvent): void;
  destroy(): void;
}

/** The row stays this long, and starts again whenever a finger or focus leaves it. */
export const ROW_MS = 15000;

const GEO_KEYS = {
  denied: 'queue.add.denied',
  unavailable: 'queue.add.unavailable',
  timeout: 'queue.add.timeout',
  unsupported: 'queue.add.unsupported',
} as const satisfies Record<GeoFailure, 'queue.add.denied' | 'queue.add.unavailable' | 'queue.add.timeout' | 'queue.add.unsupported'>;

export function mountAddPlace(host: AddPlaceHost): AddPlaceUi {
  const { store } = host;
  let destroyed = false;

  host.search.setLinkReader({
    is: looksLikeMapsLink,
    read: (text) => {
      const r = readGoogleMapsLink(text);
      return r.kind === 'point' ? { lat: r.lat, lng: r.lng, name: r.name, url: r.url } : r.kind === 'short' ? 'short' : null;
    },
    shortMessage: t('addplace.linkShort'),
  });

  // ---- the confirmation row ---------------------------------------------------------------------------------------
  const daysId = uid('added-days');
  const text = h('p', { class: 'te-added-text', tabIndex: -1, attrs: { role: 'status' } });
  const changeBtn = h('button', { type: 'button', class: 'btn btn-secondary te-added-btn', id: 'added-change', attrs: { 'aria-expanded': 'false', 'aria-controls': daysId } }, t('addplace.changeDay'));
  const undoBtn = h('button', { type: 'button', class: 'btn btn-secondary te-added-btn', id: 'added-undo' }, t('addplace.undo'));
  const actions = h('div', { class: 'te-added-actions', hidden: true }, changeBtn, undoBtn);
  const days = h('div', { class: 'te-added-days', id: daysId, hidden: true, attrs: { role: 'group', 'aria-label': t('addplace.pickDay') } });
  const row = h('div', { class: 'te-added', id: 'added-row' }, text, actions, days);
  host.rowSlot.replaceChildren(row);

  let current: { key: string; name: string } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let holding = false;

  const stopTimer = (): void => { if (timer) { clearTimeout(timer); timer = null; } };
  const armTimer = (): void => {
    stopTimer();
    if (holding || destroyed) return;
    timer = setTimeout(() => { timer = null; hide(); }, ROW_MS);
  };
  function hide(): void {
    stopTimer();
    current = null;
    text.textContent = '';
    actions.hidden = true;
    closeDays();
    row.classList.remove('is-on');
  }
  function show(message: string, withActions: boolean): void {
    text.textContent = message;
    actions.hidden = !withActions;
    changeBtn.hidden = !withActions || otherDays().length === 0;
    row.classList.add('is-on');
    armTimer();
  }
  function dayLabel(date: string): string {
    return host.chips().find((c) => c.date === date)?.label ?? date;
  }
  function whereIs(key: string): { date: string } | null {
    const loc = store.locate(key);
    return loc?.day ? { date: loc.day.date } : null;
  }
  function otherDays(): DayChip[] {
    const at = current ? whereIs(current.key)?.date : undefined;
    return host.chips().filter((c) => c.date && c.date !== at);
  }
  function closeDays(): void {
    days.hidden = true;
    days.replaceChildren();
    changeBtn.setAttribute('aria-expanded', 'false');
  }
  function openDays(): void {
    if (!current) return;
    const name = current.name;
    days.replaceChildren(...otherDays().map((c) => h('button', {
      type: 'button', class: 'btn btn-secondary te-added-day', attrs: { 'data-date': c.date, 'aria-label': t('addplace.dayOption', { name, day: c.label }) },
    }, c.label)));
    days.hidden = false;
    changeBtn.setAttribute('aria-expanded', 'true');
    days.querySelector<HTMLElement>('button')?.focus();
  }

  changeBtn.addEventListener('click', () => { if (days.hidden) openDays(); else closeDays(); });
  days.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-date]');
    const date = btn?.dataset['date'];
    if (!date || !current) return;
    const { key, name } = current;
    if (store.moveActivityToDate(key, date, undefined, { silent: true })) {
      closeDays();
      host.showDate(date);
      show(t('addplace.moved', { name, day: dayLabel(date) }), true);
      changeBtn.focus();
    }
  });
  days.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeDays(); changeBtn.focus(); }
  });
  undoBtn.addEventListener('click', () => {
    if (!current) return;
    const { key, name } = current;
    const gone = store.undoAdd(key);
    hide();
    if (gone) {
      text.textContent = t('addplace.removed', { name });
      row.classList.add('is-on');
      armTimer();
    }
    text.focus();
  });
  // The row waits while a finger or the focus is on it (like the Undo bar of a delete, WCAG 2.2.1).
  const hold = (v: boolean): void => { holding = v; if (v) stopTimer(); else if (row.classList.contains('is-on')) armTimer(); };
  row.addEventListener('focusin', () => hold(true));
  row.addEventListener('focusout', (e) => { if (!row.contains((e as FocusEvent).relatedTarget as Node | null)) hold(false); });
  row.addEventListener('pointerdown', () => hold(true));
  row.addEventListener('pointerup', () => { if (!row.contains(document.activeElement)) hold(false); });
  row.addEventListener('pointercancel', () => hold(false));

  // ---- Paste a Google Maps link / Near me ---------------------------------------------------------------------------
  const status = h('p', { class: 'form-hint te-add-status', attrs: { role: 'status' } });
  const say = (message: string): void => { status.textContent = message; status.hidden = message === ''; };
  status.hidden = true;

  const pasteBtn = h('button', { type: 'button', class: 'btn btn-secondary te-add-tool', id: 'paste-link' }, icon('copy', 16), t('addplace.pasteLink'));
  let pasting = false;
  pasteBtn.addEventListener('click', () => {
    if (pasting) return;
    say('');
    const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
    if (!clipboard || typeof clipboard.readText !== 'function') {
      say(t('addplace.linkBlocked'));
      host.search.reset();
      return;
    }
    pasting = true;
    pasteBtn.setAttribute('aria-busy', 'true');
    // The tap is the user gesture the browser asks for before it lets a page read the clipboard.
    clipboard.readText().then((value) => {
      const r = readGoogleMapsLink(value);
      if (r.kind === 'point') {
        const act = host.add({ name: r.name ?? pinnedPlaceName(), lat: r.lat, lng: r.lng, maps_url: r.url }, 'link');
        if (act && r.name === null) host.focusName(act._key);
      } else if (r.kind === 'short') {
        say(t('addplace.linkShort'));
      } else {
        say(looksLikeMapsLink(value) ? t('editor.pb.badLink') : t('addplace.linkEmpty'));
      }
    }, () => {
      say(t('addplace.linkBlocked'));
    }).finally(() => {
      pasting = false;
      pasteBtn.removeAttribute('aria-busy');
    });
  });

  const buttons: HTMLElement[] = [pasteBtn];
  let panel: HTMLElement | null = null;
  // Offered only where the browser has geolocation at all; nothing is read until the second tap (locateOnce, geo.ts).
  if (typeof navigator !== 'undefined' && navigator.geolocation) {
    const nearBtn = h('button', { type: 'button', class: 'btn btn-secondary te-add-tool', id: 'near-me', attrs: { 'aria-expanded': 'false', 'aria-controls': 'near-panel' } }, icon('nav', 16), t('addplace.nearMe'));
    const reason = h('p', { class: 'form-hint', id: 'near-reason' }, `${t('queue.add.reason')} ${t('queue.add.reason2')}`);
    const useBtn = h('button', { type: 'button', class: 'btn btn-secondary te-add-tool', id: 'near-use', attrs: { 'aria-describedby': 'near-reason' } }, t('queue.add.useLocation'));
    const cancelBtn = h('button', { type: 'button', class: 'btn btn-secondary te-add-tool', id: 'near-cancel' }, t('common.cancel'));
    const nearStatus = h('p', { class: 'form-hint', attrs: { role: 'status' } });
    const p = h('div', { class: 'te-near-panel', id: 'near-panel', hidden: true }, reason, h('div', { class: 'te-add-tools' }, useBtn, cancelBtn), nearStatus);
    panel = p;
    const closePanel = (): void => { p.hidden = true; nearBtn.setAttribute('aria-expanded', 'false'); nearStatus.textContent = ''; };
    nearBtn.addEventListener('click', () => {
      const open = p.hidden;
      p.hidden = !open;
      nearBtn.setAttribute('aria-expanded', String(open));
      if (open) useBtn.focus();
    });
    cancelBtn.addEventListener('click', () => { closePanel(); nearBtn.focus(); });
    let locating = false;
    useBtn.addEventListener('click', () => {
      if (locating) return;
      locating = true;
      useBtn.setAttribute('aria-busy', 'true');
      nearStatus.textContent = t('queue.add.locating');
      // The tap IS the user gesture the browser needs; the reason has been on screen since the panel opened.
      void locateOnce().then((r) => {
        locating = false;
        useBtn.removeAttribute('aria-busy');
        if (destroyed) return;
        if (!r.ok) { nearStatus.textContent = t(GEO_KEYS[r.reason]); return; }
        closePanel();
        const act = host.add({ name: pinnedPlaceName(), lat: r.lat, lng: r.lng }, 'near');
        if (act) host.focusName(act._key);
      });
    });
    buttons.unshift(nearBtn);
  }
  host.tools.append(...buttons, ...(panel ? [panel] : []), status);

  return {
    added(act, how) {
      const at = whereIs(act._key);
      if (!at) return;
      current = { key: act._key, name: act.name };
      closeDays();
      const day = dayLabel(at.date);
      show(how === 'near' ? t('addplace.addedNear', { day }) : t('addplace.added', { name: act.name, day }), true);
      say('');
    },
    onStoreEvent(event) {
      if (!current) return;
      if (event.kind === 'field' && event.key === current.key) { hide(); return; }
      if (event.kind === 'structure' && !store.locate(current.key)) hide();
    },
    destroy() {
      destroyed = true;
      stopTimer();
    },
  };
}
