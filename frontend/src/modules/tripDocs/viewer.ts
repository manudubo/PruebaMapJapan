/**
 * Open one document (WP-19).
 *
 * Images: an in-page full-screen view (the existing Sheet, styled full screen on a white page so a QR code is as bright as the
 * screen can make it), the image as wide as the screen, pinch-zoom left to the browser, a big Close button at the thumb zone and
 * one line of text about screen brightness. The picture is read as a `data:` URL, which the page's Content Security Policy
 * already allows for images: no `blob:` source had to be added to it.
 *
 * PDFs: the system viewer. A browser lets a page open a window only inside the tap that asked for it, and the bytes come from
 * IndexedDB a moment later, so the window is opened first (blank) and pointed at the file when it is ready. When the browser
 * blocked the window, or the file cannot be shown, the same sheet offers "Open PDF" (a real link) and "Download" as words.
 * Blob URLs are revoked after the sheet closes or one minute after the window got the file.
 */
import '@/i18n/areas/tripDocs';
import { t } from '@/i18n';
import { openSheet, type SheetHandle } from '@/modules/sheet';
import type { DocMeta } from './store';

export interface ViewerDeps {
  getBlob(key: string): Promise<Blob | null>;
  /** Called with a sentence when the document cannot be shown. */
  onError(message: string): void;
  opener?: HTMLElement | null;
  openWindow?: (url: string, target: string) => Window | null;
  createUrl?: (blob: Blob) => string;
  revokeUrl?: (url: string) => void;
  readDataUrl?: (blob: Blob) => Promise<string>;
  /** Delay before a URL handed to a window is revoked. */
  revokeAfterMs?: number;
}

const REVOKE_AFTER_MS = 60_000;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('unreadable'));
    reader.readAsDataURL(blob);
  });
}

const EXT: Record<string, string> = { 'application/pdf': '.pdf', 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif', 'image/heic': '.heic', 'image/heif': '.heif', 'image/avif': '.avif' };

/** The file name a download gets: the label, with the extension of the type when the label has none. */
export function downloadName(meta: Pick<DocMeta, 'label' | 'mime'>): string {
  const ext = EXT[meta.mime] ?? '';
  const safe = meta.label.replace(/[\\/:*?"<>|]/g, '-');
  return ext && !safe.toLowerCase().endsWith(ext) ? `${safe}${ext}` : safe;
}

function link(label: string, href: string, options: { download?: string; blank?: boolean; primary?: boolean }): HTMLAnchorElement {
  const a = el('a', `btn ${options.primary ? 'btn-primary' : 'btn-secondary'} td-link`, label);
  a.href = href;
  if (options.download) a.download = options.download;
  if (options.blank) { a.target = '_blank'; a.rel = 'noopener'; }
  return a;
}

/** The sheet shown when the browser did not open the PDF, or cannot show the image: real links, in words. */
function openFallback(meta: DocMeta, blob: Blob, message: string, deps: ViewerDeps & Required<Pick<ViewerDeps, 'createUrl' | 'revokeUrl'>>): SheetHandle {
  const typed = blob.type === meta.mime ? blob : new Blob([blob], { type: meta.mime });
  const url = deps.createUrl(typed);
  const body = el('div', 'td-body');
  body.append(el('p', 'td-note', message));
  const actions = el('div', 'td-actions');
  if (meta.kind === 'pdf') actions.append(link(t('docs.viewer.openPdf'), url, { blank: true, primary: true }));
  actions.append(link(t('docs.viewer.download'), url, { download: downloadName(meta), primary: meta.kind !== 'pdf' }));
  body.append(actions);
  const close = el('button', 'btn btn-secondary td-close', t('docs.viewer.close'));
  close.type = 'button';
  const sheet = openSheet({
    title: meta.label,
    body,
    footer: close,
    opener: deps.opener ?? null,
    className: 'td-sheet',
    initialFocus: () => body.querySelector<HTMLElement>('a') ?? close,
    onClose: () => deps.revokeUrl(url),
  });
  close.addEventListener('click', () => sheet.close());
  return sheet;
}

async function showImage(meta: DocMeta, blob: Blob, deps: ViewerDeps & Required<Pick<ViewerDeps, 'createUrl' | 'revokeUrl' | 'readDataUrl'>>): Promise<void> {
  const urls: string[] = []; // blob URLs made for the Download fallback, revoked when the view closes
  const body = el('div', 'td-body td-image-body');
  const status = el('p', 'td-note', t('docs.viewer.opening'));
  status.setAttribute('role', 'status');
  const figure = el('div', 'td-figure');
  body.append(el('p', 'td-note td-tip', t('docs.viewer.tip')), status, figure);
  const close = el('button', 'btn btn-primary td-close', t('docs.viewer.close'));
  close.type = 'button';
  const sheet = openSheet({
    title: meta.label,
    body,
    footer: close,
    opener: deps.opener ?? null,
    className: 'td-viewer',
    initialFocus: () => close,
    onClose: () => { for (const u of urls) deps.revokeUrl(u); },
  });
  close.addEventListener('click', () => sheet.close());
  let dataUrl: string;
  try {
    dataUrl = await deps.readDataUrl(blob);
  } catch {
    sheet.close();
    deps.onError(t('docs.error.open'));
    return;
  }
  const img = el('img', 'td-image');
  img.alt = meta.label;
  img.decoding = 'async';
  img.addEventListener('load', () => { status.textContent = ''; });
  img.addEventListener('error', () => {
    // The browser cannot decode it (a HEIC photo outside Safari): say so and offer the file.
    img.remove();
    status.textContent = t('docs.viewer.imageFailed');
    const actions = el('div', 'td-actions');
    const url = deps.createUrl(blob.type === meta.mime ? blob : new Blob([blob], { type: meta.mime }));
    urls.push(url);
    actions.append(link(t('docs.viewer.download'), url, { download: downloadName(meta), primary: true }));
    figure.append(actions);
  });
  img.src = dataUrl;
  figure.append(img);
}

/**
 * Open a document. Call it straight from the tap's event handler: for a PDF the window must be opened before the first `await`.
 */
export async function openDocument(meta: DocMeta, input: ViewerDeps): Promise<void> {
  const deps = {
    ...input,
    createUrl: input.createUrl ?? ((b: Blob): string => URL.createObjectURL(b)),
    revokeUrl: input.revokeUrl ?? ((u: string): void => URL.revokeObjectURL(u)),
    readDataUrl: input.readDataUrl ?? readAsDataUrl,
  };
  let win: Window | null = null;
  if (meta.kind === 'pdf') {
    try {
      win = (input.openWindow ?? ((url: string, target: string) => window.open(url, target)))('', '_blank');
    } catch {
      win = null;
    }
  }
  let blob: Blob | null = null;
  try {
    blob = await deps.getBlob(meta.key);
  } catch {
    blob = null;
  }
  if (!blob) {
    try { win?.close(); } catch { /* already closed */ }
    deps.onError(t('docs.error.open'));
    return;
  }
  if (meta.kind === 'image') {
    await showImage(meta, blob, deps);
    return;
  }
  const typed = blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' });
  if (win && !win.closed) {
    const url = deps.createUrl(typed);
    try {
      win.location.href = url;
      setTimeout(() => deps.revokeUrl(url), input.revokeAfterMs ?? REVOKE_AFTER_MS);
      return;
    } catch {
      deps.revokeUrl(url);
    }
  }
  openFallback(meta, typed, t('docs.viewer.pdfBlocked'), deps);
}
