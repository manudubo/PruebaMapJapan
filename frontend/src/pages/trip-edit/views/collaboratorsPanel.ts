/**
 * Collaborators panel (COLLAB-01), shown to the OWNER only in the "Review and share" step.
 *
 * Invite a registered person by e-mail with a role, change a role, remove someone. The server answers an
 * invitation the same way for any address, so the message here never says whether the person has an
 * account. All state is written in words (role, "Pending"), never by colour alone.
 */

import type { ApiCollaborator } from '@/api/client';
import { ROLE_HELP, ROLE_LABEL, type CollaboratorRole } from '@/modules/collaboration';
import { announce, h } from '../ui/h';
import type { CollaboratorsApi } from './types';

const ROLES: CollaboratorRole[] = ['viewer', 'editor'];

/** What the person is told after "Send invitation". Identical for every address. */
export const INVITE_SENT_TEXT = 'Invitation sent, if that person has an account. They will see it on their dashboard after signing in.';

export function inviteErrorText(status: number | undefined): string {
  if (status === 409) return 'This trip, or your account, has reached its limit of people and pending invitations. Remove someone or wait for answers.';
  if (status === 422) return 'Enter a valid e-mail address.';
  if (status === 429) return 'You have sent many invitations. Wait a while and try again.';
  if (status === 403) return 'Only the owner can invite people.';
  return 'Could not send the invitation. Check your connection and try again.';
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
  const empty = h('p', { class: 'form-hint', id: 'collab-empty', text: 'Nobody else is on this trip yet.', hidden: true });
  const loadNote = h('p', { class: 'form-hint', id: 'collab-load', text: 'Loading people…', attrs: { role: 'status' } });
  const retry = h('button', { type: 'button', class: 'btn btn-secondary btn-small', id: 'collab-retry', text: 'Try again', hidden: true });
  const status = h('p', { class: 'form-hint', id: 'collab-status', attrs: { role: 'status' } });

  const email = h('input', { type: 'email', id: 'collab-email', name: 'email', required: true, autocomplete: 'off', maxLength: 255, placeholder: 'name@example.com' });
  const role = h('select', { id: 'collab-role', name: 'role' },
    ...ROLES.map((r) => h('option', { value: r, text: ROLE_LABEL[r] })));
  const roleHelp = h('p', { class: 'form-hint', id: 'collab-role-help' });
  role.setAttribute('aria-describedby', 'collab-role-help');
  const send = h('button', { type: 'submit', class: 'btn btn-primary', id: 'collab-send', text: 'Send invitation' });

  const form = h('form', { class: 'te-collab-form', id: 'collab-form', attrs: { novalidate: true } },
    h('div', { class: 'form-group' }, h('label', { for: 'collab-email', text: 'E-mail address' }), email),
    h('div', { class: 'form-group' }, h('label', { for: 'collab-role', text: 'Role' }), role, roleHelp),
    send);

  const syncHelp = (): void => { roleHelp.textContent = ROLE_HELP[role.value as CollaboratorRole]; };
  role.addEventListener('change', syncHelp);
  syncHelp();

  function say(text: string): void {
    status.textContent = text;
    announce(text);
  }

  function row(c: ApiCollaborator): HTMLElement {
    const who = c.name || c.email || 'this person';
    const roleSelect = h('select', { class: 'te-collab-role', attrs: { 'aria-label': `Role of ${who}` } },
      ...ROLES.map((r) => h('option', { value: r, text: ROLE_LABEL[r] })));
    roleSelect.value = c.role;
    roleSelect.addEventListener('change', () => {
      const next = roleSelect.value as CollaboratorRole;
      if (c.id === undefined) return;
      roleSelect.disabled = true;
      api.setRole(tripId, c.id, next)
        .then(() => { c.role = next; say(`${who} is now ${ROLE_LABEL[next]}.`); })
        .catch(() => { roleSelect.value = c.role; say(`Could not change the role of ${who}.`); })
        .finally(() => { roleSelect.disabled = false; });
    });

    const remove = h('button', { type: 'button', class: 'btn btn-danger btn-small', text: 'Remove', attrs: { 'aria-label': `Remove ${who} from this trip` } });
    remove.addEventListener('click', () => {
      if (c.id === undefined) return;
      remove.disabled = true;
      api.remove(tripId, c.id)
        .then(() => { say(`${who} was removed.`); void load(); })
        .catch(() => { remove.disabled = false; say(`Could not remove ${who}.`); });
    });

    return h('li', { class: 'te-collab-row' },
      h('div', { class: 'te-collab-who' },
        h('strong', { text: c.name }),
        c.email ? h('span', { class: 'te-collab-email', text: c.email }) : null,
        h('span', { class: 'te-collab-state', text: c.status === 'pending' ? 'Pending: has not accepted yet' : 'Member' })),
      roleSelect,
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
      loadNote.textContent = 'Could not load the people on this trip.';
      retry.hidden = false;
    }
  }
  retry.addEventListener('click', () => void load());

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const address = email.value.trim();
    if (!address) {
      email.setAttribute('aria-invalid', 'true');
      say('Enter an e-mail address.');
      email.focus();
      return;
    }
    email.removeAttribute('aria-invalid');
    send.disabled = true;
    api.invite(tripId, address, role.value as CollaboratorRole)
      .then(() => { email.value = ''; say(INVITE_SENT_TEXT); void load(); })
      .catch((err: unknown) => { say(inviteErrorText(statusOf(err))); })
      .finally(() => { send.disabled = false; });
  });

  const el = h('section', { class: 'te-collab', id: 'collaborators-panel', attrs: { 'aria-labelledby': 'collab-title' } },
    h('h3', { class: 'te-h3', id: 'collab-title', text: 'People on this trip' }),
    h('p', { class: 'form-hint', text: 'Invite someone who already has an account. Editors can change destinations, days, places and hotels. Viewers can only look. Anything a person can see, they can copy.' }),
    loadNote, retry, empty, list, form, status);

  void load();

  return { el, destroy() { destroyed = true; } };
}
