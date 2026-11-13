/**
 * The confirmation dialog of an ownership transfer (COLLAB-02), used on both sides: the owner OFFERS a trip in the
 * editor's people panel, and the member ACCEPTS it in the dashboard's Shared with me. Both need the same thing: say what
 * changes, in words, before one button does it.
 *
 * Accessible modal like the delete-trip dialog, built on the Sheet primitive (native <dialog>): role=alertdialog,
 * labelled by its title and described by its text; focus starts on Cancel (the safe choice), Tab stays inside, Escape and Cancel close it (not while the
 * request runs); the confirm button is disabled and aria-busy while it runs; an error stays in the dialog and the
 * buttons come back. Built with textContent only (trip and person names are user text). It lives in the lazy
 * collaborators and Shared with me chunks, never in a page's up-front code.
 */

import '@/i18n/areas/collab';
import { t } from '@/i18n';
import { openSheet } from '@/modules/sheet';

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
  let busy = false;

  const body = el('div', 'delete-trip-modal transfer-modal');
  const text = el('div');
  text.id = `${TRANSFER_DIALOG_ID}-body`;
  for (const line of options.lead) text.append(el('p', undefined, line));
  const heading = el('p');
  heading.append(el('strong', undefined, options.consequencesTitle));
  const list = el('ul', 'transfer-consequences');
  for (const line of options.consequences) list.append(el('li', undefined, line));
  text.append(heading, list);
  const error = el('p', 'field-error delete-trip-error');
  error.setAttribute('role', 'alert');
  error.setAttribute('aria-live', 'assertive');
  body.append(text, error);

  const cancel = el('button', 'btn btn-secondary', t('common.cancel'));
  cancel.type = 'button';
  const confirm = el('button', 'btn btn-primary', options.confirmLabel);
  confirm.type = 'button';
  const footer = document.createDocumentFragment();
  footer.append(cancel, confirm);

  // Safari does not focus a button on click, so name the opener: the fallback path returns focus to it.
  options.opener?.focus();
  // Ownership change is hard to undo: alertdialog, focus on Cancel, no backdrop dismissal, no close while it runs.
  const sheet = openSheet({
    title: options.title,
    body,
    footer,
    role: 'alertdialog',
    describedBy: text.id,
    initialFocus: () => cancel,
    opener: options.opener,
    canClose: () => !busy,
    onClose: () => { current = null; },
  });
  sheet.element.id = TRANSFER_DIALOG_ID;
  const panel = sheet.element.querySelector<HTMLElement>('[role="alertdialog"]')!;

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
    sheet.close();
  };

  confirm.addEventListener('click', () => {
    if (busy) return;
    error.textContent = '';
    setBusy(true);
    panel.focus(); // a disabled button cannot keep focus; keep it inside the dialog
    options.onConfirm().then(
      () => {
        busy = false;
        sheet.close();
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

  current = { close };
  return current;
}

export function __resetTransferDialogForTests(): void {
  current = null;
  document.getElementById(TRANSFER_DIALOG_ID)?.remove();
}
