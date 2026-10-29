import { installClientErrorReporter } from '@/modules/clientErrors';
import { t } from '@/i18n';

export type ToastType = 'error' | 'success' | 'info';

export function showToast(message: string, type: ToastType): void {
  const container = getOrCreateContainer();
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
