/**
 * Step 3 — review and share: a checklist of what makes the trip look like the
 * demo, public/private, the copyable public link, and a way to view the trip.
 */

import { plural, t as tr } from '@/i18n';
import { publishChecklist, tripSummary, type ChecklistItem } from '../model';
import { publishedPreview, previewSummary } from '../sharePreview';
import { h, icon, announce } from '../ui/h';
import { ownerOnlySharing } from '@/modules/collaboration';
import '@/styles/trip-edit-share.css';
import { mountCollaboratorsPanel } from './collaboratorsPanel';
import type { MountedView, View, ViewCtx } from './types';

const FIX_TARGET: Record<ChecklistItem['id'], View | null> = {
  name: { step: 'trip' },
  dates: { step: 'trip' },
  cities: { step: 'route' },
  places: { step: 'route' },
  located: { step: 'route' },
};

export function mountShareView(ctx: ViewCtx): MountedView {
  const { store } = ctx;

  const stats = h('p', { class: 'te-stats', id: 'share-stats' });
  const checklist = h('ul', { class: 'te-checklist', id: 'share-checklist' });

  const publicInput = h('input', { type: 'checkbox', id: 'trip-public', name: 'is_public' });
  const publicHint = h('p', { class: 'form-hint', id: 'trip-public-hint' });
  publicInput.setAttribute('aria-describedby', 'trip-public-hint');
  const linkInput = h('input', { type: 'text', readOnly: true, id: 'public-link', class: 'te-link-input', attrs: { 'aria-label': tr('editor.share.publicLink') } });
  const copyBtn = h('button', { type: 'button', class: 'btn btn-secondary', id: 'copy-link' }, icon('copy', 16), tr('editor.share.copyLink'));
  const copyStatus = h('p', { class: 'form-hint', id: 'copy-status', attrs: { role: 'status' } });
  const linkRow = h('div', { class: 'te-link-row', hidden: true }, linkInput, copyBtn);
  // F8: "stop sharing" is permanent for the link: the server issues a new address on every change.
  const stopBtn = h('button', { type: 'button', class: 'btn btn-secondary', id: 'stop-sharing', text: tr('editor.share.stop'), hidden: true });
  const stopHint = h('p', { class: 'form-hint', id: 'stop-sharing-hint', text: tr('editor.share.stopHint'), hidden: true });
  stopBtn.setAttribute('aria-describedby', 'stop-sharing-hint');

  // What the link shows (DP-02): notes and URLs are published too.
  const previewSummaryEl = h('p', { class: 'te-preview-summary', id: 'share-preview-summary' });
  const previewList = h('ul', { class: 'te-published-list', id: 'share-preview-list' });
  const previewBox = h('details', { class: 'te-published', id: 'share-preview' },
    h('summary', { text: tr('editor.share.whatShows') }),
    h('p', { class: 'form-hint', text: tr('editor.share.publishedAsTyped') }),
    previewSummaryEl,
    previewList);

  // Revoke the link: pausing keeps the same link, revoking replaces it for good.
  const revokeStatus = h('p', { class: 'form-hint', id: 'revoke-status', attrs: { role: 'status' } });
  const revokeBtn = h('button', { type: 'button', class: 'btn btn-danger', id: 'revoke-link', text: tr('editor.share.revoke') });
  const confirmText = h('p', { id: 'revoke-confirm-text', text: tr('editor.share.revokeConfirm') });
  const confirmBtn = h('button', { type: 'button', class: 'btn btn-danger btn-danger--filled', id: 'revoke-confirm', text: tr('editor.share.revokeYes') });
  const cancelBtn = h('button', { type: 'button', class: 'btn btn-secondary', id: 'revoke-cancel', text: tr('common.cancel') });
  const confirmBox = h('div', { class: 'te-revoke-confirm', id: 'revoke-confirm-box', hidden: true, attrs: { role: 'group', 'aria-labelledby': 'revoke-confirm-text' } },
    confirmText, h('div', { class: 'te-actions' }, cancelBtn, confirmBtn));

  const viewLink = h('a', { class: 'btn btn-primary', id: 'view-trip', text: tr('editor.share.viewTrip') });
  viewLink.setAttribute('href', ctx.tripPageUrl(store.trip.id));
  const trips = h('a', { class: 'btn btn-secondary', href: 'dashboard.html', text: tr('editor.share.backToTrips') });

  function setShared(shared: boolean): void {
    // The address changes with every switch, so never show the old one while the new one is being made.
    store.trip.public_slug = null;
    store.patchTrip({ is_public: shared }, true);
    announce(shared ? tr('editor.share.nowPublic') : tr('editor.share.stopped'));
    render();
  }

  publicInput.addEventListener('change', () => setShared(publicInput.checked));
  stopBtn.addEventListener('click', () => {
    setShared(false);
    publicInput.focus();
  });
  copyBtn.addEventListener('click', async () => {
    const ok = await ctx.copyText(linkInput.value);
    copyStatus.textContent = ok ? tr('editor.share.copied') : tr('editor.share.copyFailed');
    if (!ok) { linkInput.focus(); linkInput.select(); }
  });
  linkInput.addEventListener('focus', () => linkInput.select());

  revokeBtn.addEventListener('click', () => {
    confirmBox.hidden = false;
    revokeBtn.hidden = true;
    cancelBtn.focus(); // the safe choice first
  });
  cancelBtn.addEventListener('click', () => {
    confirmBox.hidden = true;
    revokeBtn.hidden = false;
    revokeBtn.focus();
  });
  confirmBtn.addEventListener('click', async () => {
    confirmBtn.disabled = true;
    cancelBtn.disabled = true;
    revokeStatus.textContent = tr('editor.share.revoking');
    try {
      await store.revokeShare();
      copyStatus.textContent = '';
      revokeStatus.textContent = tr('editor.share.revoked');
      announce(tr('editor.share.revokedAnnounce'));
    } catch {
      revokeStatus.textContent = tr('editor.share.revokeFailed');
    } finally {
      confirmBtn.disabled = false;
      cancelBtn.disabled = false;
      confirmBox.hidden = true;
      revokeBtn.hidden = false;
      revokeBtn.focus();
      render();
    }
  });

  function renderPreview(): void {
    const p = publishedPreview(store.trip);
    previewSummaryEl.textContent = previewSummary(p);
    previewList.replaceChildren();
    for (const item of [...p.notes, ...p.links]) {
      previewList.append(h('li', {},
        h('strong', { text: item.kind === 'note' ? tr('editor.share.noteKind') : tr('editor.share.linkKind') }),
        h('span', { class: 'te-published-where', text: `${item.where}: ` }),
        h('span', { class: 'te-published-text', text: item.text })));
    }
    if (previewList.childElementCount === 0) previewList.append(h('li', { text: tr('editor.share.noneListed') }));
  }

  function render(): void {
    const t = store.trip;
    const s = tripSummary(t);
    stats.textContent = tr('editor.share.stats', { destinations: plural('editor.count.destinations', s.cities), days: plural('editor.share.statDays', s.days), places: plural('editor.count.places', s.places) });

    checklist.replaceChildren();
    for (const item of publishChecklist(t)) {
      const target = FIX_TARGET[item.id];
      const li = h('li', { class: `te-check-item${item.done ? ' is-done' : ''}` },
        h('span', { class: 'te-check-mark', attrs: { 'aria-hidden': 'true' } }, item.done ? icon('check', 14) : null),
        h('span', { class: 'sr-only', text: item.done ? tr('editor.share.srDone') : item.optional ? tr('editor.share.srOptional') : tr('editor.share.srTodo') }),
        h('span', { class: 'te-check-text', text: item.text }),
        !item.done && target ? h('button', { type: 'button', class: 'btn-link', text: tr('editor.share.fix'), on: { click: () => ctx.go(target) } }) : null,
      );
      checklist.append(li);
    }

    renderPreview();
    publicInput.checked = t.is_public;
    const slug = t.public_slug;
    publicHint.textContent = t.is_public
      ? tr('editor.share.publicOn')
      : tr('editor.share.publicOff');
    stopBtn.hidden = !t.is_public;
    stopHint.hidden = !t.is_public;
    if (t.is_public && slug) {
      linkInput.value = ctx.publicPageUrl(slug);
      linkRow.hidden = false;
    } else if (t.is_public) {
      linkInput.value = '';
      linkRow.hidden = true;
      publicHint.textContent = tr('editor.share.creating');
    } else {
      linkRow.hidden = true;
      copyStatus.textContent = '';
    }
  }

  const canShare = ctx.access.can('share');
  const visibility = canShare
    ? [
        h('h3', { class: 'te-h3 te-card-title', text: tr('editor.share.visibility') }),
        h('div', { class: 'form-group form-group--checkbox te-check' },
          h('label', { class: 'checkbox-label' }, publicInput, tr('editor.share.makePublic')),
          publicHint),
        linkRow,
        copyStatus,
        previewBox,
        stopBtn,
        stopHint,
      ]
    : [
        h('h3', { class: 'te-h3 te-card-title', text: tr('editor.share.visibility') }),
        h('p', { class: 'te-readonly-note', id: 'share-owner-only', attrs: { role: 'note' }, text: ownerOnlySharing() }),
      ];

  // Revoking replaces the link for good, so it is a sharing action like the checkbox: owner only.
  const revoke = canShare
    ? [
        h('h3', { class: 'te-h3', text: tr('editor.share.revokeTitle') }),
        h('p', { class: 'form-hint', text: tr('editor.share.revokeHelp') }),
        revokeBtn,
        confirmBox,
        revokeStatus,
      ]
    : [];

  const panel = ctx.access.can('manage_collaborators') && ctx.collaborators && !ctx.isNew
    ? mountCollaboratorsPanel(ctx.collaborators, store.trip.id, () => store.trip.name)
    : null;

  const el = h('div', { class: 'te-view te-share' },
    h('h2', { class: 'te-h2', text: tr('editor.share.title') }),
    stats,
    // People first: inviting is the common way to share. The link (with its checklist, which is about publishing) follows.
    panel?.el ?? null,
    h('section', { class: 'te-card te-link-card', attrs: { 'aria-label': tr('editor.share.visibility') } },
      ...visibility,
      revoke.length ? h('div', { class: 'te-card-foot' }, ...revoke) : null),
    // The checklist is about publishing, which only the owner may do: an Editor is not shown steps they cannot take.
    canShare ? h('h3', { class: 'te-h3', text: tr('editor.share.before') }) : null,
    canShare ? checklist : null,
    h('div', { class: 'te-actions te-actions--split' }, trips, viewLink),
  );
  render();

  return {
    el,
    update() { render(); },
    destroy() { panel?.destroy(); },
  };
}
