import { installClientErrorReporter } from '@/modules/clientErrors';
import { t } from '@/i18n';

export type ToastType = 'error' | 'success' | 'info';

export function showToast(message: string, type: ToastType): void {
  const container = getOrCreateContainer();
  placeContainer(container);
  const card = buildCard(message, type);
  container.prepend(card);
  scheduleAutoDismiss(card);
}

export function installGlobalErrorHandler(): void {
  // Also report uncaught errors to the backend (once per page load, opt-out friendly: modules/clientErrors.ts).
  installClientErrorReporter();
  window.addEventListener('unhandledrejection', (event) => {
    event.preventDefault();
    // A 401 already produced the "session ended" notice in
    // the API client; do not stack a generic error toast on top of it.
    if (isUnauthorizedApiError(event.reason)) return;
    showToast(t('common.unexpectedError'), 'error');
  });
}

// Duck-typed (not instanceof) to avoid a toast.ts -> api/client.ts import cycle.
function isUnauthorizedApiError(reason: unknown): boolean {
  if (typeof reason !== 'object' || reason === null) return false;
  const r = reason as { name?: unknown; status?: unknown };
  return r.name === 'ApiError' && r.status === 401;
}

function getOrCreateContainer(): HTMLElement {
  const existing = document.getElementById('toast-container');
  if (existing) return existing;
  const container = document.createElement('div');
  container.id = 'toast-container';
  container.setAttribute('role', 'region');
  container.setAttribute('aria-label', t('common.notifications'));
  container.setAttribute('aria-live', 'polite');
  document.body.appendChild(container);
  return container;
}

/**
 * A modal <dialog> (Sheet) lives in the top layer, above any z-index, and makes the rest of the page inert: a
 * toast left in <body> would sit under its backdrop and could not be dismissed. While one is open the
 * container moves inside the topmost open dialog (same top layer, still clickable) and goes back to <body>
 * when that dialog closes. Without an open dialog nothing changes; if the move fails the toast stays in <body>.
 */
function placeContainer(container: HTMLElement): void {
  try {
    const open = document.querySelectorAll<HTMLDialogElement>('dialog[open]');
    const dialog = open.length > 0 ? open[open.length - 1]! : null;
    if (!dialog) {
      if (container.parentElement !== document.body) document.body.appendChild(container);
      return;
    }
    if (container.parentElement === dialog) return;
    dialog.appendChild(container);
    dialog.addEventListener(
      'close',
      () => {
        if (container.parentElement === dialog) document.body.appendChild(container);
      },
      { once: true },
    );
  } catch {
    /* keep the container wherever it is */
  }
}

function buildCard(message: string, type: ToastType): HTMLElement {
  const card = document.createElement('div');
  card.className = `toast toast--${type}`;
  card.setAttribute('role', type === 'error' ? 'alert' : 'status');
  if (type === 'error') card.setAttribute('aria-live', 'assertive');

  const msg = document.createElement('span');
  msg.className = 'toast-msg';
  msg.textContent = message;

  const btn = document.createElement('button');
  btn.className = 'toast-close';
  btn.setAttribute('aria-label', t('common.dismiss'));
  btn.textContent = '×';

  card.appendChild(msg);
  card.appendChild(btn);

  btn.addEventListener('click', () => dismiss(card));

  return card;
}

function scheduleAutoDismiss(card: HTMLElement): void {
  setTimeout(() => dismiss(card), 4000);
}

function dismiss(card: HTMLElement): void {
  card.classList.add('toast--exiting');
  setTimeout(() => card.remove(), 200);
}
