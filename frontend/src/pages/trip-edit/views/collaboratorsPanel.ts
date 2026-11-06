/**
 * Collaborators panel (COLLAB-01), shown to the OWNER only in the "Review and share" step.
 *
 * Invite a registered person by e-mail with a role, change a role, remove someone. The server answers an
 * invitation the same way for any address, so the message here never says whether the person has an
 * account. All state is written in words (role, "Pending"), never by colour alone.
 */

import '@/i18n/areas/collab';
import { t as tr } from '@/i18n';
import type { ApiCollaborator } from '@/api/client';
import { ROLE_HELP, ROLE_LABEL, type CollaboratorRole } from '@/modules/collaboration';
import { formatDateTime } from '@/i18n';
import { announce, h } from '../ui/h';
import type { CollaboratorsApi } from './types';

const ROLES: CollaboratorRole[] = ['viewer', 'editor'];

/** What the person is told after "Send invitation". Identical for every address. */
export const inviteSentText = (): string => tr('editor.collab.inviteSent');

export function inviteErrorText(status: number | undefined): string {
  if (status === 409) return tr('editor.collab.err409');
  if (status === 422) return tr('editor.collab.err422');
  if (status === 429) return tr('editor.collab.err429');
  if (status === 403) return tr('editor.collab.err403');
  return tr('editor.collab.errSend');
}

function statusOf(err: unknown): number | undefined {
  return (err as { status?: number } | null)?.status;
}

export interface MountedPanel {
  el: HTMLElement;
  destroy(): void;
}

export function mountCollaboratorsPanel(api: CollaboratorsApi, tripId: string): MountedPanel {
  let destroyed = false;

  const list = h('ul', { class: 'te-collab-list', id: 'collab-list' });
  const empty = h('p', { class: 'form-hint', id: 'collab-empty', text: tr('editor.collab.empty'), hidden: true });
  const loadNote = h('p', { class: 'form-hint', id: 'collab-load', text: tr('editor.collab.loading'), attrs: { role: 'status' } });
  const retry = h('button', { type: 'button', class: 'btn btn-secondary btn-small', id: 'collab-retry', text: tr('common.tryAgain'), hidden: true });
  const status = h('p', { class: 'form-hint', id: 'collab-status', attrs: { role: 'status' } });

  const email = h('input', { type: 'email', id: 'collab-email', name: 'email', required: true, autocomplete: 'off', maxLength: 255, placeholder: 'name@example.com' });
  const role = h('select', { id: 'collab-role', name: 'role', class: 'input' },
    ...ROLES.map((r) => h('option', { value: r, text: ROLE_LABEL[r] })));
  const roleHelp = h('p', { class: 'form-hint', id: 'collab-role-help' });
  role.setAttribute('aria-describedby', 'collab-role-help');
  const send = h('button', { type: 'submit', class: 'btn btn-primary', id: 'collab-send', text: tr('editor.collab.send') });

  const form = h('form', { class: 'te-collab-form', id: 'collab-form', attrs: { novalidate: true } },
    h('div', { class: 'form-group' }, h('label', { htmlFor: 'collab-email', text: tr('editor.collab.emailLabel') }), email),
    h('div', { class: 'form-group' }, h('label', { htmlFor: 'collab-role', text: tr('editor.collab.roleLabel') }), role, roleHelp),
    send);

  const syncHelp = (): void => { roleHelp.textContent = ROLE_HELP[role.value as CollaboratorRole]; };
  role.addEventListener('change', syncHelp);
  syncHelp();

  function say(text: string): void {
    status.textContent = text;
    announce(text);
  }

  function row(c: ApiCollaborator): HTMLElement {
    const who = c.name || c.email || tr('editor.collab.thisPerson');
    const roleSelect = h('select', { class: 'input te-collab-role', attrs: { 'aria-label': tr('editor.collab.roleOf', { who }) } },
      ...ROLES.map((r) => h('option', { value: r, text: ROLE_LABEL[r] })));
    roleSelect.value = c.role;
    roleSelect.addEventListener('change', () => {
      const next = roleSelect.value as CollaboratorRole;
      if (c.id === undefined) return;
      roleSelect.disabled = true;
      api.setRole(tripId, c.id, next)
        .then(() => { c.role = next; say(tr('editor.collab.nowRole', { who, role: ROLE_LABEL[next] })); })
        .catch(() => { roleSelect.value = c.role; say(tr('editor.collab.roleFailed', { who })); })
        .finally(() => { roleSelect.disabled = false; });
    });

    const remove = h('button', { type: 'button', class: 'btn btn-danger btn-small', text: tr('editor.common.remove'), attrs: { 'aria-label': tr('editor.collab.removeFromTrip', { who }) } });
    remove.addEventListener('click', () => {
      if (c.id === undefined) return;
      remove.disabled = true;
      api.remove(tripId, c.id)
        .then(() => { say(tr('editor.collab.removed', { who })); void load(); })
        .catch(() => { remove.disabled = false; say(tr('editor.collab.removeFailed', { who })); });
    });

    const pending = c.status === 'pending';
    const expired = pending && c.expired === true;
    const stateText = expired ? tr('editor.collab.expired') : pending ? tr('editor.collab.pending') : tr('editor.collab.member');
    const state = h('span', { class: 'te-collab-state', text: stateText });
    if (pending) state.classList.add('te-tag', 'te-tag--warn'); // a tag, and the word says it too
    const expiry = pending && !expired && c.expires_at
      ? h('span', { class: 'te-collab-email', text: tr('editor.collab.expiresOn', { date: formatDateTime(new Date(c.expires_at), { dateStyle: 'medium' }) }) })
      : null;

    // An expired invitation can be sent again (same role, same person). It is offered for any pending row only
    // when the time ran out: a live one needs nothing.
    const resend = expired
      ? h('button', { type: 'button', class: 'btn btn-secondary btn-small', text: tr('editor.collab.resend'), attrs: { 'aria-label': tr('editor.collab.resendFor', { who }) } })
      : null;
    resend?.addEventListener('click', () => {
      if (c.id === undefined) return;
      resend.disabled = true;
      api.resend(tripId, c.id)
        .then(() => { say(tr('editor.collab.resent', { who })); void load(); })
        .catch((err: unknown) => { resend.disabled = false; say(inviteErrorText(statusOf(err))); });
    });
    return h('li', { class: 'te-collab-row' },
      h('div', { class: 'te-collab-who' },
        h('strong', { text: c.name }),
        c.email ? h('span', { class: 'te-collab-email', text: c.email }) : null,
        state,
        expiry),
      roleSelect,
      resend,
      remove);
  }

  async function load(): Promise<void> {
    loadNote.hidden = false;
    retry.hidden = true;
    try {
      const data = await api.list(tripId);
      if (destroyed) return;
      list.replaceChildren(...data.collaborators.map(row));
      empty.hidden = data.collaborators.length > 0;
      loadNote.hidden = true;
    } catch {
      if (destroyed) return;
      loadNote.textContent = tr('editor.collab.loadFailed');
      retry.hidden = false;
    }
  }
  retry.addEventListener('click', () => void load());

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const address = email.value.trim();
    if (!address) {
      email.setAttribute('aria-invalid', 'true');
      say(tr('editor.collab.enterEmail'));
      email.focus();
      return;
    }
    email.removeAttribute('aria-invalid');
    send.disabled = true;
    api.invite(tripId, address, role.value as CollaboratorRole)
      .then(() => { email.value = ''; say(inviteSentText()); void load(); })
      .catch((err: unknown) => { say(inviteErrorText(statusOf(err))); })
      .finally(() => { send.disabled = false; });
  });

  const el = h('section', { class: 'te-collab te-card', id: 'collaborators-panel', attrs: { 'aria-labelledby': 'collab-title' } },
    h('h3', { class: 'te-h3', id: 'collab-title', text: tr('editor.collab.title') }),
    h('p', { class: 'form-hint', text: tr('editor.collab.intro') }),
    loadNote, retry, empty, list, form, status);

  void load();

  return { el, destroy() { destroyed = true; } };
}
