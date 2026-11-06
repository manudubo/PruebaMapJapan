/**
 * Dashboard "Shared with me" (COLLAB-01): invitations waiting for an answer, and the trips other
 * people own that the signed-in person collaborates on.
 *
 * Everything user-supplied (trip name, owner name) goes in as text. State is always written
 * (role, "Pending"), never colour alone. The section stays hidden when there is nothing to show.
 */

import { t } from '@/i18n';
import { answerInvitation, getInvitations, getSharedTrips, leaveTrip, type ApiInvitation, type ApiSharedTrip } from '@/api/client';
import { ROLE_HELP, ROLE_LABEL } from '@/modules/collaboration';
import { announce } from '@/pages/trip-edit/ui/h';
import { renderTripCard } from '@/pages/tripCards';

export interface SharedApi {
  getInvitations: () => Promise<ApiInvitation[]>;
  getSharedTrips: () => Promise<ApiSharedTrip[]>;
  answerInvitation: (id: number, answer: 'accept' | 'decline') => Promise<void>;
  leaveTrip: (tripId: string) => Promise<void>;
}

// Wrapped so the client functions are looked up when called, not when this module loads.
export const realSharedApi: SharedApi = {
  getInvitations: () => getInvitations(),
  getSharedTrips: () => getSharedTrips(),
  answerInvitation: (id, answer) => answerInvitation(id, answer),
  leaveTrip: (tripId) => leaveTrip(tripId),
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** "Maria invited you to Japan 2026 as Editor". */
export function invitationSentence(inv: ApiInvitation): string {
  return t('sharedWithMe.invited', { inviter: inv.invited_by_name, trip: inv.trip_name, role: ROLE_LABEL[inv.role] });
}

export function renderInvitations(
  host: HTMLElement,
  invitations: ApiInvitation[],
  onAnswer: (inv: ApiInvitation, answer: 'accept' | 'decline', row: HTMLElement) => void,
): void {
  host.replaceChildren();
  for (const inv of invitations) {
    const row = el('li', 'invitation');
    row.dataset['invitationId'] = String(inv.id);
    const text = el('p', 'invitation-text', invitationSentence(inv));
    const help = el('p', 'invitation-help form-hint', t('sharedWithMe.inviteHelp', { role: ROLE_LABEL[inv.role], help: ROLE_HELP[inv.role] }));
    const accept = el('button', 'btn btn-primary btn-small', t('sharedWithMe.accept'));
    accept.type = 'button';
    accept.setAttribute('aria-label', t('sharedWithMe.acceptFor', { trip: inv.trip_name }));
    const decline = el('button', 'btn btn-secondary btn-small', t('sharedWithMe.decline'));
    decline.type = 'button';
    decline.setAttribute('aria-label', t('sharedWithMe.declineFor', { trip: inv.trip_name }));
    accept.addEventListener('click', () => onAnswer(inv, 'accept', row));
    decline.addEventListener('click', () => onAnswer(inv, 'decline', row));
    const actions = el('div', 'invitation-actions');
    actions.append(accept, decline);
    row.append(text, help, actions);
    host.append(row);
  }
}

/** A shared trip card: the regular card plus who owns it, your role in words, and a way to leave. */
export function renderSharedTripCard(trip: ApiSharedTrip, onLeave: (trip: ApiSharedTrip, card: HTMLElement) => void): HTMLElement {
  const card = renderTripCard(trip);
  const body = card.querySelector('.trip-card-body') ?? card;

  const who = el('p', 'trip-card-shared', t('sharedWithMe.sharedBy', { owner: trip.owner_name, role: ROLE_LABEL[trip.role] }));
  body.prepend(who);

  const leave = el('button', 'btn btn-secondary btn-small trip-card-leave', t('sharedWithMe.leave'));
  leave.type = 'button';
  leave.setAttribute('aria-label', t('sharedWithMe.leaveFor', { trip: trip.name }));
  let confirming = false;
  leave.addEventListener('click', () => {
    if (!confirming) {
      confirming = true;
      leave.textContent = t('sharedWithMe.leaveConfirm');
      const cancel = el('button', 'btn btn-secondary btn-small', t('common.cancel'));
      cancel.type = 'button';
      cancel.addEventListener('click', () => {
        confirming = false;
        leave.textContent = t('sharedWithMe.leave');
        cancel.remove();
        leave.focus();
      });
      leave.after(cancel);
      return;
    }
    onLeave(trip, card);
  });
  body.append(leave);
  return card;
}

/** Fetch and show both parts. Failure leaves the section hidden: it is additive, never blocks the dashboard. */
export async function loadShared(api: SharedApi = realSharedApi): Promise<void> {
  const section = document.getElementById('shared-section');
  const invitationsBox = document.getElementById('invitations');
  const invitationsList = document.getElementById('invitations-list');
  const grid = document.getElementById('shared-grid');
  const status = document.getElementById('shared-status');
  if (!section || !invitationsBox || !invitationsList || !grid) return;

  const say = (text: string): void => {
    if (status) status.textContent = text;
    announce(text);
  };

  let invitations: ApiInvitation[] = [];
  let shared: ApiSharedTrip[] = [];
  try {
    [invitations, shared] = await Promise.all([api.getInvitations(), api.getSharedTrips()]);
  } catch {
    section.hidden = true;
    return;
  }

  const refreshVisibility = (): void => {
    invitationsBox.hidden = invitationsList.children.length === 0;
    const none = grid.children.length === 0;
    section.hidden = invitationsBox.hidden && none;
  };

  const renderGrid = (): void => {
    grid.replaceChildren(...shared.map((s) => renderSharedTripCard(s, (trip, card) => {
      api.leaveTrip(trip.id)
        .then(() => {
          shared = shared.filter((s) => s.id !== trip.id);
          card.remove();
          say(t('sharedWithMe.left', { trip: trip.name }));
          refreshVisibility();
          document.getElementById('shared-heading')?.focus();
        })
        .catch(() => say(t('sharedWithMe.leaveFailed', { trip: trip.name })));
    })));
  };

  renderInvitations(invitationsList, invitations, (inv, answer, row) => {
    row.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    api.answerInvitation(inv.id, answer)
      .then(async () => {
        row.remove();
        if (answer === 'accept') {
          say(t('sharedWithMe.joined', { trip: inv.trip_name, role: ROLE_LABEL[inv.role] }));
          try { shared = await api.getSharedTrips(); renderGrid(); } catch { /* the list refreshes on the next visit */ }
        } else {
          say(t('sharedWithMe.declined', { trip: inv.trip_name }));
        }
        refreshVisibility();
      })
      .catch((err: unknown) => {
        // 410: the invitation ran out. Nothing more can be done with it here, so it leaves the list.
        if ((err as { status?: number } | null)?.status === 410) {
          row.remove();
          say(t('sharedWithMe.expired', { trip: inv.trip_name }));
          refreshVisibility();
          return;
        }
        row.querySelectorAll('button').forEach((b) => { b.disabled = false; });
        say(t('sharedWithMe.answerFailed'));
      });
  });
  renderGrid();
  refreshVisibility();
}
