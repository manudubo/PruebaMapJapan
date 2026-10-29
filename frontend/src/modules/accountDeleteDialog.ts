/**
 * The two dialogs of "Delete my account" (ACC-01), built like deleteTripDialog.ts:
 *
 *  1. Intro: what is erased now, what is kept and for how long, the export offered FIRST, then "Continue",
 *     which sends the person to Keycloak to sign in again (the page does that in onContinue).
 *  2. Confirm (after the round trip): type the account's e-mail, then the irreversible button.
 *
 * Accessibility: role=alertdialog + aria-modal, labelled and described; focus starts on the safe choice
 * (Cancel / the field), Tab stays inside, Escape closes (not while a request runs), the page behind is inert
 * and focus returns to the opener. Errors are role=alert text inside the dialog and say whether anything was
 * deleted; state is never conveyed by colour alone. One request at a time (aria-busy). Text via textContent only.
 */
import { deleteMyAccount, exportMyData } from '@/api/client';
import { engageModalFocus, type ModalFocusHandle } from '@/modules/modalFocus';
import { confirmationOk, exportFilename, expectedConfirmation } from '@/modules/accountDelete';
import {
  DELETE_MESSAGES,
  EXPORT_MESSAGES,
  classifyDeleteFailure,
  exportFailureMessage,
  type DeleteFailure,
} from '@/modules/accountDeleteMessages';

export const DELETE_ACCOUNT_DIALOG_ID = 'delete-account-dialog';

export interface AccountDialogDeps {
  exportData?: () => Promise<Blob>;
  remove?: (confirm: string) => Promise<{ state: 'deleted' | 'deleting' }>;
  /** Hands the file to the browser (default: a temporary link with the download attribute). */
  save?: (blob: Blob, filename: string) => void;
}

export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.hidden = true;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Download the export; resolves with the message to show (never throws). */
export async function runExport(deps: AccountDialogDeps = {}): Promise<{ ok: boolean; message: string }> {
  try {
    const blob = await (deps.exportData ?? exportMyData)();
    (deps.save ?? saveBlob)(blob, exportFilename());
    return { ok: true, message: EXPORT_MESSAGES.ok };
  } catch (err) {
    return { ok: false, message: exportFailureMessage(err) };
  }
}

let current: { close(): void } | null = null;

/** Test-only: forget an open dialog (its overlay and key listener are removed by the test's own cleanup). */
export function __resetAccountDialogsForTests(): void {
  current = null;
  document.getElementById(DELETE_ACCOUNT_DIALOG_ID)?.remove();
}

interface Shell {
  overlay: HTMLElement;
  modal: HTMLElement;
  body: HTMLElement;
  error: HTMLElement;
  actions: HTMLElement;
  title: HTMLElement;
}

function shell(title: string): Shell {
  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.id = DELETE_ACCOUNT_DIALOG_ID;
  const modal = document.createElement('div');
  modal.className = 'modal delete-account-modal';
  modal.setAttribute('role', 'alertdialog');
  modal.setAttribute('aria-modal', 'true');
  modal.tabIndex = -1;
  const h = document.createElement('h2');
  h.id = `${DELETE_ACCOUNT_DIALOG_ID}-title`;
  h.textContent = title;
  modal.setAttribute('aria-labelledby', h.id);
  const body = document.createElement('div');
  body.id = `${DELETE_ACCOUNT_DIALOG_ID}-body`;
  modal.setAttribute('aria-describedby', body.id);
  const error = document.createElement('p');
  error.id = 'delete-account-error';
  error.className = 'field-error delete-account-error';
  error.setAttribute('role', 'alert');
  error.setAttribute('aria-live', 'assertive');
  const actions = document.createElement('div');
  actions.className = 'delete-trip-actions';
  modal.append(h, body, error, actions);
  overlay.appendChild(modal);
  return { overlay, modal, body, error, actions, title: h };
}

function para(text: string): HTMLParagraphElement {
  const p = document.createElement('p');
  p.textContent = text;
  return p;
}

function button(id: string, label: string, cls: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.id = id;
  b.className = `btn ${cls}`;
  b.textContent = label;
  return b;
}

function mount(s: Shell, initial: () => HTMLElement, canClose: () => boolean, close: () => void): ModalFocusHandle {
  document.body.appendChild(s.overlay);
  return engageModalFocus({
    modal: s.modal,
    initialFocus: initial,
    inertTargets: () => Array.from(document.body.children).filter((el) => el !== s.overlay),
    canClose,
    requestClose: close,
  });
}

export interface IntroOptions {
  opener?: HTMLElement | null;
  /** The person chose to continue: start the sign-in round trip. May reject; the dialog then says so. */
  onContinue: () => Promise<void>;
}

/** Step 1. */
export function openDeleteIntroDialog(options: IntroOptions, deps: AccountDialogDeps = {}): { close(): void } {
  if (current) return current;
  const s = shell('Delete your account?');
  s.body.append(
    para('This erases your account right away: your trips, destinations, days and places, the links of shared trips, and your sign-in (password and passkeys). It cannot be undone.'),
    para('What stays for a while: encrypted backups made before today keep a copy for up to 14 days and are not read for any purpose; if one is restored, your deletion is applied again. Server logs hold no e-mail address and rotate out by themselves. E-mails already sent stay with the mail provider.'),
    para('Download your data first if you want to keep it. Next we will ask you to sign in again, then to type your e-mail address.'),
  );
  const status = document.createElement('p');
  status.className = 'delete-account-export-status';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  s.body.appendChild(status);

  const exportBtn = button('delete-account-export', 'Download my data (JSON)', 'btn-secondary');
  const cancel = button('delete-account-cancel', 'Cancel', 'btn-secondary');
  const next = button('delete-account-continue', 'Continue to sign in again', 'btn-danger btn-danger--filled');
  s.actions.append(exportBtn, cancel, next);

  let busy = false;
  let handle: ModalFocusHandle | null = null;
  const setBusy = (on: boolean): void => {
    busy = on;
    for (const b of [exportBtn, cancel, next]) b.disabled = on;
    if (on) s.modal.setAttribute('aria-busy', 'true');
    else s.modal.removeAttribute('aria-busy');
  };
  const close = (): void => {
    if (busy) return;
    s.overlay.remove();
    handle?.release();
    current = null;
  };

  exportBtn.addEventListener('click', () => {
    if (busy) return;
    s.error.textContent = '';
    status.textContent = '';
    setBusy(true);
    s.modal.focus();
    void runExport(deps).then((r) => {
      setBusy(false);
      if (r.ok) status.textContent = r.message;
      else s.error.textContent = r.message;
      exportBtn.focus();
    });
  });
  cancel.addEventListener('click', close);
  next.addEventListener('click', () => {
    if (busy) return;
    s.error.textContent = '';
    setBusy(true);
    s.modal.focus();
    options.onContinue().catch(() => {
      setBusy(false);
      s.error.textContent = 'Could not start the sign-in. Nothing was deleted. Try again.';
      next.focus();
    });
    // On success the browser is leaving for Keycloak: the dialog stays busy until the page unloads.
  });

  handle = mount(s, () => cancel, () => !busy, close);
  current = { close };
  return current;
}

export interface ConfirmOptions {
  /** The account's address, as the server has it. */
  email: string;
  opener?: HTMLElement | null;
  /** Start the sign-in round trip again (offered when the server says the sign-in is too old). */
  onReauth: () => Promise<void>;
  /** The server accepted the deletion; the page leaves. `pending` = 202, the last part is queued. */
  onDeleted: (pending: boolean) => void;
}

/** Step 2, after the Keycloak round trip. */
export function openDeleteConfirmDialog(options: ConfirmOptions, deps: AccountDialogDeps = {}): { close(): void } {
  if (current) return current;
  const remove = deps.remove ?? deleteMyAccount;
  const wanted = expectedConfirmation(options.email);
  const s = shell('Confirm: delete your account for good');
  s.body.append(para(`To confirm, type ${options.email.trim() === '' ? 'the word' : 'your e-mail address'} below. Your account and everything in it will be erased right now.`));
  const label = document.createElement('label');
  label.htmlFor = 'delete-account-confirm-input';
  label.className = 'delete-account-label';
  label.textContent = options.email.trim() === '' ? `Type ${wanted}` : 'Your e-mail address';
  const hint = document.createElement('span');
  hint.id = 'delete-account-confirm-hint';
  hint.className = 'delete-account-hint';
  hint.textContent = `Expected: ${wanted}`;
  const input = document.createElement('input');
  input.type = options.email.trim() === '' ? 'text' : 'email';
  input.id = 'delete-account-confirm-input';
  input.className = 'input delete-account-input';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.setAttribute('autocapitalize', 'off');
  input.setAttribute('aria-describedby', `${hint.id} ${s.error.id}`);
  s.body.append(label, input, hint);

  const cancel = button('delete-account-cancel', 'Cancel', 'btn-secondary');
  const confirm = button('delete-account-confirm', 'Delete my account permanently', 'btn-danger btn-danger--filled');
  confirm.disabled = true;
  s.actions.append(cancel, confirm);

  let busy = false;
  let handle: ModalFocusHandle | null = null;
  const close = (): void => {
    if (busy) return;
    s.overlay.remove();
    handle?.release();
    current = null;
  };
  const setBusy = (on: boolean): void => {
    busy = on;
    cancel.disabled = on;
    confirm.disabled = on || !confirmationOk(input.value, options.email);
    input.disabled = on;
    confirm.textContent = on ? 'Deleting…' : 'Delete my account permanently';
    if (on) s.modal.setAttribute('aria-busy', 'true');
    else s.modal.removeAttribute('aria-busy');
  };
  input.addEventListener('input', () => {
    if (!busy) confirm.disabled = !confirmationOk(input.value, options.email);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !confirm.disabled) {
      e.preventDefault();
      confirm.click();
    }
  });
  cancel.addEventListener('click', close);

  const showFailure = (kind: DeleteFailure): void => {
    s.error.textContent = DELETE_MESSAGES[kind];
    s.actions.querySelector('#delete-account-reauth')?.remove();
    if (kind === 'reauth') {
      const again = button('delete-account-reauth', 'Sign in again', 'btn-primary');
      again.addEventListener('click', () => {
        again.disabled = true;
        options.onReauth().catch(() => {
          again.disabled = false;
          s.error.textContent = 'Could not start the sign-in. Nothing was deleted. Try again.';
        });
      });
      s.actions.appendChild(again);
      again.focus();
    } else {
      input.focus();
    }
  };

  confirm.addEventListener('click', () => {
    if (busy || !confirmationOk(input.value, options.email)) return;
    s.error.textContent = '';
    setBusy(true);
    s.modal.focus();
    remove(input.value.trim()).then(
      (r) => {
        busy = false;
        s.overlay.remove();
        handle?.release();
        current = null;
        options.onDeleted(r.state === 'deleting');
      },
      (err: unknown) => {
        setBusy(false);
        const kind = classifyDeleteFailure(err);
        if (kind === 'in_progress') {
          options.onDeleted(true);
          return;
        }
        showFailure(kind);
      },
    );
  });

  handle = mount(s, () => input, () => !busy, close);
  current = { close };
  return current;
}
