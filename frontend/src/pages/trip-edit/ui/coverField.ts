/**
 * The "Cover" block of the trip form (docs/design/ux-redesign-v3/02-cover-image.md): a 16:9 preview, "Choose a photo"
 * (and "Take a photo" where the phone offers its camera), a drop zone on desktop, "Remove cover", and under a quiet
 * disclosure the old image-link field with its validation.
 *
 * A picked photo is decoded, cut to 16:9 and re-encoded in the browser (modules/coverEncode.ts, loaded on first use) to
 * at most 1280x720 and about 100 KB; only that small picture is sent, and the server keeps it with the trip. The original
 * never leaves the device. States are said in words in one live region: preparing, saving, saved, offline and each refusal.
 */

import '@/styles/trip-edit-cover.css';
import { t as tr, type MessageKey } from '@/i18n';
import { coverLinkLoads } from '@/data/coverHosts';
import { CENTER, COVER_HARD_BYTES, checkPickedFile, formatBytes, uploadProblem, type Focus, type UploadProblem } from '@/modules/coverImage';
import { coverKey, coverPhotoUrl, coverSourceOf } from '@/modules/tripCover';
import { coverStore } from '@/modules/coverCache';
import { h, icon, uid } from './h';
import type { Field } from './fields';

export interface CoverApi {
  put(tripId: string, picture: Blob): Promise<{ cover_version: string }>;
  remove(tripId: string): Promise<void>;
}

export interface CoverChange { cover_image_url: string | null; cover_version: string | null }

type Encoder = typeof import('@/modules/coverEncode');
type EncodedPhoto = Awaited<ReturnType<Encoder['loadPhoto']>>;

export interface CoverFieldOptions {
  /** The trip as it is now (the editor's state); `id` is '' while the trip is not created yet. */
  getTrip(): { id: string; cover_image_url: string | null; cover_version?: string | null };
  api: CoverApi;
  /** Only the owner changes the cover; everyone else sees the preview and no controls work. */
  canEdit: boolean;
  /** The trip does not exist yet: the encoded photo is kept and sent by the caller once the trip is created. */
  isNew: boolean;
  /** The trip form's own link field (its validation and autosave stay as they were). */
  linkField: Field<HTMLInputElement>;
  /** A photo was saved or removed: mirror it in the editor's state. */
  onCover(change: CoverChange): void;
  /** Test seams. */
  loadEncoder?: () => Promise<Encoder>;
  online?: () => boolean;
}

export interface CoverField {
  el: HTMLElement;
  /** Repaint from the trip's current cover (after a link was typed, or the trip changed elsewhere). */
  sync(): void;
  /** The photo chosen while the trip did not exist yet (null when none); the caller uploads it after creating the trip. */
  takePending(): Blob | null;
  focusChoose(): void;
  destroy(): void;
}

type Tone = 'neutral' | 'busy' | 'ok' | 'error';

const PROBLEM_TEXT: Record<UploadProblem, MessageKey> = {
  too_large: 'editor.cover.tooHeavy',
  unsupported: 'editor.cover.unsupported',
  quota: 'editor.cover.quota',
  forbidden: 'editor.cover.forbidden',
  rate: 'editor.cover.rate',
  unknown: 'editor.cover.failed',
};

export function createCoverField(opts: CoverFieldOptions): CoverField {
  const loadEncoder = opts.loadEncoder ?? (() => import('@/modules/coverEncode'));
  const online = opts.online ?? (() => navigator.onLine !== false);
  const titleId = uid('te-cover-title');

  // ---- preview ----------------------------------------------------------------------------------------------
  const image = h('div', { class: 'te-cover-img', attrs: { role: 'img', 'aria-label': tr('editor.cover.preview'), hidden: true } });
  const emptyTitle = h('strong', { text: tr('editor.cover.empty') });
  const emptyHelp = h('span', { class: 'te-cover-help' });
  const empty = h('div', { class: 'te-cover-empty' }, icon('image', 28), emptyTitle, emptyHelp);
  const dropText = h('span', { class: 'te-cover-droptext', text: tr('editor.cover.drop') });
  const frame = h('div', { class: 'te-cover-frame', id: 'trip-cover-frame' }, image, empty, dropText);

  // ---- controls ---------------------------------------------------------------------------------------------
  const fileInput = h('input', { type: 'file', id: 'trip-cover-file', hidden: true, tabIndex: -1, attrs: { accept: 'image/*', 'aria-hidden': 'true' } });
  const cameraInput = h('input', { type: 'file', id: 'trip-cover-camera', hidden: true, tabIndex: -1, attrs: { accept: 'image/*', capture: 'environment', 'aria-hidden': 'true' } });
  const chooseLabel = h('span', { text: tr('editor.cover.choose') });
  const choose = h('button', { type: 'button', class: 'btn btn-primary te-cover-btn', id: 'trip-cover-choose' }, icon('image', 18), chooseLabel);
  const take = h('button', { type: 'button', class: 'btn btn-secondary te-cover-btn', id: 'trip-cover-take' }, icon('camera', 18), h('span', { text: tr('editor.cover.take') }));
  const remove = h('button', { type: 'button', class: 'btn btn-secondary te-cover-btn te-cover-remove', id: 'trip-cover-remove', hidden: true }, icon('trash', 18), h('span', { text: tr('editor.cover.remove') }));
  // The camera button only where a phone can answer it: a touch-first device (primary pointer is a finger). There is no
  // dependable feature test for `capture` (Safari and Chrome both reflect it, Chromium on a laptop does not, and a browser that
  // ignores it just opens the usual chooser), so a touch phone or tablet is the rule; a laptop with a touch screen keeps one button.
  take.hidden = !(typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches);

  const xRange = h('input', { type: 'range', id: 'trip-cover-x', min: 0, max: 100, step: 1, value: 50, attrs: { 'aria-label': tr('editor.cover.positionX') } });
  const yRange = h('input', { type: 'range', id: 'trip-cover-y', min: 0, max: 100, step: 1, value: 50, attrs: { 'aria-label': tr('editor.cover.positionY') } });
  const position = h('div', { class: 'te-cover-position', hidden: true, attrs: { role: 'group', 'aria-label': tr('editor.cover.position') } },
    h('label', { class: 'te-cover-range' }, h('span', { text: tr('editor.cover.positionX') }), xRange),
    h('label', { class: 'te-cover-range' }, h('span', { text: tr('editor.cover.positionY') }), yRange),
  );

  const status = h('p', { class: 'te-cover-status', id: 'trip-cover-status', attrs: { role: 'status', 'aria-live': 'polite' } });
  const note = h('p', { class: 'form-hint te-cover-note', id: 'trip-cover-note' });

  // The link, as before, under a quiet disclosure. Open when the cover already is a link, so it is never hidden from its owner.
  const linkBlocked = h('p', { class: 'field-error te-cover-blocked', id: 'trip-cover-blocked', hidden: true });
  const link = h('details', { class: 'te-cover-link', id: 'trip-cover-link' },
    h('summary', { text: tr('editor.cover.linkSummary') }),
    opts.linkField.el,
    linkBlocked,
  );

  const el = h('section', { class: 'te-cover', id: 'trip-cover-block', attrs: { 'aria-labelledby': titleId } },
    h('h3', { class: 'te-cover-title', id: titleId, text: tr('editor.cover.title') }),
    frame,
    h('div', { class: 'te-cover-actions' }, choose, take, remove),
    position,
    status,
    h('p', { class: 'form-hint te-cover-lead', id: 'trip-cover-lead', text: tr('editor.cover.lead') }),
    note,
    link,
    fileInput,
    cameraInput,
  );

  // ---- state ------------------------------------------------------------------------------------------------
  let busy = false;
  let photo: EncodedPhoto | null = null;
  let focus: Focus = CENTER;
  let pending: Blob | null = null;
  /** blob: URL of the picture just made (shown before and after the server has it); revoked when replaced. */
  let localUrl: string | null = null;
  let shown = 0; // sequence: a late answer for an older paint is dropped
  let destroyed = false;

  function say(text: string, tone: Tone = 'neutral'): void {
    status.textContent = text;
    status.dataset['tone'] = tone;
  }

  function setBusy(on: boolean): void {
    busy = on;
    for (const b of [choose, take, remove]) b.setAttribute('aria-disabled', String(on));
    el.setAttribute('aria-busy', String(on));
    frame.classList.toggle('is-busy', on);
  }

  function showImage(url: string | null, help = ''): void {
    if (url) image.style.setProperty('background-image', `url("${url}")`);
    else image.style.removeProperty('background-image');
    image.hidden = !url;
    empty.hidden = url !== null;
    emptyHelp.textContent = help;
    frame.dataset['hasImage'] = String(url !== null);
  }

  function setLocal(blob: Blob | null): void {
    if (localUrl) URL.revokeObjectURL(localUrl);
    localUrl = blob ? URL.createObjectURL(blob) : null;
  }

  function hasCover(): boolean {
    const source = coverSourceOf({ ...opts.getTrip(), id: opts.getTrip().id || 'new' });
    return localUrl !== null || pending !== null || source.kind !== 'none';
  }

  function refreshControls(): void {
    const editable = opts.canEdit;
    chooseLabel.textContent = hasCover() ? tr('editor.cover.change') : tr('editor.cover.choose');
    remove.hidden = !editable || !hasCover();
    choose.hidden = !editable;
    take.hidden = take.hidden || !editable;
    frame.classList.toggle('is-readonly', !editable);
    dropText.hidden = !editable;
  }

  /** Paint what the trip's cover is now: the picture just made, the uploaded photo, the link, or the empty state. */
  function paint(): void {
    const mine = ++shown;
    const trip = opts.getTrip();
    linkBlocked.hidden = true;
    note.textContent = '';
    if (localUrl) {
      showImage(localUrl);
    } else {
      const source = coverSourceOf({ ...trip, id: trip.id || 'new' });
      if (source.kind === 'photo' && trip.id) {
        showImage(null, tr('editor.cover.emptyHelp'));
        void coverPhotoUrl(source).then((url) => {
          if (destroyed || mine !== shown) return;
          if (url) showImage(url);
          else if (!online()) say(tr('editor.cover.offline'), 'neutral');
        });
      } else if (source.kind === 'link') {
        if (coverLinkLoads(source.url)) {
          showImage(source.url);
        } else {
          showImage(null, tr('editor.cover.emptyHelp'));
          linkBlocked.textContent = tr('editor.cover.linkBlocked');
          linkBlocked.hidden = false;
          link.open = true;
        }
        note.textContent = tr('editor.cover.linkInUse');
      } else {
        showImage(null, opts.canEdit ? tr('editor.cover.emptyHelp') : '');
      }
    }
    refreshControls();
  }

  function fail(problem: string, tone: Tone = 'error'): void {
    say(problem, tone);
  }

  // ---- choosing a photo -------------------------------------------------------------------------------------
  async function useFile(file: File): Promise<void> {
    if (busy || !opts.canEdit) return;
    const refused = checkPickedFile(file);
    if (refused) {
      fail(tr(refused === 'not_image' ? 'editor.cover.notImage' : refused === 'unsupported' ? 'editor.cover.unsupported' : 'editor.cover.sourceTooLarge'));
      return;
    }
    if (!opts.isNew && !online()) { fail(tr('editor.cover.offline')); return; }
    setBusy(true);
    say(tr('editor.cover.processing'), 'busy');
    try {
      const encoder = await loadEncoder();
      const next = await encoder.loadPhoto(file);
      photo?.close();
      photo = next;
      focus = CENTER;
      xRange.value = '50';
      yRange.value = '50';
      xRange.parentElement!.hidden = !next.slack.x;
      yRange.parentElement!.hidden = !next.slack.y;
      // The position controls belong to a picture that was actually made; a refused one leaves nothing to move.
      position.hidden = true;
      if (await encodeAndSave(encoder)) position.hidden = !(next.slack.x || next.slack.y);
      else { photo.close(); photo = null; }
    } catch (err) {
      fail(tr(err instanceof Error && err.name === 'CoverDecodeError' ? 'editor.cover.decode' : 'editor.cover.failed'));
    } finally {
      setBusy(false);
      refreshControls();
    }
  }

  /** Encode the framed photo and (for an existing trip) send it. A refusal puts the previous cover back on screen. */
  async function encodeAndSave(encoder: Encoder): Promise<boolean> {
    if (!photo) return false;
    const cover = await encoder.encodeCover(photo, focus);
    if (!cover || cover.bytes > COVER_HARD_BYTES) {
      fail(tr('editor.cover.tooHeavy', { max: formatBytes(COVER_HARD_BYTES) }));
      return false;
    }
    const size = formatBytes(cover.bytes);
    if (opts.isNew) {
      pending = cover.blob;
      setLocal(cover.blob);
      paint();
      say(tr('editor.cover.pending', { size }), 'ok');
      return true;
    }
    say(tr('editor.cover.saving'), 'busy');
    const trip = opts.getTrip();
    try {
      const { cover_version } = await opts.api.put(trip.id, cover.blob);
      // Keep this device's copy under the new version: the dashboard and the next visit need no download.
      try { await coverStore()?.put(coverKey(trip.id, cover_version), cover.blob); } catch { /* not kept */ }
      setLocal(cover.blob);
      opts.linkField.control.value = '';
      opts.linkField.setError(null);
      opts.onCover({ cover_image_url: null, cover_version });
      paint();
      say(tr('editor.cover.saved', { size }), 'ok');
      return true;
    } catch (err) {
      const e = err as { status?: number; code?: string } | null;
      fail(tr(PROBLEM_TEXT[uploadProblem(e?.status ?? 0, e?.code)], { max: formatBytes(COVER_HARD_BYTES) }));
      return false;
    }
  }

  async function reframe(): Promise<void> {
    if (busy || !photo || !opts.canEdit) return;
    focus = { x: Number(xRange.value) / 100, y: Number(yRange.value) / 100 };
    setBusy(true);
    try {
      await encodeAndSave(await loadEncoder());
    } catch {
      fail(tr('editor.cover.failed'));
    } finally {
      setBusy(false);
      refreshControls();
    }
  }

  async function removeCover(): Promise<void> {
    if (busy || !opts.canEdit) return;
    const trip = opts.getTrip();
    const source = coverSourceOf({ ...trip, id: trip.id || 'new' });
    if (source.kind === 'photo' && trip.id && !online()) { fail(tr('editor.cover.offline')); return; }
    setBusy(true);
    try {
      if (source.kind === 'photo' && trip.id) {
        await opts.api.remove(trip.id);
        opts.onCover({ cover_image_url: null, cover_version: null });
      } else if (source.kind === 'link') {
        // The link is the trip form's own field: clearing it saves like any edit of it.
        opts.linkField.control.value = '';
        opts.linkField.control.dispatchEvent(new Event('input', { bubbles: true }));
      }
      pending = null;
      photo?.close();
      photo = null;
      position.hidden = true;
      setLocal(null);
      paint();
      say(tr('editor.cover.removed'), 'ok');
      choose.focus();
    } catch {
      fail(tr('editor.cover.failed'));
    } finally {
      setBusy(false);
      refreshControls();
    }
  }

  // ---- wiring -----------------------------------------------------------------------------------------------
  const openPicker = (input: HTMLInputElement) => () => { if (!busy && opts.canEdit) input.click(); };
  choose.addEventListener('click', openPicker(fileInput));
  take.addEventListener('click', openPicker(cameraInput));
  remove.addEventListener('click', () => { void removeCover(); });
  for (const input of [fileInput, cameraInput]) {
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      input.value = ''; // the same photo can be chosen again
      if (file) void useFile(file);
    });
  }
  xRange.addEventListener('change', () => { void reframe(); });
  yRange.addEventListener('change', () => { void reframe(); });

  let dragDepth = 0;
  const hasFiles = (e: DragEvent): boolean => Array.from(e.dataTransfer?.types ?? []).includes('Files');
  frame.addEventListener('dragenter', (e) => {
    if (!opts.canEdit || !hasFiles(e)) return;
    e.preventDefault();
    dragDepth += 1;
    frame.classList.add('is-dragging');
    dropText.textContent = tr('editor.cover.dropNow');
  });
  frame.addEventListener('dragover', (e) => {
    if (!opts.canEdit || !hasFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  });
  const endDrag = (): void => {
    dragDepth = 0;
    frame.classList.remove('is-dragging');
    dropText.textContent = tr('editor.cover.drop');
  };
  frame.addEventListener('dragleave', () => { dragDepth -= 1; if (dragDepth <= 0) endDrag(); });
  frame.addEventListener('drop', (e) => {
    if (!opts.canEdit || !hasFiles(e)) return;
    e.preventDefault();
    endDrag();
    const file = e.dataTransfer?.files?.[0];
    if (file) void useFile(file);
  });
  // A photo dropped anywhere else on the page must not navigate away from the editor.
  const stray = (e: DragEvent): void => { if (hasFiles(e) && !frame.contains(e.target as Node)) e.preventDefault(); };
  window.addEventListener('dragover', stray);
  window.addEventListener('drop', stray);

  link.open = coverSourceOf({ ...opts.getTrip(), id: opts.getTrip().id || 'new' }).kind === 'link';
  paint();

  return {
    el,
    sync() {
      if (!pending) setLocal(null); // a picture made earlier is no longer the cover when a link replaced it
      paint();
    },
    takePending: () => pending,
    focusChoose: () => choose.focus(),
    destroy() {
      destroyed = true;
      photo?.close();
      setLocal(null);
      window.removeEventListener('dragover', stray);
      window.removeEventListener('drop', stray);
    },
  };
}
