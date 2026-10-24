/**
 * Step 3 — review and share: a checklist of what makes the trip look like the
 * demo, public/private, the copyable public link, and a way to view the trip.
 */

import { publishChecklist, tripSummary, type ChecklistItem } from '../model';
import { publishedPreview, previewSummary } from '../sharePreview';
import { h, icon, announce } from '../ui/h';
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
  const linkInput = h('input', { type: 'text', readOnly: true, id: 'public-link', class: 'te-link-input', attrs: { 'aria-label': 'Public link' } });
  const copyBtn = h('button', { type: 'button', class: 'btn btn-secondary', id: 'copy-link' }, icon('copy', 16), 'Copy link');
  const copyStatus = h('p', { class: 'form-hint', id: 'copy-status', attrs: { role: 'status' } });
  const linkRow = h('div', { class: 'te-link-row', hidden: true }, linkInput, copyBtn);

  // What the link shows (DP-02): notes and URLs are published too.
  const previewSummaryEl = h('p', { class: 'te-preview-summary', id: 'share-preview-summary' });
  const previewList = h('ul', { class: 'te-published-list', id: 'share-preview-list' });
  const previewBox = h('details', { class: 'te-published', id: 'share-preview' },
    h('summary', { text: 'What the link shows' }),
    h('p', { class: 'form-hint', text: 'Notes and links are published as typed. Check them for booking references, phone numbers or details of other people before you share.' }),
    previewSummaryEl,
    previewList);

  // Revoke the link: pausing keeps the same link, revoking replaces it for good.
  const revokeStatus = h('p', { class: 'form-hint', id: 'revoke-status', attrs: { role: 'status' } });
  const revokeBtn = h('button', { type: 'button', class: 'btn btn-danger', id: 'revoke-link', text: 'Revoke link…' });
  const confirmText = h('p', { id: 'revoke-confirm-text', text: 'Revoke this link? Anyone who has it will get “not found” right away, and sharing again creates a different link. The trip itself is not deleted.' });
  const confirmBtn = h('button', { type: 'button', class: 'btn btn-danger btn-danger--filled', id: 'revoke-confirm', text: 'Yes, revoke the link' });
  const cancelBtn = h('button', { type: 'button', class: 'btn btn-secondary', id: 'revoke-cancel', text: 'Cancel' });
  const confirmBox = h('div', { class: 'te-revoke-confirm', id: 'revoke-confirm-box', hidden: true, attrs: { role: 'group', 'aria-labelledby': 'revoke-confirm-text' } },
    confirmText, h('div', { class: 'te-actions' }, cancelBtn, confirmBtn));

  const viewLink = h('a', { class: 'btn btn-primary', id: 'view-trip', text: 'View trip' });
  viewLink.setAttribute('href', ctx.tripPageUrl(store.trip.id));
  const trips = h('a', { class: 'btn btn-secondary', href: 'dashboard.html', text: 'Back to my trips' });

  publicInput.addEventListener('change', () => {
    store.patchTrip({ is_public: publicInput.checked }, true);
    announce(publicInput.checked ? 'Trip is now public' : 'Trip is now private');
    render();
  });
  copyBtn.addEventListener('click', async () => {
    const ok = await ctx.copyText(linkInput.value);
    copyStatus.textContent = ok ? 'Link copied.' : 'Could not copy. Select the link and copy it manually.';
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
    revokeStatus.textContent = 'Revoking the link…';
    try {
      await store.revokeShare();
      copyStatus.textContent = '';
      revokeStatus.textContent = 'Link revoked. The old link no longer works. Turn sharing on to get a new one.';
      announce('Link revoked');
    } catch {
      revokeStatus.textContent = 'Could not revoke the link. Check your connection, sign in again if asked, then try again.';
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
        h('strong', { text: item.kind === 'note' ? 'Note · ' : 'Link · ' }),
        h('span', { class: 'te-published-where', text: `${item.where}: ` }),
        h('span', { class: 'te-published-text', text: item.text })));
    }
    if (previewList.childElementCount === 0) previewList.append(h('li', { text: 'No notes or links.' }));
  }

  function render(): void {
    const t = store.trip;
    const s = tripSummary(t);
    stats.textContent = `${s.cities} destination${s.cities === 1 ? '' : 's'} · ${s.days} day${s.days === 1 ? '' : 's'} planned · ${s.places} place${s.places === 1 ? '' : 's'}`;

    checklist.replaceChildren();
    for (const item of publishChecklist(t)) {
      const target = FIX_TARGET[item.id];
      const li = h('li', { class: `te-check-item${item.done ? ' is-done' : ''}` },
        h('span', { class: 'te-check-mark', attrs: { 'aria-hidden': 'true' } }, item.done ? icon('check', 14) : null),
        h('span', { class: 'sr-only', text: item.done ? 'Done: ' : item.optional ? 'Optional: ' : 'To do: ' }),
        h('span', { class: 'te-check-text', text: item.text }),
        !item.done && target ? h('button', { type: 'button', class: 'btn-link', text: 'Fix', on: { click: () => ctx.go(target) } }) : null,
      );
      checklist.append(li);
    }

    renderPreview();
    publicInput.checked = t.is_public;
    const slug = t.public_slug;
    publicHint.textContent = t.is_public
      ? 'Anyone with the link can view this trip. They can’t edit it.'
      : 'Only you can see this trip. Turn this on to get a link you can share.';
    if (t.is_public && slug) {
      linkInput.value = ctx.publicPageUrl(slug);
      linkRow.hidden = false;
    } else if (t.is_public) {
      linkInput.value = '';
      linkRow.hidden = true;
      publicHint.textContent = 'Anyone with the link can view this trip. Creating your link…';
    } else {
      linkRow.hidden = true;
      copyStatus.textContent = '';
    }
  }

  const el = h('div', { class: 'te-view te-share' },
    h('h2', { class: 'te-h2', text: 'Review and share' }),
    stats,
    h('h3', { class: 'te-h3', text: 'Before you share' }),
    checklist,
    h('h3', { class: 'te-h3', text: 'Visibility' }),
    h('div', { class: 'form-group form-group--checkbox te-check' },
      h('label', { class: 'checkbox-label' }, publicInput, 'Make this trip public'),
      publicHint),
    linkRow,
    copyStatus,
    previewBox,
    h('h3', { class: 'te-h3', text: 'Revoke the link' }),
    h('p', { class: 'form-hint', text: 'Turning sharing off only pauses the link: turning it on again brings back the same address. Revoke it if the link reached someone it should not have.' }),
    revokeBtn,
    confirmBox,
    revokeStatus,
    h('div', { class: 'te-actions te-actions--split' }, trips, viewLink),
  );
  render();

  return {
    el,
    update() { render(); },
    destroy() { /* nothing */ },
  };
}
