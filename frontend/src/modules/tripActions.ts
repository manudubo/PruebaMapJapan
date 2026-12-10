/**
 * What "More" on a dashboard trip card opens (WP-16): one sheet with Edit, Share, Duplicate and Delete, each reachable in two
 * taps (More, then the action). A sheet, not a pop-up menu: on a phone it sits at the bottom where the thumb is, above
 * the bottom bar and the keyboard, and the Sheet primitive already traps focus, closes on Escape and gives the focus back.
 *
 *  - Share closes this sheet and opens the share sheet (modules/shareSheet.ts, three states).
 *  - Duplicate works inside this sheet: progress while it copies, then the result and a link to the copy, or the reason in
 *    words with Try again. The copy is made by modules/tripDuplicate.ts.
 *  - Delete closes this sheet and opens the existing confirmation (modules/deleteTripDialog.ts: an alertdialog that says
 *    what is lost, focus on Cancel). A deleted trip cannot be brought back (the server deletes it for good), so there is
 *    no Undo here, only the confirmation; the card list says it was deleted.
 *
 * Everything user-supplied (the trip name) goes in as text. Lazy: the dashboard loads this only when "More" is pressed.
 */

import '@/i18n/areas/collab';
import '@/styles/share-sheet.css';
import { t } from '@/i18n';
import { ApiError } from '@/api/client';
import { classifyFailure, failureText } from '@/modules/failure';
import { openSheet, type SheetHandle } from '@/modules/sheet';
import { tripHref } from '@/modules/tripView';
import { CopyRefused, duplicateTrip } from '@/modules/tripDuplicate';
import type { ApiTrip } from '@/types';

export type TripChange =
  | { kind: 'shared' }
  | { kind: 'duplicated'; name: string; id: string }
  | { kind: 'deleted'; name: string };

export interface TripActionsOptions {
  trip: ApiTrip;
  opener: HTMLElement | null;
  /** Something changed on the server: the caller redraws its list from a fresh answer. */
  onChanged: (change: TripChange) => void;
}

let open: SheetHandle | null = null;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function action(id: string, label: string, help: string, danger = false): HTMLButtonElement {
  const btn = el('button', `btn ${danger ? 'btn-danger' : 'btn-secondary'} manage-action`);
  btn.type = 'button';
  btn.id = id;
  btn.append(el('span', 'manage-action-title', label), el('span', 'manage-action-help', help));
  return btn;
}

/** The sentence for a copy that failed: the kind of failure in the shared words, then what that means for the trip. */
export function copyFailureText(err: unknown): string {
  if (err instanceof CopyRefused) return err.problem === 'empty' ? t('dup.empty') : t('dup.tooBig');
  // 422: the server refused the data of the original (for example dates that do not fit together): retrying cannot help.
  if (err instanceof ApiError && err.status === 422) return t('dup.failed');
  return `${failureText(classifyFailure(err))} ${t('dup.failed')}`;
}

export function openTripActions(options: TripActionsOptions): SheetHandle | null {
  if (open) return open;
  const { trip, opener, onChanged } = options;
  const name = trip.name;
  let busy = false;
  let duplicated: { name: string; id: string } | null = null;

  const body = el('div', 'manage-actions');
  // V4-02: the card has one overflow button, so Edit is the first entry here (a link, same address as before).
  const edit = el('a', 'btn btn-secondary manage-action');
  edit.id = 'manage-edit';
  edit.href = `trip-edit.html?tripId=${encodeURIComponent(String(trip.id))}`;
  edit.append(el('span', 'manage-action-title', t('cards.edit')), el('span', 'manage-action-help', t('cards.editHelp')));
  const share = action('manage-share', t('manage.share'), t('manage.share.help'));
  const duplicate = action('manage-duplicate', t('manage.duplicate'), t('manage.duplicate.help'));
  const remove = action('manage-delete', t('manage.delete'), t('manage.delete.help'), true);
  body.append(edit, share, duplicate, remove);

  const sheet = openSheet({
    title: t('manage.title', { name }),
    body,
    role: 'dialog',
    opener,
    canClose: () => !busy,
    onClose: () => {
      open = null;
      if (duplicated) onChanged({ kind: 'duplicated', ...duplicated });
    },
  });
  sheet.element.id = 'manage-trip-sheet';
  open = sheet;

  share.addEventListener('click', () => {
    sheet.close();
    void import('@/modules/shareSheet').then(({ openShareSheet }) => {
      openShareSheet({ trip, opener, onChanged: () => onChanged({ kind: 'shared' }) });
    });
  });

  remove.addEventListener('click', () => {
    sheet.close();
    // The dialog's words live in the editor's text area; both load now, the person has already pressed Delete.
    void Promise.all([import('@/i18n/areas/editor'), import('@/modules/deleteTripDialog')]).then(([, { openDeleteTripDialog }]) => {
      openDeleteTripDialog({
        tripId: trip.id,
        name,
        loss: { cities: trip.destination_count ?? 0, days: trip.day_count ?? 0, places: trip.activity_count ?? 0 },
        opener,
        onDeleted: () => onChanged({ kind: 'deleted', name }),
      });
    });
  });

  const run = (): void => {
    busy = true;
    const status = el('p', 'manage-status', t('dup.busy', { name }));
    status.setAttribute('role', 'status');
    body.replaceChildren(status);
    body.setAttribute('aria-busy', 'true');
    duplicateTrip(trip.id).then(
      (created) => {
        busy = false;
        body.removeAttribute('aria-busy');
        duplicated = { name: created.name, id: String(created.id) };
        const done = el('p', 'manage-status', t('dup.done', { copy: created.name }));
        done.setAttribute('role', 'status');
        const link = el('a', 'btn btn-primary', t('dup.open'));
        link.href = tripHref({ tripId: String(created.id) });
        link.id = 'manage-open-copy';
        const close = el('button', 'btn btn-secondary', t('dup.close'));
        close.type = 'button';
        close.addEventListener('click', () => sheet.close());
        const row = el('div', 'manage-row');
        row.append(link, close);
        body.replaceChildren(done, el('p', 'form-hint', t('dup.copied')), el('p', 'form-hint', t('dup.notCopied')), row);
        link.focus();
      },
      (err: unknown) => {
        busy = false;
        body.removeAttribute('aria-busy');
        const problem = el('p', 'manage-status field-error', copyFailureText(err));
        problem.setAttribute('role', 'alert');
        const row = el('div', 'manage-row');
        const retryable = !(err instanceof CopyRefused) && !(err instanceof ApiError && err.status === 422);
        let first: HTMLElement | null = null;
        if (retryable) {
          const retry = el('button', 'btn btn-primary', t('common.tryAgain'));
          retry.type = 'button';
          retry.id = 'manage-duplicate-retry';
          retry.addEventListener('click', run);
          row.append(retry);
          first = retry;
        }
        const close = el('button', 'btn btn-secondary', t('dup.close'));
        close.type = 'button';
        close.addEventListener('click', () => sheet.close());
        row.append(close);
        body.replaceChildren(problem, row);
        (first ?? close).focus();
      },
    );
  };
  duplicate.addEventListener('click', run);

  return sheet;
}
