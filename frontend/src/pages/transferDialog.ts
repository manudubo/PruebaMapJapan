/**
 * The confirmation dialog of an ownership transfer (COLLAB-02), used on both sides: the owner OFFERS a trip in the
 * editor's people panel, and the member ACCEPTS it in the dashboard's Shared with me. Both need the same thing: say what
 * changes, in words, before one button does it.
 *
 * Accessible modal like the delete-trip dialog: role=alertdialog + aria-modal, labelled by its title and described by
 * its text; focus starts on Cancel (the safe choice), Tab stays inside, Escape and Cancel close it (not while the
 * request runs); the confirm button is disabled and aria-busy while it runs; an error stays in the dialog and the
 * buttons come back. Built with textContent only (trip and person names are user text). It lives in the lazy
 * collaborators and Shared with me chunks, never in a page's up-front code.
 */

import '@/i18n/areas/collab';
import { t } from '@/i18n';
import { engageModalFocus, type ModalFocusHandle } from '@/modules/modalFocus';

export const TRANSFER_DIALOG_ID = 'transfer-dialog';

/** How long an ownership offer (and an invitation) stays answerable: backend INVITATION_TTL_DAYS. */
export const OFFER_DAYS = 14;

export interface TransferDialogOptions {
  title: string;
  /** First paragraphs: who offers what to whom. */
  lead: string[];
  /** "If they accept:" and the consequences, one per line. */
  consequencesTitle: string;
  consequences: string[];
  confirmLabel: string;
  busyLabel: string;
  /** Runs the request. Reject to keep the dialog open with the error text. */
  onConfirm: () => Promise<void>;
  /** What to tell the person when `onConfirm` rejected. Never the raw server text. */
  errorText: (err: unknown) => string;
  /** Called once, after `onConfirm` resolved and the dialog closed. */
  onDone?: () => void;
  /** The element to give focus back to when it closes without doing anything. */
  opener?: HTMLElement | null;
}

export interface TransferDialogHandle {
  close(): void;
}

let current: TransferDialogHandle | null = null;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function openTransferDialog(options: TransferDialogOptions): TransferDialogHandle {
  if (current) return current;

  const overlay = el('div', 'overlay');
  overlay.id = TRANSFER_DIALOG_ID;
  const modal = el('div', 'modal delete-trip-modal transfer-modal');
  modal.setAttribute('role', 'alertdialog');
  modal.setAttribute('aria-modal', 'true');
  modal.tabIndex = -1;

  const title = el('h2', undefined, options.title);
  title.id = `${TRANSFER_DIALOG_ID}-title`;
  modal.setAttribute('aria-labelledby', title.id);

  const body = el('div');
  body.id = `${TRANSFER_DIALOG_ID}-body`;
  modal.setAttribute('aria-describedby', body.id);
  for (const text of options.lead) body.append(el('p', undefined, text));
  const heading = el('p');
  heading.append(el('strong', undefined, options.consequencesTitle));
  const list = el('ul', 'transfer-consequences');
  for (const text of options.consequences) list.append(el('li', undefined, text));
  body.append(heading, list);

  const error = el('p', 'field-error delete-trip-error');
  error.setAttribute('role', 'alert');
  error.setAttribute('aria-live', 'assertive');

  const cancel = el('button', 'btn btn-secondary', t('common.cancel'));
  cancel.type = 'button';
  const confirm = el('button', 'btn btn-primary', options.confirmLabel);
  confirm.type = 'button';
  const actions = el('div', 'delete-trip-actions');
  actions.append(cancel, confirm);

  modal.append(title, body, error, actions);
  overlay.append(modal);

  let busy = false;
  let handle: ModalFocusHandle | null = null;
  const setBusy = (on: boolean): void => {
    busy = on;
    confirm.disabled = on;
    cancel.disabled = on;
    confirm.textContent = on ? options.busyLabel : options.confirmLabel;
    if (on) confirm.setAttribute('aria-busy', 'true');
    else confirm.removeAttribute('aria-busy');
  };
  const close = (): void => {
    if (busy) return;
    overlay.remove();
    handle?.release();
    current = null;
  };

  confirm.addEventListener('click', () => {
    if (busy) return;
    error.textContent = '';
    setBusy(true);
    modal.focus(); // a disabled button cannot keep focus; keep it inside the dialog
    options.onConfirm().then(
      () => {
        busy = false;
        overlay.remove();
        handle?.release();
        current = null;
        options.onDone?.();
      },
      (err: unknown) => {
        setBusy(false);
        error.textContent = options.errorText(err);
        confirm.focus();
      },
    );
  });
  cancel.addEventListener('click', close);

  document.body.append(overlay);
  // Safari does not focus a button on click, so name the opener: focus returns to the control that opened the dialog.
  options.opener?.focus();
  handle = engageModalFocus({
    modal,
    initialFocus: () => cancel,
    inertTargets: () => Array.from(document.body.children).filter((node) => node !== overlay),
    canClose: () => !busy,
    requestClose: close,
  });
  current = { close };
  return current;
}

export function __resetTransferDialogForTests(): void {
  current = null;
  document.getElementById(TRANSFER_DIALOG_ID)?.remove();
}
