/**
 * Dashboard "Shared with me" (COLLAB-01): invitations waiting for an answer, and the trips other
 * people own that the signed-in person collaborates on.
 *
 * Everything user-supplied (trip name, owner name) goes in as text. State is always written
 * (role, "Pending"), never colour alone. The section stays hidden when there is nothing to show.
 */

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
  return `${inv.invited_by_name} invited you to “${inv.trip_name}” as ${ROLE_LABEL[inv.role]}.`;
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
    const help = el('p', 'invitation-help form-hint', `${ROLE_LABEL[inv.role]}: ${ROLE_HELP[inv.role]} Anything you can see, you can copy.`);
    const accept = el('button', 'btn btn-primary btn-small', 'Accept');
    accept.type = 'button';
    accept.setAttribute('aria-label', `Accept the invitation to ${inv.trip_name}`);
    const decline = el('button', 'btn btn-secondary btn-small', 'Decline');
    decline.type = 'button';
    decline.setAttribute('aria-label', `Decline the invitation to ${inv.trip_name}`);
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

  const who = el('p', 'trip-card-shared', `Shared by ${trip.owner_name}. Your role: ${ROLE_LABEL[trip.role]}.`);
  body.prepend(who);

  const leave = el('button', 'btn btn-secondary btn-small trip-card-leave', 'Leave trip');
  leave.type = 'button';
  leave.setAttribute('aria-label', `Leave ${trip.name}`);
  let confirming = false;
  leave.addEventListener('click', () => {
    if (!confirming) {
      confirming = true;
      leave.textContent = 'Confirm: leave this trip';
      const cancel = el('button', 'btn btn-secondary btn-small', 'Cancel');
      cancel.type = 'button';
      cancel.addEventListener('click', () => {
        confirming = false;
        leave.textContent = 'Leave trip';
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
    grid.replaceChildren(...shared.map((t) => renderSharedTripCard(t, (trip, card) => {
      api.leaveTrip(trip.id)
        .then(() => {
          shared = shared.filter((s) => s.id !== trip.id);
          card.remove();
          say(`You left “${trip.name}”.`);
          refreshVisibility();
          document.getElementById('shared-heading')?.focus();
        })
        .catch(() => say(`Could not leave “${trip.name}”. Try again.`));
    })));
  };

  renderInvitations(invitationsList, invitations, (inv, answer, row) => {
    row.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    api.answerInvitation(inv.id, answer)
      .then(async () => {
        row.remove();
        if (answer === 'accept') {
          say(`You joined “${inv.trip_name}” as ${ROLE_LABEL[inv.role]}.`);
          try { shared = await api.getSharedTrips(); renderGrid(); } catch { /* the list refreshes on the next visit */ }
        } else {
          say(`Invitation to “${inv.trip_name}” declined.`);
        }
        refreshVisibility();
      })
      .catch(() => {
        row.querySelectorAll('button').forEach((b) => { b.disabled = false; });
        say('Could not answer the invitation. It may have been withdrawn. Reload to see the current list.');
      });
  });
  renderGrid();
  refreshVisibility();
}
