/**
 * Keyboard contract of a modal that already exists in the page markup (role=dialog, aria-modal):
 * focus moves in on open, Tab/Shift+Tab cycle inside, Escape closes (unless `canClose()` says no, e.g.
 * while a request runs), the page behind is inert, and focus returns to the opener on close.
 * Same behaviour as modules/deleteTripDialog.ts, for dialogs that toggle `hidden` instead of being built.
 */

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

export interface ModalFocusOptions {
  /** The overlay/modal whose descendants Tab may reach. */
  modal: HTMLElement;
  /** Where focus goes on open; defaults to the first focusable control. */
  initialFocus?: () => HTMLElement | null;
  /** Elements that must not be reachable while open (the page behind). */
  inertTargets: () => Array<Element | null>;
  /** Escape asks to close; return false to refuse (request in flight). */
  canClose: () => boolean;
  /** Close the dialog (the caller hides it and calls release()). */
  requestClose: () => void;
}

export interface ModalFocusHandle {
  /** Remove listeners and the inert state, return focus to the opener (if still in the page). */
  release(): void;
}

function visibleFocusables(modal: HTMLElement): HTMLElement[] {
  return Array.from(modal.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => !el.closest('[hidden]'));
}

export function engageModalFocus(opts: ModalFocusOptions): ModalFocusHandle {
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const inert = opts.inertTargets().filter((el): el is Element => el !== null && !el.hasAttribute('inert'));
  inert.forEach((el) => el.setAttribute('inert', ''));

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (opts.canClose()) opts.requestClose();
      return;
    }
    if (e.key !== 'Tab') return;
    const items = visibleFocusables(opts.modal);
    if (items.length === 0) {
      e.preventDefault();
      return;
    }
    const first = items[0]!;
    const last = items[items.length - 1]!;
    const active = document.activeElement;
    const outside = !opts.modal.contains(active);
    if (e.shiftKey && (active === first || outside)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || outside)) {
      e.preventDefault();
      first.focus();
    }
  }
  document.addEventListener('keydown', onKeydown);

  (opts.initialFocus?.() ?? visibleFocusables(opts.modal)[0] ?? opts.modal).focus();

  return {
    release(): void {
      document.removeEventListener('keydown', onKeydown);
      inert.forEach((el) => el.removeAttribute('inert'));
      if (opener?.isConnected) opener.focus();
    },
  };
}
