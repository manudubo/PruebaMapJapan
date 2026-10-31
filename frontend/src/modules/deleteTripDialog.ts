/**
 * Confirmation dialog for deleting a trip (opened from the trip editor's "Danger zone").
 *
 * - Accessible modal: role=alertdialog + aria-modal, labelled by its title and described by the
 *   consequences text; focus starts on Cancel (the safe choice), Tab stays inside, Escape and
 *   Cancel close it (not while the request runs), focus returns to the opener.
 * - One request at a time: the confirm button is disabled and aria-busy while DELETE runs, so a
 *   double click or Enter sends once.
 * - Errors stay in the dialog (role=alert) and never leave it stuck: the buttons come back so the
 *   user can retry or cancel. 401 is already handled by the API client (session notice, no
 *   redirect, docs/design/SESSION-MANAGEMENT.md); the dialog only says what to do next.
 * - Built with textContent only (the trip name is user text).
 */

import { plural, t, tNodes } from '@/i18n';
import { ApiError, deleteTrip } from '@/api/client';

export const DELETE_TRIP_DIALOG_ID = 'delete-trip-dialog';

export interface TripLoss {
  cities: number;
  days: number;
  places: number;
}

export interface DeleteTripDialogOptions {
  tripId: string;
  name: string;
  /** What the trip holds, to say what is lost. */
  loss: TripLoss;
  /** Element that opened the dialog; focus returns here when it closes without deleting. */
  opener?: HTMLElement | null;
  /** Called once, after the server confirmed the deletion (the dialog is already closed). */
  onDeleted: () => void;
}

export interface DeleteTripDeps {
  remove?: (tripId: string) => Promise<void>;
}

export interface DeleteTripHandle {
  close(): void;
}

/** "It has 2 destinations, 3 days with plans and 5 places." (what the deletion removes). */
export function describeLoss(loss: TripLoss): string {
  if (loss.cities === 0 && loss.places === 0) return t('editor.del.lossNone');
  return t('editor.del.loss', { destinations: plural('editor.count.destinations', loss.cities), days: plural('common.days', loss.days), places: plural('editor.count.places', loss.places) });
}

/** What to tell the user when DELETE failed. Never empty, never the raw server text. */
export function deleteTripErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return t('editor.del.err401');
    if (err.status === 403 || err.status === 404) {
      return t('editor.del.err403');
    }
    if (err.status === 409) return t('editor.del.err409');
    if (err.status === 429) return t('editor.del.err429');
    return t('editor.del.errOther');
  }
  return t('common.network');
}

let openHandle: DeleteTripHandle | null = null;

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [href], select, textarea, [tabindex]:not([tabindex="-1"])';

export function openDeleteTripDialog(options: DeleteTripDialogOptions, deps: DeleteTripDeps = {}): DeleteTripHandle {
  if (openHandle) return openHandle;
  const remove = deps.remove ?? deleteTrip;
  const opener = options.opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const name = options.name.trim() || t('editor.del.untitled');
  let busy = false;
  let closed = false;

  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.id = DELETE_TRIP_DIALOG_ID;

  const modal = document.createElement('div');
  modal.className = 'modal delete-trip-modal';
  modal.setAttribute('role', 'alertdialog');
  modal.setAttribute('aria-modal', 'true');
  modal.tabIndex = -1;

  const title = document.createElement('h2');
  title.id = `${DELETE_TRIP_DIALOG_ID}-title`;
  title.textContent = t('editor.del.title');
  modal.setAttribute('aria-labelledby', title.id);

  const body = document.createElement('div');
  body.id = `${DELETE_TRIP_DIALOG_ID}-body`;
  const lead = document.createElement('p');
  const strong = document.createElement('strong');
  strong.className = 'delete-trip-name';
  strong.textContent = `“${name}”`;
  lead.append(...tNodes('editor.del.about', { name: strong, loss: describeLoss(options.loss) }));
  const warn = document.createElement('p');
  warn.textContent = t('editor.del.warn');
  body.append(lead, warn);
  modal.setAttribute('aria-describedby', body.id);

  const error = document.createElement('p');
  error.className = 'field-error delete-trip-error';
  error.id = `${DELETE_TRIP_DIALOG_ID}-error`;
  error.setAttribute('role', 'alert');
  error.setAttribute('aria-live', 'assertive');

  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.id = 'delete-trip-cancel';
  cancel.className = 'btn btn-secondary';
  cancel.textContent = t('common.cancel');

  const confirm = document.createElement('button');
  confirm.type = 'button';
  confirm.id = 'delete-trip-confirm';
  confirm.className = 'btn btn-danger btn-danger--filled';
  confirm.textContent = t('editor.del.confirm');

  const actions = document.createElement('div');
  actions.className = 'delete-trip-actions';
  actions.append(cancel, confirm);

  modal.append(title, body, error, actions);
  overlay.appendChild(modal);

  function setBusy(on: boolean): void {
    busy = on;
    confirm.disabled = on;
    cancel.disabled = on;
    confirm.textContent = on ? t('editor.del.deleting') : t('editor.del.confirm');
    if (on) confirm.setAttribute('aria-busy', 'true');
    else confirm.removeAttribute('aria-busy');
  }

  function finish(deleted: boolean): void {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKeydown);
    overlay.remove();
    openHandle = null;
    if (deleted) options.onDeleted();
    else if (opener?.isConnected) opener.focus();
  }

  confirm.addEventListener('click', () => {
    if (busy || closed) return;
    error.textContent = '';
    setBusy(true);
    modal.focus(); // a disabled button cannot keep focus; keep it inside the dialog
    remove(options.tripId).then(
      () => finish(true),
      (err: unknown) => {
        if (closed) return;
        setBusy(false);
        error.textContent = deleteTripErrorMessage(err);
        confirm.focus();
      },
    );
  });
  cancel.addEventListener('click', () => { if (!busy) finish(false); });

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (!busy) finish(false);
      return;
    }
    if (e.key !== 'Tab') return;
    const items = Array.from(modal.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (items.length === 0) {
      e.preventDefault();
      modal.focus();
      return;
    }
    const first = items[0]!;
    const last = items[items.length - 1]!;
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !modal.contains(active) || active === modal)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !modal.contains(active) || active === modal)) {
      e.preventDefault();
      first.focus();
    }
  }
  document.addEventListener('keydown', onKeydown);

  document.body.appendChild(overlay);
  cancel.focus();

  openHandle = { close: () => { if (!busy) finish(false); } };
  return openHandle;
}
