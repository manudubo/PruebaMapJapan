/**
 * Step 3 — review and share: a checklist of what makes the trip look like the
 * demo, public/private, the copyable public link, and a way to view the trip.
 */

import { publishChecklist, tripSummary, type ChecklistItem } from '../model';
import { h, icon, announce } from '../ui/h';
import { OWNER_ONLY_SHARING } from '@/modules/collaboration';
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
  const linkInput = h('input', { type: 'text', readOnly: true, id: 'public-link', class: 'te-link-input', attrs: { 'aria-label': 'Public link' } });
  const copyBtn = h('button', { type: 'button', class: 'btn btn-secondary', id: 'copy-link' }, icon('copy', 16), 'Copy link');
  const copyStatus = h('p', { class: 'form-hint', id: 'copy-status', attrs: { role: 'status' } });
  const linkRow = h('div', { class: 'te-link-row', hidden: true }, linkInput, copyBtn);
  // F8: "stop sharing" is permanent for the link: the server issues a new address on every change.
  const stopBtn = h('button', { type: 'button', class: 'btn btn-secondary', id: 'stop-sharing', text: 'Stop sharing', hidden: true });
  const stopHint = h('p', { class: 'form-hint', id: 'stop-sharing-hint', text: 'The current link stops working for good. Sharing again creates a new link.', hidden: true });
  stopBtn.setAttribute('aria-describedby', 'stop-sharing-hint');

  const viewLink = h('a', { class: 'btn btn-primary', id: 'view-trip', text: 'View trip' });
  viewLink.setAttribute('href', ctx.tripPageUrl(store.trip.id));
  const trips = h('a', { class: 'btn btn-secondary', href: 'dashboard.html', text: 'Back to my trips' });

  function setShared(shared: boolean): void {
    // The address changes with every switch, so never show the old one while the new one is being made.
    store.trip.public_slug = null;
    store.patchTrip({ is_public: shared }, true);
    announce(shared ? 'Trip is now public. Creating a new link.' : 'Sharing stopped. The old link no longer works.');
    render();
  }

  publicInput.addEventListener('change', () => setShared(publicInput.checked));
  stopBtn.addEventListener('click', () => {
    setShared(false);
    publicInput.focus();
  });
  copyBtn.addEventListener('click', async () => {
    const ok = await ctx.copyText(linkInput.value);
    copyStatus.textContent = ok ? 'Link copied.' : 'Could not copy. Select the link and copy it manually.';
    if (!ok) { linkInput.focus(); linkInput.select(); }
  });
  linkInput.addEventListener('focus', () => linkInput.select());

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

    publicInput.checked = t.is_public;
    const slug = t.public_slug;
    publicHint.textContent = t.is_public
      ? 'Anyone with the link can view this trip. They can’t edit it.'
      : 'Only you can see this trip. Turn this on to get a link you can share. Every time you share, you get a new link; links you stopped sharing never work again.';
    stopBtn.hidden = !t.is_public;
    stopHint.hidden = !t.is_public;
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

  const canShare = ctx.access.can('share');
  const visibility = canShare
    ? [
        h('h3', { class: 'te-h3', text: 'Visibility' }),
        h('div', { class: 'form-group form-group--checkbox te-check' },
          h('label', { class: 'checkbox-label' }, publicInput, 'Make this trip public'),
          publicHint),
        linkRow,
        copyStatus,
        stopBtn,
        stopHint,
      ]
    : [
        h('h3', { class: 'te-h3', text: 'Visibility' }),
        h('p', { class: 'te-readonly-note', id: 'share-owner-only', attrs: { role: 'note' }, text: OWNER_ONLY_SHARING }),
      ];

  const panel = ctx.access.can('manage_collaborators') && ctx.collaborators && !ctx.isNew
    ? mountCollaboratorsPanel(ctx.collaborators, store.trip.id)
    : null;

  const el = h('div', { class: 'te-view te-share' },
    h('h2', { class: 'te-h2', text: 'Review and share' }),
    stats,
    h('h3', { class: 'te-h3', text: 'Before you share' }),
    checklist,
    ...visibility,
    panel?.el ?? null,
    h('div', { class: 'te-actions te-actions--split' }, trips, viewLink),
  );
  render();

  return {
    el,
    update() { render(); },
    destroy() { panel?.destroy(); },
  };
}
