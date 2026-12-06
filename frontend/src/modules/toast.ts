import { installClientErrorReporter } from '@/modules/clientErrors';
import { t } from '@/i18n';

export type ToastType = 'error' | 'success' | 'info';

/**
 * How long a toast stays when nobody is on it. An error is read after the finger lifts and often says what to do
 * next, so it stays 10 s (it was 4 s); the rest 6 s. The timer is paused while the pointer, a finger or the keyboard
 * focus is on the toast and starts again in full when they leave (WCAG 2.2.1), and the close button is always there.
 */
export const TOAST_MS: Readonly<Record<ToastType, number>> = { error: 10000, success: 6000, info: 6000 };

export function showToast(message: string, type: ToastType): void {
  const container = getOrCreateContainer();
  placeContainer(container);
  const card = buildCard(message, type);
  container.prepend(card);
  scheduleAutoDismiss(card, type);
}

let globalErrorHandlerInstalled = false;

export function installGlobalErrorHandler(): void {
  // Also report uncaught errors to the backend (once per page load, opt-out friendly: modules/clientErrors.ts).
  installClientErrorReporter();
  // Once per document: the in-document handoff (modules/appRouter.ts) runs a second page's init in the same document.
  if (globalErrorHandlerInstalled) return;
  globalErrorHandlerInstalled = true;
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

function scheduleAutoDismiss(card: HTMLElement, type: ToastType): void {
  const held = { pointer: false, focus: false };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const sync = (): void => {
    clearTimeout(timer);
    timer = held.pointer || held.focus ? undefined : setTimeout(() => dismiss(card), TOAST_MS[type]);
  };
  // pointerenter fires for a touch too (and pointerleave when the finger lifts), so one pair covers mouse and finger.
  const events = [
    ['pointerenter', 'pointer', true], ['pointerdown', 'pointer', true], ['pointerleave', 'pointer', false],
    ['pointercancel', 'pointer', false], ['focusin', 'focus', true], ['focusout', 'focus', false],
  ] as const;
  for (const [name, key, on] of events) card.addEventListener(name, () => { held[key] = on; sync(); });
  sync();
}

function dismiss(card: HTMLElement): void {
  card.classList.add('toast--exiting');
  setTimeout(() => card.remove(), 200);
}
