import { describe, it, expect, vi, beforeEach } from 'vitest';
import { accessOf, readOnlyReason, ROLE_LABEL } from '@/modules/collaboration';
import { enforceReadOnly, lockControls, READONLY_NOTE_ID } from '@/pages/trip-edit/ui/readOnly';
import { inviteSentText, inviteErrorText, mountCollaboratorsPanel } from '@/pages/trip-edit/views/collaboratorsPanel';
import { renderEmptyState, renderNoOwnTrips } from '@/pages/tripCards';
import { invitationSentence, loadShared, renderSharedTripCard, type SharedApi } from '@/pages/sharedTrips';
import { __resetTransferDialogForTests } from '@/pages/transferDialog';
import { mountShareView } from '@/pages/trip-edit/views/shareView';
import { mountTripView } from '@/pages/trip-edit/views/tripView';
import { EditorStore, type EditorApi } from '@/pages/trip-edit/store';
import { SaveQueue } from '@/pages/trip-edit/saveQueue';
import { PlaceSearch } from '@/pages/trip-edit/placeSearch';
import type { CollaboratorsApi, ViewCtx } from '@/pages/trip-edit/views/types';
import type { ApiIncomingTransfer, ApiInvitation, ApiInvitationSettings, ApiSharedTrip } from '@/api/client';
import type { ApiTrip } from '@/types';

beforeEach(() => { document.body.innerHTML = ''; __resetTransferDialogForTests(); });
const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); };

describe('accessOf', () => {
  it('a trip without a role is the owner\'s (older backend, new trip)', () => {
    const a = accessOf({});
    expect(a.role).toBe('owner');
    expect(a.isOwner && !a.readOnly && a.can('delete_trip') && a.can('share')).toBe(true);
    expect(accessOf(null).can('manage_collaborators')).toBe(true);
  });

  it('an editor edits content only; a viewer only reads', () => {
    const e = accessOf({ role: 'editor' });
    expect(e.readOnly).toBe(false);
    expect(['edit_trip', 'share', 'manage_collaborators', 'delete_trip'].some((p) => e.can(p as 'share'))).toBe(false);
    const v = accessOf({ role: 'viewer' });
    expect(v.readOnly).toBe(true);
    expect(v.can('read') && !v.can('edit_content')).toBe(true);
  });

  it('trusts the permissions the server sent', () => {
    expect(accessOf({ role: 'editor', permissions: ['read'] }).readOnly).toBe(true);
  });

  it('reads the reason in words, only when read only', () => {
    expect(readOnlyReason({ role: 'editor' })).toBeNull();
    expect(readOnlyReason({ role: 'viewer', owner_name: 'Maria' })).toMatch(/^View only\. .*Viewer.*belongs to Maria\. Ask Maria for the Editor role/);
    // Without the owner's name the sentence still reads whole (no "which is owned" cut short).
    const anon = readOnlyReason({ role: 'viewer' })!;
    expect(anon).not.toMatch(/owned|undefined|\{/);
    expect(anon).toMatch(/Ask the owner for the Editor role/);
    expect(ROLE_LABEL.viewer).toBe('Viewer');
  });
});

describe('read-only editor', () => {
  it('disables editing controls with a visible reason, keeps navigation, and locks rows added later', async () => {
    const host = document.createElement('div');
    host.innerHTML = `<input id="a"><select id="b"></select><button id="del">Delete</button>
      <button id="day-chips-x" data-allow-readonly>Day 1</button><button data-role="toggle">Details</button>
      <input id="ro" readonly value="link">`;
    document.body.append(host);
    const stop = enforceReadOnly(host, 'View only. Ask the owner.');

    const note = document.getElementById(READONLY_NOTE_ID)!;
    expect(note.textContent).toContain('View only.');
    expect(note.getAttribute('role')).toBe('note');
    // Fields stay as disabled values; actions a Viewer cannot use are hidden, not shown disabled (V4-01).
    for (const id of ['a', 'b']) {
      const c = document.getElementById(id) as HTMLInputElement;
      expect(c.disabled).toBe(true);
      expect(c.getAttribute('aria-describedby')).toBe(READONLY_NOTE_ID);
    }
    expect((document.getElementById('del') as HTMLButtonElement).hidden).toBe(true);
    expect((document.getElementById('day-chips-x') as HTMLButtonElement).hidden).toBe(false);
    expect((document.getElementById('day-chips-x') as HTMLButtonElement).disabled).toBe(false);
    expect((host.querySelector('[data-role="toggle"]') as HTMLButtonElement).disabled).toBe(false);
    expect((document.getElementById('ro') as HTMLInputElement).disabled).toBe(false);

    const late = document.createElement('textarea');
    host.append(late);
    await flush();
    expect(late.disabled).toBe(true);
    stop();
  });

  it('lockControls leaves the note itself alone', () => {
    const host = document.createElement('div');
    host.append(Object.assign(document.createElement('div'), { id: READONLY_NOTE_ID }));
    lockControls(host);
    expect(host.querySelector('button')).toBeNull();
  });
});

describe('collaborators panel (owner)', () => {
  const list = [
    { id: 1, name: 'Ana', email: 'ana@example.com', role: 'editor' as const, status: 'accepted' as const },
    { id: 2, name: 'Bo', email: 'bo@example.com', role: 'viewer' as const, status: 'pending' as const },
  ];
  function api(over: Partial<CollaboratorsApi> = {}): CollaboratorsApi {
    return {
      list: vi.fn(async () => ({ role: 'owner' as const, owner_name: 'Me', collaborators: list.map((c) => ({ ...c })) })),
      invite: vi.fn(async () => {}),
      setRole: vi.fn(async () => {}),
      resend: vi.fn(async () => {}),
      offerTransfer: vi.fn(async () => {}),
      cancelTransfer: vi.fn(async () => {}),
      remove: vi.fn(async () => {}),
      ...over,
    };
  }

  it('lists people with role and state in words, and renders hostile names as text', async () => {
    const a = api({ list: vi.fn(async () => ({ role: 'owner' as const, owner_name: 'Me', collaborators: [{ ...list[1]!, name: '<img src=x onerror=alert(1)>' }] })) });
    const p = mountCollaboratorsPanel(a, '7');
    document.body.append(p.el);
    await flush();
    expect(document.querySelector('#collab-list img')).toBeNull();
    expect(document.querySelector('.te-collab-state')!.textContent).toBe('Pending: has not accepted yet');
    expect((document.querySelector('.te-collab-role') as HTMLSelectElement).getAttribute('aria-label')).toMatch(/^Role of /);
  });

  it('invites with the chosen role and answers the same sentence whatever happens to the address', async () => {
    const a = api();
    const p = mountCollaboratorsPanel(a, '7');
    document.body.append(p.el);
    await flush();
    (document.getElementById('collab-email') as HTMLInputElement).value = ' New@Example.com ';
    (document.getElementById('collab-role') as HTMLSelectElement).value = 'editor';
    document.getElementById('collab-form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await flush();
    expect(a.invite).toHaveBeenCalledWith('7', 'New@Example.com', 'editor');
    expect(document.getElementById('collab-status')!.textContent).toBe(inviteSentText());
    expect(inviteSentText()).toMatch(/if that person has an account/i);
    expect((document.getElementById('collab-email') as HTMLInputElement).value).toBe('');
  });

  it('shows the invitation at once after sending, and never says "Nobody else" while the list is being fetched', async () => {
    let calls = 0;
    const a = api({
      list: vi.fn(async () => {
        calls++;
        return { role: 'owner' as const, owner_name: 'Me', collaborators: calls === 1 ? [] : [{ id: 9, name: 'Cy', email: 'cy@example.com', role: 'viewer' as const, status: 'pending' as const, expires_at: '2030-01-01T00:00:00Z' }] };
      }),
    });
    document.body.append(mountCollaboratorsPanel(a, '7').el);
    await flush();
    expect(document.getElementById('collab-empty')!.hidden).toBe(false);
    (document.getElementById('collab-email') as HTMLInputElement).value = 'cy@example.com';
    document.getElementById('collab-form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await flush();
    expect(a.list).toHaveBeenCalledTimes(2);
    expect(document.getElementById('collab-empty')!.hidden).toBe(true);
    expect(document.querySelector('#collab-list .te-collab-state')!.textContent).toBe('Pending: has not accepted yet');
    expect(document.getElementById('collab-list')!.textContent).toContain('cy@example.com');
  });

  it('inviting your own address is refused in words (422 invite_self); other failures keep their words', async () => {
    const a = api({ invite: vi.fn(async () => { throw Object.assign(new Error('x'), { status: 422, code: 'invite_self' }); }) });
    document.body.append(mountCollaboratorsPanel(a, '7').el);
    await flush();
    (document.getElementById('collab-email') as HTMLInputElement).value = 'me@example.com';
    document.getElementById('collab-form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await flush();
    expect(document.getElementById('collab-status')!.textContent).toMatch(/cannot invite yourself/i);
    expect(inviteErrorText(422, 'invite_self')).toMatch(/yourself/);
    expect(inviteErrorText(422)).toMatch(/valid e-mail/);
    expect(inviteSentText()).toMatch(/waits 14 days/i);
  });

  it('refuses an empty address without calling the server, and explains each failure in words', async () => {
    const a = api();
    document.body.append(mountCollaboratorsPanel(a, '7').el);
    await flush();
    document.getElementById('collab-form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(a.invite).not.toHaveBeenCalled();
    expect(document.getElementById('collab-email')!.getAttribute('aria-invalid')).toBe('true');
    expect(inviteErrorText(409)).toMatch(/limit/);
    expect(inviteErrorText(422)).toMatch(/valid e-mail/);
    expect(inviteErrorText(429)).toMatch(/Wait/);
    expect(inviteErrorText(undefined)).toMatch(/connection/);
  });

  it('changes a role and removes a person, and reverts the select when the change fails', async () => {
    const a = api({ setRole: vi.fn(async () => { throw new Error('x'); }) });
    document.body.append(mountCollaboratorsPanel(a, '7').el);
    await flush();
    const select = document.querySelector('.te-collab-role') as HTMLSelectElement;
    select.value = 'viewer';
    select.dispatchEvent(new Event('change'));
    await flush();
    expect(a.setRole).toHaveBeenCalledWith('7', 1, 'viewer');
    expect(select.value).toBe('editor');
    expect(document.getElementById('collab-status')!.textContent).toMatch(/Could not change/);

    (document.querySelector('.te-collab-row .btn-danger') as HTMLButtonElement).click();
    await flush();
    expect(a.remove).toHaveBeenCalledWith('7', 1);
  });

  it('shows an expired invitation as Expired in words with a Resend that names the person, and a live one with its date', async () => {
    const a = api({
      list: vi.fn(async () => ({
        role: 'owner' as const,
        owner_name: 'Me',
        collaborators: [
          { id: 2, name: 'Bo', email: 'bo@example.com', role: 'viewer' as const, status: 'pending' as const, expired: true, expires_at: '2026-01-01T00:00:00.000Z' },
          { id: 3, name: 'Cy', email: 'cy@example.com', role: 'viewer' as const, status: 'pending' as const, expired: false, expires_at: '2099-01-01T00:00:00.000Z' },
        ],
      })),
    });
    document.body.append(mountCollaboratorsPanel(a, '7').el);
    await flush();
    const rows = [...document.querySelectorAll('.te-collab-row')];
    expect(rows[0]!.querySelector('.te-collab-state')!.textContent).toBe('Expired: the invitation ran out');
    expect(rows[0]!.querySelector('.te-collab-state')!.classList.contains('te-tag')).toBe(true);
    const resend = rows[0]!.querySelector('button.btn-secondary') as HTMLButtonElement;
    expect(resend.textContent).toBe('Resend');
    expect(resend.getAttribute('aria-label')).toBe('Resend the invitation to Bo');
    // A live pending invitation has no Resend and says until when it is valid.
    expect([...rows[1]!.querySelectorAll('button')].some((b) => b.textContent === 'Resend')).toBe(false);
    expect(rows[1]!.querySelector('.te-collab-state')!.textContent).toBe('Pending: has not accepted yet');
    expect(rows[1]!.textContent).toMatch(/Valid until/);
  });

  it('Resend calls the server for that person, announces it and reloads; a failure is said in words and the button comes back', async () => {
    const expired = { id: 2, name: 'Bo', email: 'bo@example.com', role: 'viewer' as const, status: 'pending' as const, expired: true };
    const resend = vi.fn(async () => {});
    const a = api({ list: vi.fn(async () => ({ role: 'owner' as const, owner_name: 'Me', collaborators: [{ ...expired }] })), resend });
    document.body.append(mountCollaboratorsPanel(a, '7').el);
    await flush();
    (document.querySelector('.te-collab-row button.btn-secondary') as HTMLButtonElement).click();
    await flush();
    expect(resend).toHaveBeenCalledWith('7', 2);
    expect(document.getElementById('collab-status')!.textContent).toBe('The invitation to Bo was sent again.');
    expect(a.list).toHaveBeenCalledTimes(2);

    const failing = api({
      list: vi.fn(async () => ({ role: 'owner' as const, owner_name: 'Me', collaborators: [{ ...expired }] })),
      resend: vi.fn(async () => { throw Object.assign(new Error('x'), { status: 409 }); }),
    });
    document.body.innerHTML = '';
    document.body.append(mountCollaboratorsPanel(failing, '7').el);
    await flush();
    const btn = document.querySelector('.te-collab-row button.btn-secondary') as HTMLButtonElement;
    btn.click();
    await flush();
    expect(btn.disabled).toBe(false);
    expect(document.getElementById('collab-status')!.textContent).toMatch(/limit/);
  });

  it('offers Try again when the list cannot load', async () => {
    const a = api({ list: vi.fn(async () => { throw new Error('x'); }) });
    document.body.append(mountCollaboratorsPanel(a, '7').el);
    await flush();
    expect((document.getElementById('collab-retry') as HTMLElement).hidden).toBe(false);
    expect(document.getElementById('collab-load')!.textContent).toMatch(/Could not load/);
  });
});

// ---------------------------------------------------------------------------

const baseTrip = (over: Partial<ApiTrip> = {}): ApiTrip => ({
  id: '1', user_id: '1', name: 'T', description: null, start_date: '2026-02-22', end_date: '2026-02-24',
  cover_image_url: null, is_public: false, public_slug: null, destinations: [], ...over,
});

function editorCtx(trip: ApiTrip, collaborators?: CollaboratorsApi) {
  const api = new Proxy({}, { get: () => vi.fn(async () => ({ id: 1 })) }) as unknown as EditorApi;
  const store = new EditorStore(trip, api, new SaveQueue({ retryDelaysMs: [] }), { debounceMs: 10 });
  const ctx: ViewCtx = {
    store, access: accessOf(trip), ...(collaborators ? { collaborators } : {}), go: vi.fn(),
    createSearch: () => new PlaceSearch({ search: async () => [], mode: 'direct' }),
    pickOnMap: vi.fn(), isPicking: () => false, focusOnMap: vi.fn(), isNew: false,
    createTrip: vi.fn(async () => {}),
    tripPageUrl: (id) => `https://x/trip.html?tripId=${id}`,
    publicPageUrl: (s) => `https://x/trip.html?slug=${s}`,
    copyText: vi.fn(async () => true), highlight: vi.fn(), confirmDeleteTrip: vi.fn(),
  };
  return ctx;
}

describe('editor views by role', () => {
  const collabApi: CollaboratorsApi = {
    list: vi.fn(async () => ({ role: 'owner' as const, owner_name: 'Me', collaborators: [] })),
    invite: vi.fn(), setRole: vi.fn(), resend: vi.fn(), offerTransfer: vi.fn(), cancelTransfer: vi.fn(), remove: vi.fn(),
  };

  it('the owner sees the visibility toggle, the collaborators panel and the danger zone', () => {
    const ctx = editorCtx(baseTrip({ role: 'owner' }), collabApi);
    document.body.append(mountShareView(ctx).el, mountTripView(ctx).el);
    expect(document.getElementById('trip-public')).not.toBeNull();
    expect(document.getElementById('share-checklist')!.isConnected).toBe(true); // "Before you share" is the owner's
    expect(document.getElementById('collaborators-panel')).not.toBeNull();
    expect(document.getElementById('danger-zone')).not.toBeNull();
  });

  it('an editor has no sharing, no panel and no delete; owner-only reasons are written out; trip facts are locked', () => {
    const ctx = editorCtx(baseTrip({ role: 'editor' }), collabApi);
    document.body.append(mountShareView(ctx).el, mountTripView(ctx).el);
    expect(document.getElementById('trip-public')).toBeNull();
    expect(document.getElementById('share-checklist')).toBeNull(); // only the owner can share: no "Before you share"
    expect(document.body.textContent).not.toMatch(/Before you share/);
    expect(document.getElementById('collaborators-panel')).toBeNull();
    expect(document.getElementById('danger-zone')).toBeNull();
    expect(document.getElementById('share-owner-only')!.textContent).toMatch(/Only the owner/);
    const name = document.getElementById('trip-name') as HTMLInputElement;
    expect(name.disabled).toBe(true);
    expect(document.getElementById(name.getAttribute('aria-describedby')!)!.textContent).toMatch(/Only the owner can change the name/);
  });

  it('the panel is not offered without the API (tests, new trip)', () => {
    const ctx = editorCtx(baseTrip({ role: 'owner' }));
    document.body.append(mountShareView(ctx).el);
    expect(document.getElementById('collaborators-panel')).toBeNull();
  });
});

// ---------------------------------------------------------------------------

const shared = (over: Partial<ApiSharedTrip> = {}): ApiSharedTrip => ({
  ...baseTrip({ id: '9', name: 'Japan' }), role: 'viewer', owner_name: 'Maria', ...over,
});
const inv: ApiInvitation = { id: 5, trip_id: 9, trip_name: 'Japan', role: 'editor', invited_by_name: 'Maria', created_at: '2026-01-01T00:00:00Z' };

function sharedDom() {
  document.body.innerHTML = `<section id="shared-section" hidden><h2 id="shared-heading" tabindex="-1"></h2>
    <div id="invitations" hidden><ul id="invitations-list"></ul></div><div id="shared-grid"></div><p id="shared-status"></p></section>`;
}
const fakeApi = (over: Partial<SharedApi> = {}): SharedApi => ({
  getInvitations: vi.fn(async () => [inv]),
  getSharedTrips: vi.fn(async () => [shared()]),
  answerInvitation: vi.fn(async () => {}),
  leaveTrip: vi.fn(async () => {}),
  getInvitationSettings: vi.fn(async () => ({ block_all: false, owners: [] })),
  setBlockAll: vi.fn(async (blockAll: boolean) => ({ block_all: blockAll, owners: [] })),
  setEmails: vi.fn(async (on: boolean) => ({ block_all: false, email_notifications: on, owners: [] })),
  blockInviter: vi.fn(async () => {}),
  unblockOwner: vi.fn(async () => {}),
  getTransfers: vi.fn(async () => []),
  answerTransfer: vi.fn(async () => {}),
  ...over,
});

describe('dashboard: Shared with me', () => {
  it('says who invited you, to what and as which role', () => {
    expect(invitationSentence(inv)).toBe('Maria invited you to “Japan” as Editor.');
  });

  it('shows the invitation and the shared trip with owner and role in words', async () => {
    sharedDom();
    await loadShared(fakeApi());
    expect((document.getElementById('shared-section') as HTMLElement).hidden).toBe(false);
    expect(document.querySelector('.invitation-text')!.textContent).toContain('as Editor');
    expect(document.querySelector('.trip-card-shared')!.textContent).toBe('Shared by Maria. View only.');
    expect(document.querySelector('.invitation button')!.getAttribute('aria-label')).toBe('Accept the invitation to Japan');
  });

  it('says whether there is anything to answer or open, so the dashboard can drop "Plan your first trip"', async () => {
    sharedDom();
    expect(await loadShared(fakeApi())).toBe(true);
    expect(await loadShared(fakeApi({ getInvitations: vi.fn(async () => []), getSharedTrips: vi.fn(async () => []) }))).toBe(false);
    expect(await loadShared(fakeApi({ getSharedTrips: vi.fn(async () => { throw new Error('x'); }) }))).toBe(false);
  });

  it('with no trips of your own but others\' content: one quiet line, no "Plan your first trip" heading', () => {
    const grid = document.createElement('div');
    renderNoOwnTrips(grid, vi.fn());
    expect(grid.querySelector('h2')).toBeNull();
    expect(grid.textContent).not.toMatch(/Plan your first trip/);
    expect(grid.querySelector('#empty-state-create-btn')).not.toBeNull();
    const full = document.createElement('div');
    renderEmptyState(full, vi.fn());
    expect(full.querySelector('h2')!.textContent).toBe('Plan your first trip');
  });

  it('stays hidden when there is nothing, or when loading fails', async () => {
    sharedDom();
    await loadShared(fakeApi({ getInvitations: vi.fn(async () => []), getSharedTrips: vi.fn(async () => []) }));
    expect((document.getElementById('shared-section') as HTMLElement).hidden).toBe(true);
    await loadShared(fakeApi({ getSharedTrips: vi.fn(async () => { throw new Error('x'); }) }));
    expect((document.getElementById('shared-section') as HTMLElement).hidden).toBe(true);
  });

  it('accepting answers the server, removes the invitation and refreshes the trips', async () => {
    sharedDom();
    const api = fakeApi();
    await loadShared(api);
    (document.querySelector('.invitation .btn-primary') as HTMLButtonElement).click();
    await flush();
    expect(api.answerInvitation).toHaveBeenCalledWith(5, 'accept');
    expect(document.querySelector('.invitation')).toBeNull();
    expect(api.getSharedTrips).toHaveBeenCalledTimes(2);
    expect(document.getElementById('shared-status')!.textContent).toMatch(/You joined/);
  });

  it('declining removes it; a failed answer re-enables the buttons and says why in words', async () => {
    sharedDom();
    const api = fakeApi({ answerInvitation: vi.fn(async () => { throw new Error('x'); }) });
    await loadShared(api);
    (document.querySelector('.invitation .btn-secondary') as HTMLButtonElement).click();
    await flush();
    expect((document.querySelector('.invitation .btn-primary') as HTMLButtonElement).disabled).toBe(false);
    expect(document.getElementById('shared-status')!.textContent).toMatch(/withdrawn/);
  });

  it('an invitation that expired while the page was open says so, leaves the list and does not offer a retry', async () => {
    sharedDom();
    const api = fakeApi({
      getSharedTrips: vi.fn(async () => []),
      answerInvitation: vi.fn(async () => { throw Object.assign(new Error('x'), { status: 410, code: 'invitation_expired' }); }),
    });
    await loadShared(api);
    (document.querySelector('.invitation .btn-primary') as HTMLButtonElement).click();
    await flush();
    expect(document.querySelector('.invitation')).toBeNull();
    expect(document.getElementById('shared-status')!.textContent).toBe('The invitation to “Japan” has expired. Ask the owner to send it again.');
    expect((document.getElementById('shared-section') as HTMLElement).hidden).toBe(true);
  });

  it('leaving asks to confirm first, then calls the server and removes the card', async () => {
    sharedDom();
    const api = fakeApi({ getInvitations: vi.fn(async () => []) });
    await loadShared(api);
    const leave = document.querySelector('.trip-card-leave') as HTMLButtonElement;
    leave.click();
    expect(api.leaveTrip).not.toHaveBeenCalled();
    expect(leave.textContent).toMatch(/^Confirm/);
    leave.click();
    await flush();
    expect(api.leaveTrip).toHaveBeenCalledWith('9');
    expect(document.querySelector('.trip-card-leave')).toBeNull();
    expect((document.getElementById('shared-section') as HTMLElement).hidden).toBe(true);
  });

  it('a shared card renders hostile owner and trip names as text', () => {
    const card = renderSharedTripCard(shared({ name: '<b>x</b>', owner_name: '<i>y</i>' }), () => {});
    expect(card.querySelector('b, i')).toBeNull();
    expect(card.textContent).toContain('<i>y</i>');
  });
});

describe('dashboard: stop inviting me (COLLAB-02)', () => {
  const blockedSettings: ApiInvitationSettings = { block_all: false, owners: [{ id: 3, name: 'Maria', created_at: '2026-01-01T00:00:00Z' }] };

  it('each invitation offers "Decline and block NAME", named, next to Accept and Decline', async () => {
    sharedDom();
    await loadShared(fakeApi());
    const buttons = [...document.querySelectorAll('.invitation button')].map((b) => b.textContent);
    expect(buttons).toEqual(['Accept', 'Decline', 'Decline and block Maria']);
  });

  it('blocking calls the server, says so in words, and reloads the invitations the server kept', async () => {
    sharedDom();
    const getInvitations = vi.fn().mockResolvedValueOnce([inv]).mockResolvedValue([]);
    const getInvitationSettings = vi.fn().mockResolvedValueOnce({ block_all: false, owners: [] }).mockResolvedValue(blockedSettings);
    const api = fakeApi({ getInvitations, getInvitationSettings, getSharedTrips: vi.fn(async () => []) });
    await loadShared(api);
    (document.querySelectorAll('.invitation button')[2] as HTMLButtonElement).click();
    await flush();
    expect(api.blockInviter).toHaveBeenCalledWith(5);
    expect(document.getElementById('shared-status')!.textContent).toBe('Invitation declined. Maria can no longer invite you.');
    expect(document.querySelector('#invitations-list .invitation')).toBeNull();
    // The section stays: the blocked person is listed with an Unblock.
    expect((document.getElementById('shared-section') as HTMLElement).hidden).toBe(false);
    expect(document.querySelector('#blocked-owners .invitation-text')!.textContent).toBe('Maria');
  });

  it('a failed block re-enables the buttons and says which person it was about', async () => {
    sharedDom();
    const api = fakeApi({ blockInviter: vi.fn(async () => { throw new Error('x'); }) });
    await loadShared(api);
    (document.querySelectorAll('.invitation button')[2] as HTMLButtonElement).click();
    await flush();
    expect((document.querySelector('.invitation .btn-primary') as HTMLButtonElement).disabled).toBe(false);
    expect(document.getElementById('shared-status')!.textContent).toBe('Could not block Maria. Try again.');
  });

  it('the switch is a labelled checkbox with its consequence written next to it; turning it on tells the server and reloads', async () => {
    sharedDom();
    const getInvitations = vi.fn().mockResolvedValueOnce([inv]).mockResolvedValue([]);
    const setBlockAll = vi.fn(async (v: boolean) => ({ block_all: v, owners: [] }));
    const getInvitationSettings = vi.fn().mockResolvedValueOnce({ block_all: false, owners: [] }).mockResolvedValue({ block_all: true, owners: [] });
    await loadShared(fakeApi({ getInvitations, setBlockAll, getInvitationSettings }));

    const box = document.getElementById('block-all-invitations') as HTMLInputElement;
    expect(box.closest('label')!.textContent).toBe('Do not let anyone invite me to trips');
    expect(document.getElementById(box.getAttribute('aria-describedby')!)!.textContent).toMatch(/withdraws the invitations/);
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    await flush();
    expect(setBlockAll).toHaveBeenCalledWith(true);
    expect(document.getElementById('shared-status')!.textContent).toBe('Nobody can invite you to trips now.');
    expect(document.querySelector('#invitations-list .invitation')).toBeNull();
    expect((document.getElementById('block-all-invitations') as HTMLInputElement).checked).toBe(true);
  });

  it('a failed switch goes back to its old position and says so', async () => {
    sharedDom();
    await loadShared(fakeApi({ setBlockAll: vi.fn(async () => { throw new Error('x'); }) }));
    const box = document.getElementById('block-all-invitations') as HTMLInputElement;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    await flush();
    expect((document.getElementById('block-all-invitations') as HTMLInputElement).checked).toBe(false);
    expect(document.getElementById('shared-status')!.textContent).toBe('Could not change this setting. Try again.');
  });

  it('lists who is blocked with a named Unblock; unblocking says that withdrawn invitations are not restored', async () => {
    sharedDom();
    const getInvitationSettings = vi.fn().mockResolvedValueOnce(blockedSettings).mockResolvedValue({ block_all: false, owners: [] });
    const api = fakeApi({ getInvitations: vi.fn(async () => []), getSharedTrips: vi.fn(async () => []), getInvitationSettings });
    await loadShared(api);
    expect((document.getElementById('shared-section') as HTMLElement).hidden).toBe(false);
    const unblock = document.querySelector('#blocked-owners button') as HTMLButtonElement;
    expect(unblock.getAttribute('aria-label')).toBe('Unblock Maria');
    unblock.click();
    await flush();
    expect(api.unblockOwner).toHaveBeenCalledWith(3);
    expect(document.getElementById('shared-status')!.textContent).toMatch(/can invite you again.*not restored/);
    expect(document.querySelector('#invitation-settings p.form-hint:last-child')!.textContent).toBe('You have not blocked anyone.');
  });

  it('blocked names are shown as text, and the section stays hidden when nothing is shared, pending or blocked', async () => {
    sharedDom();
    await loadShared(fakeApi({ getInvitations: vi.fn(async () => []), getSharedTrips: vi.fn(async () => []) }));
    expect((document.getElementById('shared-section') as HTMLElement).hidden).toBe(true);
    sharedDom();
    await loadShared(fakeApi({
      getInvitations: vi.fn(async () => []), getSharedTrips: vi.fn(async () => []),
      getInvitationSettings: vi.fn(async () => ({ block_all: false, owners: [{ id: 1, name: '<img src=x onerror=alert(1)>', created_at: '2026-01-01T00:00:00Z' }] })),
    }));
    expect(document.querySelector('#blocked-owners img')).toBeNull();
    expect(document.querySelector('#blocked-owners .invitation-text')!.textContent).toBe('<img src=x onerror=alert(1)>');
  });

  it('the invitations still show when the settings cannot be loaded (older backend)', async () => {
    sharedDom();
    await loadShared(fakeApi({ getInvitationSettings: vi.fn(async () => { throw new Error('x'); }) }));
    expect(document.querySelector('.invitation')).not.toBeNull();
    expect(document.getElementById('invitation-settings')).toBeNull();
  });
});

describe('ownership transfer, owner side (COLLAB-02)', () => {
  const accepted = { id: 1, name: 'Ana', email: 'ana@example.com', role: 'editor' as const, status: 'accepted' as const };
  const viewer = { id: 4, name: 'Cy', email: 'cy@example.com', role: 'viewer' as const, status: 'accepted' as const };
  const pending = { id: 2, name: 'Bo', email: 'bo@example.com', role: 'viewer' as const, status: 'pending' as const, expired: false };
  const open = { to_name: 'Ana', collaborator_id: 1, expires_at: '2099-01-01T00:00:00.000Z', expired: false };

  function api(over: Partial<CollaboratorsApi> = {}, transfer: unknown = null): CollaboratorsApi {
    return {
      list: vi.fn(async () => ({ role: 'owner' as const, owner_name: 'Me', collaborators: [{ ...accepted }, { ...viewer }, { ...pending }], transfer: transfer as never })),
      invite: vi.fn(async () => {}),
      setRole: vi.fn(async () => {}),
      resend: vi.fn(async () => {}),
      offerTransfer: vi.fn(async () => {}),
      cancelTransfer: vi.fn(async () => {}),
      remove: vi.fn(async () => {}),
      ...over,
    };
  }
  const mount = async (a: CollaboratorsApi) => {
    document.body.innerHTML = '';
    document.body.append(mountCollaboratorsPanel(a, '7', () => 'Japan 2026').el);
    await flush();
  };
  const dialog = () => document.getElementById('transfer-dialog');

  it('offers ownership only to accepted members, and the button names the person', async () => {
    await mount(api());
    const rows = [...document.querySelectorAll('.te-collab-row')];
    const label = (row: Element) => [...row.querySelectorAll('button')].map((b) => b.textContent);
    expect(label(rows[0]!)).toContain('Offer ownership');
    expect(label(rows[1]!)).toContain('Offer ownership');
    expect(label(rows[2]!)).not.toContain('Offer ownership'); // a pending invitation is not a member yet
    expect(rows[0]!.querySelector('button.btn-secondary')!.getAttribute('aria-label')).toBe('Offer ownership of this trip to Ana');
  });

  it('the confirmation says what changes before anything is sent: roles, budget and bookings, links, invitations, deletion', async () => {
    const a = api();
    await mount(a);
    const opener = document.querySelector('.te-collab-row button.btn-secondary') as HTMLButtonElement;
    opener.click();
    const d = dialog()!;
    expect(d.querySelector('[role="alertdialog"]')!.getAttribute('aria-modal')).toBe('true');
    expect(d.querySelector('h2')!.textContent).toBe('Hand over “Japan 2026” to Ana?');
    const text = d.textContent!;
    expect(text).toMatch(/Nothing changes until they accept/);
    expect(text).toMatch(/expires after 14 days/);
    expect(text).toMatch(/Ana becomes the owner and you become an editor/);
    expect(text).toMatch(/budget and the booking reference codes are visible to the owner only, so they move to Ana and you stop seeing them/);
    expect(text).toMatch(/public link stops working and the trip becomes private/);
    expect(text).toMatch(/calendar link is switched off/);
    expect(text).toMatch(/Invitations that are still waiting are withdrawn/);
    expect(text).toMatch(/deletes their account later, the trip is deleted for everyone/);
    // Focus starts on the safe choice, and nothing was sent.
    expect(document.activeElement!.textContent).toBe('Cancel');
    expect(a.offerTransfer).not.toHaveBeenCalled();
  });

  it('Cancel and Escape close it without sending, and focus returns to the button', async () => {
    const a = api();
    await mount(a);
    const opener = document.querySelector('.te-collab-row button.btn-secondary') as HTMLButtonElement;
    opener.click();
    (dialog()!.querySelector('.btn-secondary') as HTMLButtonElement).click();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(opener);
    opener.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(dialog()).toBeNull();
    expect(a.offerTransfer).not.toHaveBeenCalled();
  });

  it('confirming sends the offer for that member, closes the dialog, says it in words and reloads the list', async () => {
    const a = api();
    await mount(a);
    (document.querySelector('.te-collab-row button.btn-secondary') as HTMLButtonElement).click();
    (dialog()!.querySelector('.btn-primary') as HTMLButtonElement).click();
    await flush();
    expect(a.offerTransfer).toHaveBeenCalledWith('7', 1);
    expect(dialog()).toBeNull();
    expect(document.getElementById('collab-status')!.textContent).toBe('Ownership offer sent to Ana. Nothing changes until they accept.');
    expect(a.list).toHaveBeenCalledTimes(2);
  });

  it('a failure stays in the dialog as an alert, in words, and the buttons come back', async () => {
    const a = api({ offerTransfer: vi.fn(async () => { throw Object.assign(new Error('x'), { status: 404 }); }) });
    await mount(a);
    (document.querySelector('.te-collab-row button.btn-secondary') as HTMLButtonElement).click();
    const confirm = dialog()!.querySelector('.btn-primary') as HTMLButtonElement;
    confirm.click();
    expect(confirm.getAttribute('aria-busy')).toBe('true');
    expect(confirm.disabled).toBe(true);
    await flush();
    expect(dialog()).not.toBeNull();
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toBe('This person is not an accepted member of the trip any more. Reload the list.');
    expect(confirm.disabled).toBe(false);
    expect(confirm.hasAttribute('aria-busy')).toBe(false);
    (dialog()!.querySelector('.btn-secondary') as HTMLButtonElement).click();
  });

  it('shows an open offer in words on the right row, with a note, and Withdraw calls the server', async () => {
    const a = api({}, open);
    await mount(a);
    const row = document.querySelector('.te-collab-row')!;
    expect(row.querySelector('.te-tag')!.textContent).toBe('Ownership offer sent');
    expect([...row.querySelectorAll('button')].map((b) => b.textContent)).toContain('Withdraw offer');
    expect([...row.querySelectorAll('button')].map((b) => b.textContent)).not.toContain('Offer ownership');
    expect(document.getElementById('collab-transfer-note')!.hidden).toBe(false);
    expect(document.getElementById('collab-transfer-note')!.textContent).toMatch(/^You offered this trip to Ana\. It stays yours until they accept/);
    // The other member still has the plain Offer button.
    expect([...document.querySelectorAll('.te-collab-row')[1]!.querySelectorAll('button')].map((b) => b.textContent)).toContain('Offer ownership');

    ([...row.querySelectorAll('button')].find((b) => b.textContent === 'Withdraw offer') as HTMLButtonElement).click();
    await flush();
    expect(a.cancelTransfer).toHaveBeenCalledWith('7');
    expect(document.getElementById('collab-status')!.textContent).toBe('The ownership offer to Ana was withdrawn.');
  });

  it('an expired offer says so and can be made again', async () => {
    await mount(api({}, { ...open, expired: true }));
    const row = document.querySelector('.te-collab-row')!;
    expect(row.querySelector('.te-tag')!.textContent).toBe('Ownership offer expired');
    expect([...row.querySelectorAll('button')].map((b) => b.textContent)).toEqual(expect.arrayContaining(['Offer again', 'Withdraw offer']));
    expect(document.getElementById('collab-transfer-note')!.hidden).toBe(true);
  });
});

describe('ownership transfer, recipient side (COLLAB-02)', () => {
  const offer: ApiIncomingTransfer = { trip_id: 9, trip_name: 'Japan', from_name: 'Maria', expires_at: '2099-01-01T00:00:00.000Z' };

  it('lists the offer with who, what and until when, and reaching it does not accept anything', async () => {
    sharedDom();
    const api = fakeApi({ getInvitations: vi.fn(async () => []), getSharedTrips: vi.fn(async () => []), getTransfers: vi.fn(async () => [offer]) });
    await loadShared(api);
    expect((document.getElementById('shared-section') as HTMLElement).hidden).toBe(false);
    expect(document.querySelector('#transfers h3')!.textContent).toBe('Ownership offers');
    expect(document.querySelector('#transfers-list .invitation-text')!.textContent).toMatch(/^Maria offered you ownership of “Japan”\. Valid until /);
    expect(api.answerTransfer).not.toHaveBeenCalled();
    expect(document.querySelector('#transfers-list button')!.getAttribute('aria-label')).toBe('Review the ownership offer for Japan');
  });

  it('the trip leaves Shared with me even when the server sends its id as a number (production does)', async () => {
    sharedDom();
    const api = fakeApi({ getInvitations: vi.fn(async () => []), getSharedTrips: vi.fn(async () => [shared({ id: 9 as unknown as string })]), getTransfers: vi.fn(async () => [offer]) });
    await loadShared(api);
    expect(document.querySelector('.trip-card-shared')).not.toBeNull();
    (document.querySelector('#transfers-list .btn-primary') as HTMLButtonElement).click();
    (document.getElementById('transfer-dialog')!.querySelector('.btn-primary') as HTMLButtonElement).click();
    await flush();
    expect(document.querySelector('.trip-card-shared')).toBeNull();
  });

  it('Review opens the confirmation with the consequences; accepting then calls the server and offers a link to the trip', async () => {
    sharedDom();
    const api = fakeApi({ getInvitations: vi.fn(async () => []), getSharedTrips: vi.fn(async () => [shared({ id: '9' })]), getTransfers: vi.fn(async () => [offer]) });
    await loadShared(api);
    (document.querySelector('#transfers-list .btn-primary') as HTMLButtonElement).click();
    const d = document.getElementById('transfer-dialog')!;
    expect(d.querySelector('h2')!.textContent).toBe('Become the owner of “Japan”?');
    expect(d.textContent).toMatch(/You become the owner and Maria becomes an editor/);
    expect(d.textContent).toMatch(/budget and the booking reference codes of the trip become yours, and Maria stops seeing them/);
    expect(d.textContent).toMatch(/If you delete your account later, the trip is deleted for everyone/);
    expect(api.answerTransfer).not.toHaveBeenCalled();

    (d.querySelector('.btn-primary') as HTMLButtonElement).click();
    await flush();
    expect(api.answerTransfer).toHaveBeenCalledWith(9, 'accept');
    expect(document.getElementById('transfer-dialog')).toBeNull();
    expect(document.getElementById('shared-status')!.textContent).toBe('You are now the owner of “Japan”.');
    const link = document.querySelector('#transfers-list a') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('trip.html?tripId=9');
    expect(link.getAttribute('aria-label')).toBe('Open Japan');
    // The trip left Shared with me.
    expect(document.querySelector('.trip-card-shared')).toBeNull();
  });

  it('an offer that expired or was withdrawn meanwhile is explained inside the dialog and nothing else changes', async () => {
    sharedDom();
    const answerTransfer = vi.fn(async () => { throw Object.assign(new Error('x'), { status: 410 }); });
    await loadShared(fakeApi({ getInvitations: vi.fn(async () => []), getSharedTrips: vi.fn(async () => []), getTransfers: vi.fn(async () => [offer]), answerTransfer }));
    (document.querySelector('#transfers-list .btn-primary') as HTMLButtonElement).click();
    (document.getElementById('transfer-dialog')!.querySelector('.btn-primary') as HTMLButtonElement).click();
    await flush();
    expect(document.getElementById('transfer-dialog')!.querySelector('[role="alert"]')!.textContent).toBe('The ownership offer for “Japan” has expired. Ask the owner to make it again.');
    expect(document.querySelector('#transfers-list .invitation-text')).not.toBeNull();
  });

  it('declining removes the row and says so; a failure brings the buttons back', async () => {
    sharedDom();
    const answerTransfer = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue(undefined);
    await loadShared(fakeApi({ getInvitations: vi.fn(async () => []), getSharedTrips: vi.fn(async () => []), getTransfers: vi.fn(async () => [offer]), answerTransfer }));
    (document.querySelector('#transfers-list .btn-secondary') as HTMLButtonElement).click();
    await flush();
    expect((document.querySelector('#transfers-list .btn-secondary') as HTMLButtonElement).disabled).toBe(false);
    expect(document.getElementById('shared-status')!.textContent).toMatch(/Could not answer the offer/);
    (document.querySelector('#transfers-list .btn-secondary') as HTMLButtonElement).click();
    await flush();
    expect(answerTransfer).toHaveBeenLastCalledWith(9, 'decline');
    expect(document.querySelector('#transfers-list .invitation')).toBeNull();
    expect(document.getElementById('shared-status')!.textContent).toBe('Ownership offer for “Japan” declined.');
    expect((document.getElementById('shared-section') as HTMLElement).hidden).toBe(true);
  });

  it('shows names as text and tolerates an older backend without the offers route', async () => {
    sharedDom();
    await loadShared(fakeApi({
      getTransfers: vi.fn(async () => [{ ...offer, from_name: '<img src=x onerror=alert(1)>', trip_name: '<b>x</b>' }]),
    }));
    expect(document.querySelector('#transfers-list img')).toBeNull();
    expect(document.querySelector('#transfers-list b')).toBeNull();
    sharedDom();
    await loadShared(fakeApi({ getTransfers: vi.fn(async () => { throw new Error('404'); }) }));
    expect(document.querySelector('#transfers-list .invitation')).toBeNull();
    expect(document.querySelector('#invitations-list .invitation')).not.toBeNull();
  });
});

describe('dashboard: invitation e-mails switch (COLLAB-02)', () => {
  it('is a labelled checkbox that is on unless the person turned it off, with what it does written next to it', async () => {
    sharedDom();
    await loadShared(fakeApi());
    const box = document.getElementById('invitation-emails') as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect(box.closest('label')!.textContent).toBe('E-mail me about invitations');
    expect(document.getElementById(box.getAttribute('aria-describedby')!)!.textContent).toMatch(/never signs you in or shares anything/);
    sharedDom();
    await loadShared(fakeApi({ getInvitationSettings: vi.fn(async () => ({ block_all: false, email_notifications: false, owners: [] })) }));
    expect((document.getElementById('invitation-emails') as HTMLInputElement).checked).toBe(false);
    expect((document.getElementById('invitation-settings') as HTMLDetailsElement).open).toBe(true);
  });

  it('turning it off tells the server and says so in words; a failure puts it back', async () => {
    sharedDom();
    const api = fakeApi();
    await loadShared(api);
    const box = document.getElementById('invitation-emails') as HTMLInputElement;
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    await flush();
    expect(api.setEmails).toHaveBeenCalledWith(false);
    expect(document.getElementById('shared-status')!.textContent).toBe('You will not get e-mails about invitations. They still appear here.');

    sharedDom();
    await loadShared(fakeApi({ setEmails: vi.fn(async () => { throw new Error('x'); }) }));
    const again = document.getElementById('invitation-emails') as HTMLInputElement;
    again.checked = false;
    again.dispatchEvent(new Event('change'));
    await flush();
    expect((document.getElementById('invitation-emails') as HTMLInputElement).checked).toBe(true);
    expect(document.getElementById('shared-status')!.textContent).toMatch(/Could not change this setting/);
  });

  it('keeps the section reachable when the only thing set is "no e-mails"', async () => {
    sharedDom();
    await loadShared(fakeApi({
      getInvitations: vi.fn(async () => []), getSharedTrips: vi.fn(async () => []),
      getInvitationSettings: vi.fn(async () => ({ block_all: false, email_notifications: false, owners: [] })),
    }));
    expect((document.getElementById('shared-section') as HTMLElement).hidden).toBe(false);
  });
});
