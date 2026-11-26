/**
 * The question before a chosen sign-out when trip documents are on this phone (WP-19): a sign-out deletes them with the rest of
 * the account's data on the phone (auth/clientState.ts) and they are not saved anywhere else. It extends the WP-11 warning in
 * auth/signOutGuard.ts: one message when changes are also waiting to be sent, Cancel as the control that has focus, and a clear
 * "Sign out and remove" action. It uses the app's one dialog primitive (modules/sheet.ts, an alertdialog), not a second one.
 * Loaded only when the count kept in localStorage says there are documents.
 */
import '@/i18n/areas/tripDocs';
import '@/styles/trip-docs.css';
import { plural, t } from '@/i18n';
import { openSheet } from '@/modules/sheet';

export function signOutWarning(changes: number, docs: number): string {
  return changes > 0
    ? t('docs.signOut.warnBoth', { changes: plural('docs.signOut.changes', changes), docs: plural('docs.signOut.docs', docs) })
    : plural('docs.signOut.warn', docs);
}

/** Resolves true only when the person chose "Sign out and remove"; Escape, Cancel and a tap outside all resolve false. */
export function confirmSignOutDocs(input: { changes: number; docs: number; opener?: HTMLElement | null }): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let choice = false;
    const message = document.createElement('p');
    message.id = 'td-signout-message';
    message.textContent = signOutWarning(input.changes, input.docs);
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'btn btn-secondary';
    cancel.textContent = t('common.cancel');
    const confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.classList.add('btn', 'btn-danger', 'btn-danger--filled');
    confirm.textContent = t('docs.signOut.confirm');
    const footer = document.createElement('div');
    footer.className = 'td-footer';
    footer.append(cancel, confirm);
    const sheet = openSheet({
      title: t('docs.signOut.title'),
      body: message,
      footer,
      role: 'alertdialog',
      describedBy: message.id,
      opener: input.opener ?? null,
      initialFocus: () => cancel,
      className: 'td-sheet',
      onClose: () => { resolve(choice); },
    });
    cancel.addEventListener('click', () => { sheet.close(); });
    confirm.addEventListener('click', () => { choice = true; sheet.close(); });
  });
}
