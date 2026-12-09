/**
 * The "Save for the trip" panel of the trip page (WP-10), taken over from the static markup in trip.html (`#offline-trip`:
 * heading, intro, status line, error line, progress bar and the Save button are there from the first paint, so nothing
 * shifts when this module arrives). One panel per page, once on screen: the header and the bottom bar do not repeat it.
 *
 * States, each said in words (never by colour or a glyph alone):
 *   idle      "Save for the trip" and what it keeps
 *   saving    "Saving the weather forecast (3 of 4)" with a progress bar; the button stays focusable, aria-disabled
 *   saved     "Ready to travel: saved today at 21:40 (840 KB)", what is included, "Update saved copy", "Remove saved copy"
 *   error     what happened and what to do, in the error line; the button reads "Try again"
 *   offline   saving needs a connection: the button is aria-disabled and the status line says so
 *   removed   "Saved copy removed from this phone" with Undo
 * After a successful save the install offer follows (install.ts): an Install button on Android Chromium, a 3-step guide
 * in iOS Safari, nothing when the app is already installed. Never on load.
 */
import '@/i18n/areas/savedTrip';
import '@/styles/offline-trip.css';
import { plural, t, type MessageKey } from '@/i18n';
import type { ApiTrip } from '@/types';
import { ageDays, sizeText, STALE_DAYS, whenText } from './age';
import { askWorkerForTripFiles } from './files';
import { decideInstallOffer, currentInstallEnv, rememberDismissed } from './install';
import { heldInstallPrompt, releaseInstallPrompt } from './installCapture';
import { refreshSavedTrip, saveForTrip, SAVE_STEPS, type SaveErrorKind, type SaveStep } from './save';
import { savedStore, type SavedTrip } from './store';

export interface PanelInput {
  root: HTMLElement;
  /** Keycloak subject of the account the trip belongs to. */
  sub: string;
  trip: ApiTrip;
  /** The page is showing a stored copy, not an answer of the server. */
  fromCopy: boolean;
}

const STEP_KEYS = {
  trip: 'savedTrip.step.trip',
  rates: 'savedTrip.step.rates',
  weather: 'savedTrip.step.weather',
  files: 'savedTrip.step.files',
} as const satisfies Record<SaveStep, MessageKey>;

const ERROR_KEYS = {
  offline: 'savedTrip.error.offline',
  server: 'savedTrip.error.server',
  session: 'savedTrip.error.session',
  quota: 'savedTrip.error.quota',
  unavailable: 'savedTrip.error.unavailable',
  failed: 'savedTrip.error.failed',
} as const satisfies Record<SaveErrorKind, MessageKey>;

type Notice = 'removed' | 'restored' | 'installed' | 'refreshFailed' | null;

let input: PanelInput | null = null;
let saved: SavedTrip | null = null;
let busy = false;
let progress: { step: SaveStep; n: number; total: number } | null = null;
/** How many of the app files the worker has stored so far (they download while the rest is saved). */
let filesProgress: { done: number; total: number } | null = null;
let error: SaveErrorKind | null = null;
let notice: Notice = null;
let removedCopy: SavedTrip | null = null;
/** True from a successful save until the next mount: the install offer is shown only then. */
let justSaved = false;
let listening = false;

const find = <T extends HTMLElement>(id: string): T | null => (input?.root.querySelector(`#${id}`) as T | null) ?? null;
const tripId = (): string => String(input!.trip.id);
const isOnline = (): boolean => navigator.onLine !== false;

function make<K extends keyof HTMLElementTagNameMap>(tag: K, props: { id?: string; className?: string; text?: string; type?: string; hidden?: boolean }): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props.id) el.id = props.id;
  if (props.className) el.className = props.className;
  if (props.text !== undefined) el.textContent = props.text;
  if (props.type && el instanceof HTMLButtonElement) el.type = 'button';
  if (props.hidden) el.hidden = true;
  return el;
}

/** The elements the static markup does not have: what is included, Remove and its note, Undo, the install offer. */
function ensureDom(root: HTMLElement): void {
  if (root.querySelector('#offline-trip-detail')) return;
  const detail = make('p', { id: 'offline-trip-detail', className: 'offline-trip-detail', hidden: true });
  root.querySelector('#offline-trip-error')?.after(detail);

  const actions = root.querySelector('#offline-trip-actions');
  const remove = make('button', { id: 'offline-trip-remove', className: 'btn btn-secondary', type: 'button', hidden: true });
  remove.addEventListener('click', () => { void onRemove(); });
  const undo = make('button', { id: 'offline-trip-undo', className: 'btn btn-secondary', type: 'button', hidden: true });
  undo.addEventListener('click', () => { void onUndo(); });
  actions?.append(remove, undo);

  const note = make('p', { id: 'offline-trip-remove-note', className: 'offline-trip-note', hidden: true });
  actions?.after(note);
  note.after(make('div', { id: 'offline-trip-install', className: 'offline-trip-install', hidden: true }));
}

function readyText(record: SavedTrip): string {
  const size = sizeText(record.dataBytes + (record.files?.bytes ?? 0));
  const ready = t('savedTrip.ready', { when: whenText(record.savedAt), size });
  const days = ageDays(record.savedAt);
  return days >= STALE_DAYS ? `${ready} ${plural('savedTrip.old', days)}` : ready;
}

function includedText(record: SavedTrip): string {
  const rates = record.budget?.rates.length ?? 0;
  const cities = Object.keys(record.weather).length;
  return t('savedTrip.has', {
    rates: rates > 0 ? plural('savedTrip.has.rates', rates) : t('savedTrip.has.noRates'),
    forecast: cities > 0 ? plural('savedTrip.has.forecast', cities) : t('savedTrip.has.noForecast'),
    files: record.files ? t('savedTrip.has.files') : t('savedTrip.has.noFiles'),
  });
}

function statusText(): string {
  if (busy && progress) {
    // On the last step the files are what is left: say how many, so a slow connection shows movement, not a frozen "4 of 4".
    if (progress.step === 'files' && filesProgress && filesProgress.total > 0 && filesProgress.done < filesProgress.total) {
      return t('savedTrip.savingFiles', { done: filesProgress.done, total: filesProgress.total });
    }
    return t('savedTrip.saving', { step: t(STEP_KEYS[progress.step]), n: progress.n, total: progress.total });
  }
  const parts: string[] = [];
  if (notice === 'removed') parts.push(t('savedTrip.removed'));
  else if (notice === 'restored') parts.push(t('savedTrip.restored'));
  else if (notice === 'installed') parts.push(t('savedTrip.install.installed'));
  if (saved) {
    parts.push(notice === 'refreshFailed' ? t('savedTrip.refreshFailed', { when: whenText(saved.savedAt) }) : readyText(saved));
  }
  if (!isOnline() && !busy) parts.push(t('savedTrip.offline'));
  return parts.join(' ');
}

function buttonLabel(): string {
  if (busy) return t('savedTrip.savingButton');
  if (error) return t('common.tryAgain');
  return saved ? t('savedTrip.update') : t('tripPage.save.button');
}

function render(): void {
  if (!input) return;
  const root = input.root;
  const save = find<HTMLButtonElement>('offline-trip-save');
  if (save) {
    save.textContent = buttonLabel();
    // aria-disabled, not disabled: the button keeps focus while it saves and an offline tap still explains itself.
    save.setAttribute('aria-disabled', String(busy || !isOnline()));
    save.setAttribute('aria-busy', String(busy));
  }
  const status = find('offline-trip-status');
  if (status && status.textContent !== statusText()) status.textContent = statusText();
  const err = find('offline-trip-error');
  if (err) err.textContent = error ? t(ERROR_KEYS[error]) : '';
  const bar = find<HTMLProgressElement>('offline-trip-progress');
  if (bar) {
    bar.hidden = !busy;
    bar.max = progress?.total ?? SAVE_STEPS.length;
    // Finished steps, plus the share of the files the worker has stored: moves with every file instead of in four jumps.
    const finished = Math.max(0, (progress?.n ?? 1) - 1);
    const fileShare = progress && filesProgress && filesProgress.total > 0 ? Math.min(1, filesProgress.done / filesProgress.total) : 0;
    bar.value = progress ? Math.min(bar.max, finished + (progress.step === 'files' ? fileShare : 0)) : 0;
    bar.setAttribute('aria-label', t('savedTrip.savingLabel'));
  }
  const intro = find('offline-trip-intro');
  if (intro) intro.hidden = !!saved || busy;
  const detail = find('offline-trip-detail');
  if (detail) {
    detail.hidden = !saved || busy;
    detail.textContent = saved ? includedText(saved) : '';
  }
  const remove = find<HTMLButtonElement>('offline-trip-remove');
  const note = find('offline-trip-remove-note');
  const canRemove = !!saved && !busy;
  if (remove) {
    remove.hidden = !canRemove;
    remove.textContent = t('savedTrip.remove');
  }
  if (note) {
    note.hidden = !canRemove;
    note.textContent = t('savedTrip.removeNote');
  }
  const undo = find<HTMLButtonElement>('offline-trip-undo');
  if (undo) {
    undo.hidden = removedCopy === null;
    undo.textContent = t('savedTrip.undo');
  }
  renderInstall(root);
}

// ---------------------------------------------------------------------------
// Install offer (after a save, never on load)
// ---------------------------------------------------------------------------

function renderInstall(root: HTMLElement): void {
  const host = root.querySelector<HTMLElement>('#offline-trip-install');
  if (!host) return;
  const offer = justSaved && !busy ? decideInstallOffer(currentInstallEnv(heldInstallPrompt() !== null)) : 'none';
  if (offer === 'none') {
    if (!host.hidden) host.replaceChildren();
    host.hidden = true;
    return;
  }
  if (!host.hidden && host.dataset['offer'] === offer) return; // already drawn: do not rebuild under a focused button
  host.dataset['offer'] = offer;
  host.hidden = false;
  const title = make('h3', { className: 'offline-trip-install-title', text: t('savedTrip.install.title') });
  const dismiss = (label: string): HTMLButtonElement => {
    const button = make('button', { className: 'btn btn-secondary', type: 'button', text: label });
    button.addEventListener('click', () => {
      rememberDismissed();
      justSaved = false;
      render();
      find<HTMLElement>('offline-trip-save')?.focus();
    });
    return button;
  };
  if (offer === 'prompt') {
    const install = make('button', { id: 'offline-trip-install-btn', className: 'btn btn-primary', type: 'button', text: t('savedTrip.install.button') });
    install.addEventListener('click', () => { void onInstall(); });
    const row = make('div', { className: 'offline-trip-install-actions' });
    row.append(install, dismiss(t('savedTrip.install.later')));
    host.replaceChildren(title, make('p', { text: t('savedTrip.install.android') }), row);
  } else {
    const steps = make('ol', { className: 'offline-trip-steps' });
    for (const key of ['savedTrip.install.ios.1', 'savedTrip.install.ios.2', 'savedTrip.install.ios.3'] as const) {
      steps.appendChild(make('li', { text: t(key) }));
    }
    host.replaceChildren(title, steps, make('p', { className: 'offline-trip-note', text: t('savedTrip.install.ios.why') }), dismiss(t('savedTrip.install.done')));
  }
}

async function onInstall(): Promise<void> {
  const prompt = heldInstallPrompt();
  if (!prompt) return;
  releaseInstallPrompt(); // a browser prompt can be used once
  try {
    await prompt.prompt();
    const choice = await prompt.userChoice;
    if (choice.outcome === 'accepted') notice = 'installed';
    else rememberDismissed();
  } catch {
    // The browser refused to show it: nothing to say, the offer just goes away.
  }
  justSaved = false;
  render();
  find<HTMLElement>('offline-trip-save')?.focus();
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

/** The Save button (also "Update saved copy" and "Try again"). */
export async function onSave(): Promise<void> {
  if (!input || busy) return;
  if (!isOnline()) {
    render(); // the status line already says it; this keeps it current
    return;
  }
  busy = true;
  error = null;
  notice = null;
  removedCopy = null;
  justSaved = false;
  progress = { step: 'trip', n: 1, total: SAVE_STEPS.length };
  filesProgress = null;
  render();
  const { sub } = input;
  try {
    saved = await saveForTrip({
      sub,
      tripId: tripId(),
      onStep: (step, n, total) => { progress = { step, n, total }; render(); },
      onFilesProgress: (done, total) => { filesProgress = { done, total }; if (progress?.step === 'files') render(); },
    });
    justSaved = true;
  } catch (err) {
    error = (err as { kind?: SaveErrorKind }).kind ?? 'failed';
  } finally {
    busy = false;
    progress = null;
    filesProgress = null;
  }
  render();
}

async function onRemove(): Promise<void> {
  if (!input || !saved) return;
  const copy = saved;
  try {
    await savedStore().remove(copy.sub, copy.tripId);
  } catch {
    error = 'failed';
    render();
    return;
  }
  removedCopy = copy;
  saved = null;
  justSaved = false;
  error = null;
  notice = 'removed';
  render();
  find<HTMLElement>('offline-trip-undo')?.focus();
}

async function onUndo(): Promise<void> {
  if (!input || !removedCopy) return;
  const copy = removedCopy;
  try {
    await savedStore().put(copy);
    saved = copy;
    removedCopy = null;
    notice = 'restored';
  } catch {
    error = 'failed';
  }
  render();
  find<HTMLElement>('offline-trip-save')?.focus();
}

// ---------------------------------------------------------------------------
// Mounting and the refresh that follows a load from the network
// ---------------------------------------------------------------------------

/**
 * Show the panel for the trip on screen. Called again when the trip is loaded again (a copy replaced by the server's
 * answer, a retry). When the page is showing the server's answer and the person had saved the trip, the saved copy is
 * brought up to date, and the files the worker holds are put back if an update dropped them (both quietly).
 */
export async function mount(next: PanelInput): Promise<void> {
  const sameTrip = !!input && input.sub === next.sub && String(input.trip.id) === String(next.trip.id);
  input = next;
  ensureDom(next.root);
  if (!sameTrip) {
    removedCopy = null;
    notice = null;
    error = null;
    justSaved = false;
  }
  if (!listening) {
    listening = true;
    window.addEventListener('online', render);
    window.addEventListener('offline', render);
  }
  try {
    saved = await savedStore().get(next.sub, tripId());
  } catch {
    saved = null; // storage missing or blocked: the panel works as "not saved" and Save will say why it cannot
  }
  render();
  if (!saved || next.fromCopy || !isOnline()) return;

  try {
    const refreshed = await refreshSavedTrip(next.sub, next.trip);
    if (refreshed) {
      saved = refreshed;
      if (notice === 'refreshFailed') notice = null;
    }
  } catch {
    notice = 'refreshFailed';
  }
  render();
  const files = await askWorkerForTripFiles();
  if (files?.ok && saved) {
    try {
      const updated = await savedStore().update(saved.sub, saved.tripId, (current) => ({ ...current, files: { count: files.total, bytes: files.bytes, cachedAt: Date.now() } }));
      if (updated) saved = updated;
    } catch {
      // The files are cached either way; the stored size is just not updated.
    }
    render();
  }
}

/** The trip page is being torn down inside a living document: stop listening and forget the trip on screen. */
export function unmount(): void {
  if (listening) {
    listening = false;
    window.removeEventListener('online', render);
    window.removeEventListener('offline', render);
  }
  resetPanel();
}

/** Test hook: forget the module state. */
export function resetPanel(): void {
  input = null;
  saved = null;
  busy = false;
  progress = null;
  filesProgress = null;
  error = null;
  notice = null;
  removedCopy = null;
  justSaved = false;
}
