/**
 * Dashboard "Shared with me" (COLLAB-01): invitations waiting for an answer, and the trips other
 * people own that the signed-in person collaborates on.
 *
 * Everything user-supplied (trip name, owner name) goes in as text. State is always written
 * (role, "Pending"), never colour alone. The section stays hidden when there is nothing to show.
 */

import '@/i18n/areas/collab';
import { formatDateTime, t } from '@/i18n';
import {
  answerInvitation, answerTransfer, blockInviter, getIncomingTransfers, getInvitations, getInvitationSettings, getSharedTrips, leaveTrip,
  setBlockAllInvitations, setInvitationEmails, unblockOwner,
  type ApiIncomingTransfer, type ApiInvitation, type ApiInvitationSettings, type ApiSharedTrip,
} from '@/api/client';
import { ROLE_HELP, ROLE_LABEL } from '@/modules/collaboration';
import { isCollabVisibleEnabled } from '@/modules/collabVisibleFlag';
import { announce } from '@/pages/trip-edit/ui/h';
import { tripHref } from '@/modules/tripView';
import { openTransferDialog } from '@/pages/transferDialog';
import { renderTripCard } from '@/pages/tripCards';

export interface SharedApi {
  getInvitations: () => Promise<ApiInvitation[]>;
  getSharedTrips: () => Promise<ApiSharedTrip[]>;
  answerInvitation: (id: number, answer: 'accept' | 'decline') => Promise<void>;
  leaveTrip: (tripId: string) => Promise<void>;
  getInvitationSettings: () => Promise<ApiInvitationSettings>;
  setBlockAll: (blockAll: boolean) => Promise<ApiInvitationSettings>;
  setEmails: (on: boolean) => Promise<ApiInvitationSettings>;
  blockInviter: (invitationId: number) => Promise<void>;
  unblockOwner: (blockId: number) => Promise<void>;
  getTransfers: () => Promise<ApiIncomingTransfer[]>;
  answerTransfer: (tripId: number, answer: 'accept' | 'decline') => Promise<void>;
}

// Wrapped so the client functions are looked up when called, not when this module loads.
export const realSharedApi: SharedApi = {
  getInvitations: () => getInvitations(),
  getSharedTrips: () => getSharedTrips(),
  answerInvitation: (id, answer) => answerInvitation(id, answer),
  leaveTrip: (tripId) => leaveTrip(tripId),
  getInvitationSettings: () => getInvitationSettings(),
  setBlockAll: (blockAll) => setBlockAllInvitations(blockAll),
  setEmails: (on) => setInvitationEmails(on),
  blockInviter: (invitationId) => blockInviter(invitationId),
  unblockOwner: (blockId) => unblockOwner(blockId),
  getTransfers: () => getIncomingTransfers(),
  answerTransfer: (tripId, answer) => answerTransfer(tripId, answer),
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

export type InvitationAnswer = 'accept' | 'decline' | 'block';

export function renderInvitations(
  host: HTMLElement,
  invitations: ApiInvitation[],
  onAnswer: (inv: ApiInvitation, answer: InvitationAnswer, row: HTMLElement) => void,
): void {
  host.replaceChildren();
  for (const inv of invitations) {
    const row = el('li', 'invitation');
    row.dataset['invitationId'] = String(inv.id);
    const text = el('p', 'invitation-text', invitationSentence(inv));
    const help = el('p', 'invitation-help form-hint', t('sharedWithMe.inviteHelp', { help: ROLE_HELP[inv.role] }));
    const accept = el('button', 'btn btn-primary btn-small', t('sharedWithMe.accept'));
    accept.type = 'button';
    accept.setAttribute('aria-label', t('sharedWithMe.acceptFor', { trip: inv.trip_name }));
    const decline = el('button', 'btn btn-secondary btn-small', t('sharedWithMe.decline'));
    decline.type = 'button';
    decline.setAttribute('aria-label', t('sharedWithMe.declineFor', { trip: inv.trip_name }));
    // "Decline and block NAME": the person who invited you can no longer invite you (COLLAB-02). Named, so the
    // consequence is in the label and not only in a help text.
    const block = el('button', 'btn btn-link btn-small invitation-block', t('sharedWithMe.block', { inviter: inv.invited_by_name }));
    block.type = 'button';
    accept.addEventListener('click', () => onAnswer(inv, 'accept', row));
    decline.addEventListener('click', () => onAnswer(inv, 'decline', row));
    block.addEventListener('click', () => onAnswer(inv, 'block', row));
    const actions = el('div', 'invitation-actions');
    actions.append(accept, decline, block);
    row.append(text, help, actions);
    host.append(row);
  }
}

/** A shared trip card: the regular card plus who owns it, your role in words, and a way to leave. */
export function renderSharedTripCard(trip: ApiSharedTrip, onLeave: (trip: ApiSharedTrip, card: HTMLElement) => void): HTMLElement {
  const card = renderTripCard(trip);
  const body = card.querySelector('.trip-card-body') ?? card;

  // WP-16: what the person may do, in words ("You can edit", "View only"), instead of the bare role name.
  const sentence = isCollabVisibleEnabled()
    ? t(trip.role === 'editor' ? 'sharedWithMe.sharedByEdit' : 'sharedWithMe.sharedByView', { owner: trip.owner_name })
    : t('sharedWithMe.sharedBy', { owner: trip.owner_name, role: ROLE_LABEL[trip.role] });
  const who = el('p', 'trip-card-shared', sentence);
  body.prepend(who);

  // A viewer cannot change anything: the action says Open, not Edit (it opens the same page, read-only).
  if (trip.role === 'viewer') {
    const open = card.querySelector('.trip-card-edit');
    if (open) {
      open.textContent = t('sharedWithMe.open');
      open.setAttribute('aria-label', t('sharedWithMe.openNamed', { name: trip.name }));
    }
  }

  // A quiet word at the card's foot next to Edit (Edit is the main action, leaving is the rare one).
  const leave = el('button', 'btn-link trip-card-leave', t('sharedWithMe.leave'));
  leave.type = 'button';
  leave.setAttribute('aria-label', t('sharedWithMe.leaveFor', { trip: trip.name }));
  let confirming = false;
  leave.addEventListener('click', () => {
    if (!confirming) {
      confirming = true;
      leave.textContent = t('sharedWithMe.leaveConfirm');
      const cancel = el('button', 'btn-link trip-card-leave', t('common.cancel'));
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
  const actions = card.querySelector('.trip-card-actions');
  (actions ?? body).append(leave);
  return card;
}

/**
 * Ownership offers waiting for the caller (COLLAB-02): who offered which trip, until when, with Review (opens the
 * confirmation that says what changes) and Decline. Nothing is accepted without that dialog.
 */
export function renderTransfers(
  host: HTMLElement,
  offers: ApiIncomingTransfer[],
  on: { review: (offer: ApiIncomingTransfer, opener: HTMLElement) => void; decline: (offer: ApiIncomingTransfer, row: HTMLElement) => void },
): void {
  host.replaceChildren();
  for (const offer of offers) {
    const row = el('li', 'invitation');
    row.dataset['tripId'] = String(offer.trip_id);
    const date = formatDateTime(new Date(offer.expires_at), { dateStyle: 'medium' });
    const text = el('p', 'invitation-text', t('transfer.incoming', { from: offer.from_name, trip: offer.trip_name, date }));
    const review = el('button', 'btn btn-primary btn-small', t('transfer.review'));
    review.type = 'button';
    review.setAttribute('aria-label', t('transfer.reviewFor', { trip: offer.trip_name }));
    const decline = el('button', 'btn btn-secondary btn-small', t('transfer.decline'));
    decline.type = 'button';
    decline.setAttribute('aria-label', t('transfer.declineFor', { trip: offer.trip_name }));
    review.addEventListener('click', () => on.review(offer, review));
    decline.addEventListener('click', () => on.decline(offer, row));
    const actions = el('div', 'invitation-actions');
    actions.append(review, decline);
    row.append(text, actions);
    host.append(row);
  }
}

/** What the settings area asks of its owner: the current switches and what to do when one changes. */
export interface SettingsHandlers {
  onBlockAll: (value: boolean) => void;
  onEmails: (value: boolean) => void;
  onUnblock: (blockId: number, ownerName: string) => void;
}

/**
 * "Invitation settings" (COLLAB-02): a switch for "nobody can invite me" and the list of people blocked one by one,
 * each with an Unblock. A native disclosure, closed until opened; the state of every control is written in words.
 */
export function renderInvitationSettings(settings: ApiInvitationSettings, handlers: SettingsHandlers): HTMLElement {
  const box = el('details', 'invitation-settings');
  box.id = 'invitation-settings';
  box.open = settings.block_all || settings.owners.length > 0 || settings.email_notifications === false;
  box.append(el('summary', undefined, t('sharedWithMe.settings')));

  const label = el('label', 'checkbox-label');
  const all = el('input');
  all.type = 'checkbox';
  all.id = 'block-all-invitations';
  all.checked = settings.block_all;
  all.setAttribute('aria-describedby', 'block-all-help');
  all.addEventListener('change', () => handlers.onBlockAll(all.checked));
  label.append(all, document.createTextNode(t('sharedWithMe.blockAll')));
  const help = el('p', 'form-hint', t('sharedWithMe.blockAllHelp'));
  help.id = 'block-all-help';

  // Invitation e-mails (COLLAB-02): one switch for both directions, on unless the person turned it off.
  const mailLabel = el('label', 'checkbox-label');
  const mail = el('input');
  mail.type = 'checkbox';
  mail.id = 'invitation-emails';
  mail.checked = settings.email_notifications !== false;
  mail.setAttribute('aria-describedby', 'invitation-emails-help');
  mail.addEventListener('change', () => handlers.onEmails(mail.checked));
  mailLabel.append(mail, document.createTextNode(t('sharedWithMe.emails')));
  const mailHelp = el('p', 'form-hint', t('sharedWithMe.emailsHelp'));
  mailHelp.id = 'invitation-emails-help';

  const heading = el('h3', 'invitation-settings-heading', t('sharedWithMe.blockedOwners'));
  const list = el('ul', 'invitation-list');
  list.id = 'blocked-owners';
  for (const o of settings.owners) {
    const row = el('li', 'invitation');
    row.dataset['blockId'] = String(o.id);
    const unblock = el('button', 'btn btn-secondary btn-small', t('sharedWithMe.unblock'));
    unblock.type = 'button';
    unblock.setAttribute('aria-label', t('sharedWithMe.unblockFor', { owner: o.name }));
    unblock.addEventListener('click', () => { unblock.disabled = true; handlers.onUnblock(o.id, o.name); });
    row.append(el('p', 'invitation-text', o.name), unblock);
    list.append(row);
  }
  box.append(label, help, mailLabel, mailHelp, heading);
  if (settings.owners.length > 0) box.append(list);
  else box.append(el('p', 'form-hint', t('sharedWithMe.blockedNone')));
  return box;
}

/**
 * Fetch and show both parts. Failure leaves the section hidden: it is additive, never blocks the dashboard.
 * Resolves true when there is something to answer or open (an invitation, an ownership offer or a shared trip), so
 * the dashboard knows that "Plan your first trip" is not the whole story for this person (V4-01).
 */
export async function loadShared(api: SharedApi = realSharedApi): Promise<boolean> {
  const section = document.getElementById('shared-section');
  const invitationsBox = document.getElementById('invitations');
  const invitationsList = document.getElementById('invitations-list');
  const grid = document.getElementById('shared-grid');
  const status = document.getElementById('shared-status');
  if (!section || !invitationsBox || !invitationsList || !grid) return false;

  const say = (text: string): void => {
    if (status) status.textContent = text;
    announce(text);
  };

  let invitations: ApiInvitation[] = [];
  let shared: ApiSharedTrip[] = [];
  let settings: ApiInvitationSettings | null = null;
  // The switches and the ownership offers are extras: an older backend, or a failure here, never hides the
  // invitations. All four requests go out together (they were a chain of two waits).
  const extras = Promise.allSettled([api.getInvitationSettings(), api.getTransfers()]);
  try {
    [invitations, shared] = await Promise.all([api.getInvitations(), api.getSharedTrips()]);
  } catch {
    section.hidden = true;
    void extras;
    return false;
  }
  const [settingsResult, offersResult] = await extras;
  settings = settingsResult.status === 'fulfilled' ? settingsResult.value : null;
  let offers: ApiIncomingTransfer[] = offersResult.status === 'fulfilled' ? offersResult.value : [];

  // The ownership offers get their own list under the invitations, built here so the page markup does not change.
  document.getElementById('transfers')?.remove();
  const offersBox = el('div');
  offersBox.id = 'transfers';
  const offersHeading = el('h3', undefined, t('transfer.heading'));
  const offersList = el('ul', 'invitation-list');
  offersList.id = 'transfers-list';
  offersBox.append(offersHeading, offersList);
  invitationsBox.after(offersBox);

  const refreshVisibility = (): void => {
    invitationsBox.hidden = invitationsList.children.length === 0;
    offersBox.hidden = offersList.children.length === 0;
    const none = grid.children.length === 0;
    const blocking = settings !== null && (settings.block_all || settings.owners.length > 0 || settings.email_notifications === false);
    section.hidden = invitationsBox.hidden && offersBox.hidden && none && !blocking;
  };

  /** The confirmation that says what changes, then the one request. The trip changes hands only if it succeeds. */
  const reviewOffer = (offer: ApiIncomingTransfer, opener: HTMLElement): void => {
    const from = offer.from_name;
    openTransferDialog({
      title: t('transfer.acceptTitle', { trip: offer.trip_name }),
      lead: [t('transfer.acceptLead', { from })],
      consequencesTitle: t('transfer.ifYouAccept'),
      consequences: [
        t('transfer.a.roles', { from }),
        t('transfer.a.private', { from }),
        t('transfer.a.links'),
        t('transfer.a.invites'),
        t('transfer.a.delete'),
      ],
      confirmLabel: t('transfer.acceptConfirm'),
      busyLabel: t('transfer.acceptBusy'),
      onConfirm: () => api.answerTransfer(offer.trip_id, 'accept'),
      errorText: (err) => {
        const status = (err as { status?: number } | null)?.status;
        if (status === 410) return t('transfer.expired', { trip: offer.trip_name });
        if (status === 404) return t('transfer.gone');
        return t('transfer.acceptFailed');
      },
      onDone: () => {
        // The trip is the person's own now: say so, point at it, and take it out of Shared with me.
        offers = offers.filter((o) => o.trip_id !== offer.trip_id);
        // The server sends numeric ids although the type says string: compare as text.
        shared = shared.filter((s) => String(s.id) !== String(offer.trip_id));
        renderGrid();
        const row = offersList.querySelector(`[data-trip-id="${offer.trip_id}"]`);
        const done = el('li', 'invitation');
        const link = el('a', 'btn btn-secondary btn-small', t('transfer.openTrip'));
        link.href = tripHref({ tripId: String(offer.trip_id) });
        link.setAttribute('aria-label', t('transfer.openTripFor', { trip: offer.trip_name }));
        done.append(el('p', 'invitation-text', t('transfer.accepted', { trip: offer.trip_name })), link);
        if (row) row.replaceWith(done); else offersList.append(done);
        say(t('transfer.accepted', { trip: offer.trip_name }));
        refreshVisibility();
        link.focus();
      },
      opener,
    });
  };

  const renderOffers = (): void => {
    renderTransfers(offersList, offers, {
      review: reviewOffer,
      decline: (offer, row) => {
        row.querySelectorAll('button').forEach((b) => { b.disabled = true; });
        api.answerTransfer(offer.trip_id, 'decline')
          .then(() => {
            row.remove();
            offers = offers.filter((o) => o.trip_id !== offer.trip_id);
            say(t('transfer.declined', { trip: offer.trip_name }));
            refreshVisibility();
          })
          .catch(() => {
            row.querySelectorAll('button').forEach((b) => { b.disabled = false; });
            say(t('transfer.answerFailed'));
          });
      },
    });
  };

  const renderGrid = (): void => {
    grid.replaceChildren(...shared.map((s) => renderSharedTripCard(s, (trip, card) => {
      api.leaveTrip(trip.id)
        .then(() => {
          shared = shared.filter((s) => String(s.id) !== String(trip.id));
          card.remove();
          say(t('sharedWithMe.left', { trip: trip.name }));
          refreshVisibility();
          document.getElementById('shared-heading')?.focus();
        })
        .catch(() => say(t('sharedWithMe.leaveFailed', { trip: trip.name })));
    })));
  };

  /** Reload invitations and switches after a block or an unblock: the server decides which invitations went. */
  const reloadInvitationsAndSettings = async (): Promise<void> => {
    try { invitations = await api.getInvitations(); } catch { /* the list refreshes on the next visit */ }
    try { settings = await api.getInvitationSettings(); } catch { /* idem */ }
    renderInvitationList();
    renderSettings();
    refreshVisibility();
  };

  const renderSettings = (): void => {
    document.getElementById('invitation-settings')?.remove();
    if (!settings) return;
    section.append(renderInvitationSettings(settings, {
      onBlockAll: (value) => {
        api.setBlockAll(value)
          .then(async (next) => {
            settings = next;
            say(t(value ? 'sharedWithMe.blockAllOn' : 'sharedWithMe.blockAllOff'));
            await reloadInvitationsAndSettings();
          })
          .catch(() => {
            const box = document.getElementById('block-all-invitations') as HTMLInputElement | null;
            if (box) box.checked = !value;
            say(t('sharedWithMe.blockAllFailed'));
          });
      },
      onEmails: (value) => {
        api.setEmails(value)
          .then((next) => {
            settings = next;
            say(t(value ? 'sharedWithMe.emailsOn' : 'sharedWithMe.emailsOff'));
          })
          .catch(() => {
            const box = document.getElementById('invitation-emails') as HTMLInputElement | null;
            if (box) box.checked = !value;
            say(t('sharedWithMe.blockAllFailed'));
          });
      },
      onUnblock: (blockId, ownerName) => {
        api.unblockOwner(blockId)
          .then(async () => {
            say(t('sharedWithMe.unblocked', { owner: ownerName }));
            await reloadInvitationsAndSettings();
            document.getElementById('invitation-settings')?.querySelector('summary')?.focus();
          })
          .catch(() => {
            renderSettings();
            say(t('sharedWithMe.unblockFailed', { owner: ownerName }));
          });
      },
    }));
  };

  const renderInvitationList = (): void => {
    renderInvitations(invitationsList, invitations, (inv, answer, row) => {
      row.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      const request = answer === 'block' ? api.blockInviter(inv.id) : api.answerInvitation(inv.id, answer);
      request
        .then(async () => {
          if (answer === 'block') {
            say(t('sharedWithMe.blocked', { inviter: inv.invited_by_name }));
            await reloadInvitationsAndSettings();
            document.getElementById('shared-heading')?.focus();
            return;
          }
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
          say(answer === 'block' ? t('sharedWithMe.blockFailed', { inviter: inv.invited_by_name }) : t('sharedWithMe.answerFailed'));
        });
    });
  };

  renderInvitationList();
  renderOffers();
  renderSettings();
  renderGrid();
  refreshVisibility();
  return invitations.length > 0 || offers.length > 0 || shared.length > 0;
}
