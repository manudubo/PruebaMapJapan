/**
 * The quick actions under the Today card (WP-11), one row, each action once on the page:
 *
 *   [Add a place here] [Add an expense] [Edit note] [Share this place]   and a switch   [ ] Keep the screen on
 *
 * Add a place and Edit note need the right to change the trip's content; Add an expense the owner's budget right; Share
 * needs a place with a link; Keep the screen on is offered only where the browser has the Wake Lock. A viewer, or a day with
 * nothing to act on, gets no row. Every button is 44px and a button, not a gesture.
 *
 * The expense sheet shows the converted amount from the exchange rates saved with the trip (the saved copy of WP-10, else
 * one request when online); the rates are read only when that sheet opens.
 */
import '@/i18n/areas/queue';
import '@/styles/change-queue.css';
import { realBudgetApi } from '@/api/budgetApi';
import { t } from '@/i18n';
import { accessOf } from '@/modules/collaboration';
import { prefersAppleMaps } from '@/modules/mapsLink';
import { showToast } from '@/modules/toast';
import { shareLink } from '@/modules/share';
import { toIsoDate } from '@/modules/dates';
import type { BudgetRate } from '@/modules/budgetSummary';
import { savedStore } from '@/modules/offlineTrip/store';
import type { TodayDraw, TodayExtras, TodayOverlay } from '@/modules/todayExtras';
import { whereToday, shareLinkFor, apiDayForKey } from './context';
import type { QueueController } from './index';
import { openAddHere, openEditNote, openQuickExpense, type SheetEnv } from './sheets';
import { createWakeKeeper, wakeLockSupported, type WakeKeeper, type WakeStatus } from './wake';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function action(key: string, label: string, onClick: (button: HTMLButtonElement) => void): HTMLButtonElement {
  const b = el('button', 'btn btn-secondary cq-tool', label);
  b.type = 'button';
  b.dataset['cqTool'] = key; // the page puts focus back here when it redraws the card
  b.addEventListener('click', () => { onClick(b); });
  return b;
}

/** Exchange rates and base currency of a trip: the saved copy first, else the server when there is a connection. */
export async function loadRates(sub: string, tripId: string, online: boolean = navigator.onLine !== false): Promise<{ base: string | null; rates: BudgetRate[] }> {
  try {
    const saved = await savedStore().get(sub, tripId);
    if (saved?.budget) return { base: saved.budget.baseCurrency, rates: saved.budget.rates };
  } catch {
    /* no saved copy readable: ask the server below */
  }
  if (!online) return { base: null, rates: [] };
  try {
    const budget = await realBudgetApi.getBudget(tripId);
    return { base: budget.base_currency, rates: budget.rates };
  } catch {
    return { base: null, rates: [] };
  }
}

/** Waiting changes as the Today card shows them (pure). */
export function overlayFor(controller: Pick<QueueController, 'snapshot'>, draw: TodayDraw): TodayOverlay {
  const day = apiDayForKey(draw.stop, draw.dayKey);
  const places: Array<{ name: string }> = [];
  const notes: Record<string, string> = {};
  for (const e of controller.snapshot().entries) {
    if (e.tripId !== String(draw.trip.id) || e.state === 'failed') continue;
    if (e.kind === 'activity.create' && day && e.target.dayId === String(day.id)) places.push({ name: e.name });
    if (e.kind === 'activity.update' && e.target.actId && typeof e.payload['notes'] === 'string') notes[e.target.actId] = e.payload['notes'];
  }
  return { waitingLabel: t('queue.place.waiting'), places, notes };
}

/** A touch-first device (phone, tablet): the primary pointer is coarse. */
function touchFirst(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
}

export interface ToolsDeps {
  controller: QueueController;
  sub: string;
  now?: () => Date;
  wake?: WakeKeeper | null;
}

export function createTodayExtras(deps: ToolsDeps): TodayExtras & { dispose(): void } {
  const { controller, sub } = deps;
  const now = deps.now ?? ((): Date => new Date());
  let wakeStatus: WakeStatus = 'off';
  let wakeNote: HTMLElement | null = null;
  let wakeBox: HTMLInputElement | null = null;
  const showWake = (status: WakeStatus): void => {
    wakeStatus = status;
    if (wakeNote) {
      wakeNote.textContent =
        status === 'on' ? t('queue.tools.wakeOn') : status === 'lost' ? t('queue.tools.wakeLost') : status === 'denied' ? t('queue.tools.wakeDenied') : '';
    }
    if (wakeBox) wakeBox.checked = status === 'on';
  };
  // Offered only where it can work and means something: the Wake Lock API exists and the device is touch-first (a phone or
  // tablet followed on the move). A desktop screen is not left unattended on a trip, so the switch would only be noise there.
  const wake = deps.wake !== undefined ? deps.wake : wakeLockSupported() && touchFirst() ? createWakeKeeper(showWake) : null;

  return {
    overlay: (draw) => overlayFor(controller, draw),
    render(draw) {
      const access = accessOf(draw.trip);
      const where = whereToday(draw.stop, draw.dayKey, draw.dayLabel);
      const group = el('div', 'cq-tools');
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', t('queue.tools.label'));
      const today = toIsoDate(now());

      const env = async (opener: HTMLElement): Promise<SheetEnv | null> => {
        if (!where) return null;
        const { base, rates } = await loadRates(sub, String(draw.trip.id), navigator.onLine !== false);
        return {
          controller,
          tripId: String(draw.trip.id),
          where,
          today,
          baseCurrency: base,
          rates,
          opener,
          editorHref: `trip-edit.html?tripId=${encodeURIComponent(String(draw.trip.id))}`,
        };
      };

      if (where && access.can('edit_content')) {
        group.append(action('add', t('queue.tools.addHere'), (b) => {
          // The sheet needs no rates: open at once so the tap is answered now.
          openAddHere({
            controller, tripId: String(draw.trip.id), where, today, baseCurrency: null, rates: [], opener: b,
            editorHref: `trip-edit.html?tripId=${encodeURIComponent(String(draw.trip.id))}`,
          });
        }));
      }
      if (where && access.can('owner_data')) {
        group.append(action('expense', t('queue.tools.expense'), (b) => { void env(b).then((e) => { if (e) openQuickExpense(e); }); }));
      }
      const next = draw.next?.activity;
      const row = next?.id && where ? where.rows.find((r) => String(r.id) === next.id) : undefined;
      if (next && row && access.can('edit_content')) {
        group.append(action('note', t('queue.tools.note'), (b) => {
          void env(b).then((e) => {
            if (e) openEditNote(e, { actId: String(row.id), name: next.name, notes: row.notes ?? null, version: typeof row.version === 'number' ? row.version : null });
          });
        }));
      }
      const url = next ? shareLinkFor(next, draw.stop.city_name, prefersAppleMaps()) : null;
      if (next && url) {
        group.append(action('share', t('queue.tools.share'), () => {
          void shareLink({ url, title: t('queue.share.title', { name: next.name }), text: next.name }).then((result) => {
            if (result === 'copied') showToast(t('queue.share.copied'), 'success');
            else if (result === 'failed') showToast(t('queue.share.failed'), 'error');
          });
        }));
      }
      if (wake) {
        const label = el('label', 'cq-switch');
        const box = el('input');
        box.type = 'checkbox';
        box.id = 'cq-wake-switch';
        box.setAttribute('role', 'switch');
        box.setAttribute('aria-describedby', 'cq-wake-help');
        wakeBox = box;
        box.checked = wakeStatus === 'on';
        box.addEventListener('change', () => {
          void (box.checked ? wake.enable() : wake.disable());
        });
        const text = el('span', 'cq-switch-text');
        const help = el('small', 'cq-switch-help', t('queue.tools.wakeHelp'));
        help.id = 'cq-wake-help';
        text.append(el('span', 'cq-switch-label', t('queue.tools.wake')), help);
        label.append(text, box);
        wakeNote = el('p', 'form-hint cq-wake-note');
        wakeNote.setAttribute('role', 'status');
        group.append(label, wakeNote);
        showWake(wakeStatus);
      }
      return group.children.length > 0 ? group : null;
    },
    dispose() {
      wake?.dispose();
    },
  };
}
