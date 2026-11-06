import { intlLocale, locale, t } from '@/i18n';
/**
 * Passkey list rendering for the profile page (SEC-09).
 *
 * `userLabel` is typed by the user when registering a passkey and `id` comes
 * from the Keycloak Account API, so neither is ever parsed as HTML: every
 * value goes through textContent / dataset, never innerHTML.
 */

/** KC 26 Account API credential metadata (subset used here). */
export interface PasskeyCredential {
  id: string;
  type: string;
  userLabel?: string;
  createdDate?: number;
}

export const emptyPasskeysMessage = (): string => t('profile.passkeys.empty');

function formatCreated(createdDate: number | undefined): string {
  if (!createdDate) return '';
  const d = new Date(createdDate);
  if (Number.isNaN(d.getTime())) return '';
  // English keeps its month-first date ("Jan 15, 2026"); Spanish gets day-first through Intl.
  return d.toLocaleDateString(locale() === 'es' ? intlLocale() : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' });
}

function emptyItem(message: string): HTMLLIElement {
  const li = document.createElement('li');
  li.className = 'passkey-empty';
  li.textContent = message;
  return li;
}

/** Keycloak names a passkey it was not told a name for "webauthn-passwordless 0": that is not a label a person chose. */
const GENERATED_LABEL = /^webauthn-passwordless(\s+\d+)?$/i;

/** A name the person did not choose becomes "Passkey", or "Passkey 2" when there are several (the date tells them apart too). */
function passkeyLabel(userLabel: string | undefined, position?: number): string {
  const label = userLabel?.trim() ?? '';
  if (label !== '' && !GENERATED_LABEL.test(label)) return userLabel!;
  return position === undefined ? t('profile.passkeys.default') : t('profile.passkeys.numbered', { n: position });
}

export function buildPasskeyItem(
  c: PasskeyCredential,
  onDelete: (credentialId: string) => void,
  position?: number,
): HTMLLIElement {
  const li = document.createElement('li');
  li.className = 'passkey-item';
  li.dataset.credentialId = c.id;

  const info = document.createElement('div');
  info.className = 'passkey-info';

  const name = document.createElement('span');
  name.className = 'passkey-name';
  // Empty/whitespace labels fall back like a missing one.
  name.textContent = passkeyLabel(c.userLabel, position);
  info.appendChild(name);

  const created = formatCreated(c.createdDate);
  if (created) {
    const meta = document.createElement('span');
    meta.className = 'passkey-meta';
    meta.textContent = t('profile.passkeys.registered', { date: created });
    info.appendChild(meta);
  }

  const btn = document.createElement('button');
  btn.className = 'btn btn-secondary'; // red is for deleting the account, not for removing one passkey
  btn.type = 'button';
  btn.dataset.credentialId = c.id;
  btn.setAttribute('data-passkey-delete', '');
  btn.textContent = t('common.delete');
  btn.addEventListener('click', () => {
    if (c.id) onDelete(c.id);
  });

  li.append(info, btn);
  return li;
}

/** Replace the list contents with one item per credential (or an empty state). */
export function renderPasskeyList(
  list: HTMLElement,
  credentials: PasskeyCredential[],
  onDelete: (credentialId: string) => void,
): void {
  if (credentials.length === 0) {
    list.replaceChildren(emptyItem(emptyPasskeysMessage()));
    return;
  }
  list.replaceChildren(...credentials.map((c, i) => buildPasskeyItem(c, onDelete, credentials.length > 1 ? i + 1 : undefined)));
}

export function renderPasskeyListError(list: HTMLElement): void {
  list.replaceChildren(emptyItem(t('profile.passkeys.loadError')));
}
