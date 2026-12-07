/**
 * Day hints and "Sort by proximity" in the day's options (V4-07). A lazy chunk: cityView loads it when the shown day
 * has two places or more. Everything it says comes from pure functions (modules/intel): it proposes in context, says why,
 * never blocks and never edits on its own.
 *
 *  - hints (too many places, too many hours, a long transfer): each with the reason in a line of its own and a 44 px
 *    Dismiss; a dismissed hint stays dismissed on this device (one localStorage key per trip, removed at sign-out);
 *  - "Sort by proximity": a nearest-neighbour order shown as a before/after list with the distance each way; Apply moves
 *    the places with the same call the keyboard reorder makes (`store.moveActivity`) and offers the editor's Undo bar,
 *    which puts the day back in one step; Cancel closes the preview and changes nothing.
 * Changes in the list of hints are spoken politely (a polite live region plus the editor's announcer).
 */

import '@/i18n/areas/hints';
import { plural, t as tr, intlLocale } from '@/i18n';
import { analyzeDay, DAY_LIMITS, type DayHint, type DayStop } from '@/modules/intel/dayHints';
import { movesToOrder, proposeProximityOrder, type ProximityProposal } from '@/modules/intel/proximity';
import { formatKm, type MaybePoint } from '@/modules/intel/travel';
import { announce, h } from '../ui/h';
import type { EditorStore } from '../store';

export interface DayHintsHost {
  store: EditorStore;
  /** Where the hints are drawn (inside the day options) and the line on the options toggle that counts them. */
  el: HTMLElement;
  summary: HTMLElement;
  /** The shown day, read from the store each time: its key, its places in order, the hotel as the start. */
  read(): { dayKey: string; stops: DayStop[]; hotel: MaybePoint } | null;
}

export interface DayHintsView {
  update(): void;
  destroy(): void;
}

/** localStorage prefix, `<prefix><tripId>`, a JSON array of `dayKey|hintId`. Under USER_STORAGE_PREFIXES in auth/clientState.ts. */
export const HINTS_DISMISSED_KEY_PREFIX = 'travelmap.hints.dismissed.';

function loadDismissed(tripId: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(HINTS_DISMISSED_KEY_PREFIX + tripId);
    const v: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

function saveDismissed(tripId: string, set: Set<string>): void {
  try {
    window.localStorage.setItem(HINTS_DISMISSED_KEY_PREFIX + tripId, JSON.stringify([...set].slice(-200)));
  } catch {
    // Blocked or full storage: the hint comes back next visit, nothing else is lost.
  }
}

function hintTexts(hint: DayHint, tag: string): { text: string; why: string } {
  switch (hint.kind) {
    case 'overload-stops':
      return { text: tr('hints.stops', { n: hint.stops, max: hint.max }), why: tr('hints.stopsWhy', { max: hint.max }) };
    case 'overload-hours':
      return { text: tr('hints.hours', { hours: hint.hours, max: hint.max }), why: tr('hints.hoursWhy') };
    case 'long-transfer':
      return {
        text: tr('hints.transfer', { min: hint.minutes, from: hint.from, to: hint.to }),
        why: tr('hints.transferWhy', { km: formatKm(hint.km, tag), min: hint.minutes, limit: DAY_LIMITS.LONG_TRANSFER_MIN }),
      };
  }
}

export function mountDayHints(host: DayHintsHost): DayHintsView {
  const { store, el, summary } = host;
  const dismissed = loadDismissed(store.trip.id);
  const tag = intlLocale();
  const region = h('div', { class: 'te-hints', id: 'day-hints', tabIndex: -1, attrs: { role: 'region', 'aria-live': 'polite', 'aria-label': tr('hints.region') } });
  el.prepend(region);
  let sig = '';
  let previewing = false;

  const hintItem = (dayKey: string, hint: DayHint): HTMLElement => {
    const { text, why } = hintTexts(hint, tag);
    const btn = h('button', { type: 'button', class: 'btn btn-secondary btn-small te-hint-dismiss', text: tr('hints.dismiss'), attrs: { 'aria-label': tr('hints.dismissLabel', { hint: text }) } });
    btn.addEventListener('click', () => {
      dismissed.add(`${dayKey}|${hint.id}`);
      saveDismissed(store.trip.id, dismissed);
      announce(tr('hints.dismissed'));
      sig = '';
      view.update();
      region.focus(); // the button that had the focus is gone
    });
    return h('div', { class: 'te-hint' }, h('p', { class: 'te-hint-text', text }), h('p', { class: 'te-hint-why form-hint', text: why }), btn);
  };

  const names = (keys: readonly string[], stops: readonly DayStop[], anchored: readonly string[]): HTMLElement =>
    h('ol', { class: 'te-hint-list' }, ...keys.map((k) => {
      const stop = stops.find((s) => s.key === k);
      return h('li', { text: `${stop?.name ?? ''}${anchored.includes(k) ? ` (${tr('hints.stays')})` : ''}` });
    }));

  function apply(dayKey: string, stops: readonly DayStop[], proposal: ProximityProposal): void {
    const original = [...proposal.before];
    const steps = movesToOrder(original, proposal.order);
    for (const s of steps) store.moveActivity(s.key, s.to);
    previewing = false;
    sig = '';
    const label = tr('hints.sort');
    // The editor's Undo bar: one step puts the day back. If the day's places changed meanwhile there is nothing safe to do.
    store.deferDelete(label, () => {
      const now = host.read();
      if (!now || now.dayKey !== dayKey) return;
      for (const s of movesToOrder(now.stops.map((x) => x.key), original)) store.moveActivity(s.key, s.to);
    }, () => { /* the order is already saved by the reorder call */ }, 'sorted');
    announce(tr('hints.applied', { n: stops.length }));
    view.update();
  }

  const view: DayHintsView = {
    update() {
      const day = host.read();
      if (!day) { region.replaceChildren(); summary.textContent = ''; sig = ''; return; }
      const hints = analyzeDay(day.stops).filter((x) => !dismissed.has(`${day.dayKey}|${x.id}`));
      const proposal = proposeProximityOrder(day.stops, day.hotel);
      const next = JSON.stringify([day.dayKey, hints.map((x) => x.id), proposal?.order ?? null, previewing, document.documentElement.lang, day.stops.map((s) => [s.key, s.name])]);
      const count = hints.length + (proposal ? 1 : 0);
      summary.textContent = count > 0 ? plural('hints.count', count) : '';
      if (next === sig) return;
      sig = next;
      if (!proposal) previewing = false;

      const nodes: HTMLElement[] = hints.map((x) => hintItem(day.dayKey, x));
      if (proposal) {
        const sortBtn = h('button', { type: 'button', class: 'btn btn-secondary te-hint-sort', id: 'hint-sort', text: tr('hints.sort'), attrs: { 'aria-expanded': String(previewing), 'aria-controls': 'hint-preview' } });
        sortBtn.addEventListener('click', () => {
          previewing = !previewing;
          sig = '';
          view.update();
          if (previewing) announce(tr('hints.previewOpen'));
        });
        const box = h('div', { class: 'te-hint' }, h('p', { class: 'te-hint-why form-hint', text: tr('hints.sortWhy') }), sortBtn);
        if (previewing) {
          const apply1 = h('button', { type: 'button', class: 'btn btn-primary te-hint-apply', text: tr('hints.apply') });
          apply1.addEventListener('click', () => apply(day.dayKey, day.stops, proposal));
          const cancel = h('button', { type: 'button', class: 'btn btn-secondary te-hint-cancel', text: tr('common.cancel') });
          cancel.addEventListener('click', () => { previewing = false; sig = ''; view.update(); document.getElementById('hint-sort')?.focus(); });
          box.appendChild(h('div', { class: 'te-hint-preview', id: 'hint-preview', attrs: { role: 'group', 'aria-label': tr('hints.previewTitle') } },
            h('div', { class: 'te-hint-cols' },
              h('div', {}, h('h4', { class: 'te-hint-h', text: tr('hints.before') }), names(proposal.before, day.stops, proposal.anchored)),
              h('div', {}, h('h4', { class: 'te-hint-h', text: tr('hints.after') }), names(proposal.order, day.stops, proposal.anchored))),
            h('p', { class: 'te-hint-why form-hint', text: tr('hints.saving', { before: formatKm(proposal.beforeKm, tag), after: formatKm(proposal.afterKm, tag), saved: formatKm(proposal.savedKm, tag) }) }),
            h('div', { class: 'te-hint-actions' }, apply1, cancel)));
        }
        nodes.push(box);
      }
      const focusSort = document.activeElement?.id === 'hint-sort';
      region.replaceChildren(...nodes);
      if (focusSort) document.getElementById('hint-sort')?.focus();
    },
    destroy() {
      region.remove();
      summary.textContent = '';
    },
  };
  view.update();
  return view;
}
