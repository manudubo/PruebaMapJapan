// Mobile Wave 3, package O: the former hand-built dialogs now open as Sheets (a native <dialog>).
// jsdom has no showModal, so a small shim stands in for it (as tests/sheet.test.ts does); the overlay
// fallback path is covered by the per-dialog tests next to this file.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join, resolve } from 'path';
import { openDeleteTripDialog } from '@/modules/deleteTripDialog';
import { openTransferDialog, __resetTransferDialogForTests } from '@/pages/transferDialog';
import { __resetAccountDialogsForTests, openDeleteConfirmDialog, openDeleteIntroDialog } from '@/modules/accountDeleteDialog';
import { openPasswordChangeDialog, type PasswordChangeHandle } from '@/modules/passwordChangeDialog';
import type { AuthFlowResult } from '@/api/authFlows';

vi.mock('@/auth/keycloak', () => ({
  hasSessionHint: () => true,
  keycloak: { login: vi.fn(async () => {}) },
  loginRedirectUri: () => 'https://app.test/dashboard.html',
  getToken: vi.fn(async () => 'tok'),
  keycloakBaseUrl: (raw: string | undefined) => raw ?? 'http://kc.test',
  KEYCLOAK_REALM: 'japan-trip',
}));
vi.mock('@/modules/toast', () => ({ showToast: vi.fn() }));

import { showOnboardingDialog } from '@/modules/passkeyCampaign';

type Proto = { showModal?: () => void; close?: () => void };
const proto = (): Proto => HTMLDialogElement.prototype as unknown as Proto;
let saved: Proto = {};

const q = <T extends HTMLElement>(sel: string): T => document.querySelector<T>(sel)!;
const flush = () => new Promise((r) => setTimeout(r, 0));
const LOSS = { cities: 1, days: 1, places: 1 };

function panelOf(id: string): HTMLElement {
  const root = document.getElementById(id)!;
  expect(root.tagName, `#${id} is a native dialog`).toBe('DIALOG');
  expect(root.hasAttribute('open')).toBe(true);
  return root.querySelector<HTMLElement>('.jp-sheet__panel')!;
}
function nameOf(panel: HTMLElement): string {
  return document.getElementById(panel.getAttribute('aria-labelledby')!)!.textContent!;
}
function escape(id: string): void {
  document.getElementById(id)!.dispatchEvent(new Event('cancel', { cancelable: true }));
}
function backdrop(id: string): void {
  document.getElementById(id)!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  document.getElementById(id)!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}

beforeEach(() => {
  saved = { showModal: proto().showModal, close: proto().close };
  proto().showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  proto().close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
  document.body.innerHTML = '<main id="page"><button id="opener" type="button">Open</button></main>';
  q('#opener').focus();
});
afterEach(() => {
  __resetTransferDialogForTests();
  __resetAccountDialogsForTests();
  document.body.innerHTML = '';
  proto().showModal = saved.showModal;
  proto().close = saved.close;
  if (!saved.showModal) delete proto().showModal;
  if (!saved.close) delete proto().close;
});

describe('destructive dialogs: alertdialog, focus on the safe option, no accidental dismissal', () => {
  it('delete trip', async () => {
    let finish!: () => void;
    const remove = vi.fn(() => new Promise<void>((res) => { finish = res; }));
    openDeleteTripDialog({ tripId: '7', name: 'Japan', loss: LOSS, opener: q('#opener'), onDeleted: vi.fn() }, { remove });
    const panel = panelOf('delete-trip-dialog');
    expect(panel.getAttribute('role')).toBe('alertdialog');
    expect(nameOf(panel)).toBe('Delete this trip?');
    expect(document.getElementById(panel.getAttribute('aria-describedby')!)!.textContent).toContain('“Japan”');
    expect(document.activeElement).toBe(q('#delete-trip-cancel'));

    backdrop('delete-trip-dialog'); // a tap beside the sheet does not cancel a destructive question
    expect(document.getElementById('delete-trip-dialog')).not.toBeNull();

    q('#delete-trip-confirm').click();
    escape('delete-trip-dialog'); // not while the request runs
    expect(document.getElementById('delete-trip-dialog')).not.toBeNull();
    finish();
    await flush();
    expect(document.getElementById('delete-trip-dialog')).toBeNull();
  });

  it('delete trip: Escape closes it when idle and focus goes back to the opener', () => {
    openDeleteTripDialog({ tripId: '7', name: 'Japan', loss: LOSS, opener: q('#opener'), onDeleted: vi.fn() }, { remove: vi.fn() });
    escape('delete-trip-dialog');
    expect(document.getElementById('delete-trip-dialog')).toBeNull();
    expect(document.activeElement).toBe(q('#opener'));
  });

  it('ownership transfer', () => {
    openTransferDialog({
      title: 'Offer ownership', lead: ['Ana will own it.'], consequencesTitle: 'If they accept:', consequences: ['You become an editor.'],
      confirmLabel: 'Offer', busyLabel: 'Offering…', onConfirm: async () => {}, errorText: () => 'no', opener: q('#opener'),
    });
    const panel = panelOf('transfer-dialog');
    expect(panel.getAttribute('role')).toBe('alertdialog');
    expect(nameOf(panel)).toBe('Offer ownership');
    expect(document.activeElement?.textContent).toBe('Cancel');
    backdrop('transfer-dialog');
    expect(document.getElementById('transfer-dialog')).not.toBeNull();
  });

  it('delete account, both steps', () => {
    openDeleteIntroDialog({ onContinue: async () => {} });
    let panel = panelOf('delete-account-dialog');
    expect(panel.getAttribute('role')).toBe('alertdialog');
    expect(document.activeElement).toBe(q('#delete-account-cancel'));
    expect(q('#delete-account-continue')).toBeTruthy();
    backdrop('delete-account-dialog');
    expect(document.getElementById('delete-account-dialog')).not.toBeNull();
    q('#delete-account-cancel').click();
    expect(document.getElementById('delete-account-dialog')).toBeNull();

    __resetAccountDialogsForTests();
    openDeleteConfirmDialog({ email: 'ana@example.com', onReauth: async () => {}, onDeleted: vi.fn() });
    panel = panelOf('delete-account-dialog');
    expect(panel.getAttribute('role')).toBe('alertdialog');
    expect(document.activeElement).toBe(q('#delete-account-confirm-input')); // the field, not the irreversible button
    expect(q<HTMLButtonElement>('#delete-account-confirm').disabled).toBe(true);
  });
});

describe('a request in flight outlives any attempt to close the dialog', () => {
  const escapeKey = (id: string) => {
    const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.getElementById(id)!.dispatchEvent(e);
    return e.defaultPrevented;
  };

  it('Escape twice while deleting keeps the dialog, and onDeleted runs when DELETE resolves', async () => {
    let finish!: () => void;
    const onDeleted = vi.fn();
    openDeleteTripDialog({ tripId: '7', name: 'Japan', loss: LOSS, opener: q('#opener'), onDeleted }, { remove: () => new Promise<void>((res) => { finish = res; }) });
    q('#delete-trip-confirm').click();
    expect(escapeKey('delete-trip-dialog')).toBe(true); // the keydown is cancelled: the browser gets no close request
    expect(escapeKey('delete-trip-dialog')).toBe(true);
    expect(document.getElementById('delete-trip-dialog')).not.toBeNull();
    finish();
    await flush();
    expect(onDeleted).toHaveBeenCalledTimes(1);
    expect(document.getElementById('delete-trip-dialog')).toBeNull();
  });

  it('a close the browser forces anyway (non-cancelable cancel) is undone, and the callback still runs', async () => {
    let finish!: () => void;
    const onDeleted = vi.fn();
    openDeleteTripDialog({ tripId: '7', name: 'Japan', loss: LOSS, opener: q('#opener'), onDeleted }, { remove: () => new Promise<void>((res) => { finish = res; }) });
    q('#delete-trip-confirm').click();
    (document.getElementById('delete-trip-dialog') as HTMLDialogElement).close(); // what Chrome does on the second Escape
    expect(document.getElementById('delete-trip-dialog')!.hasAttribute('open')).toBe(true);
    finish();
    await flush();
    expect(onDeleted).toHaveBeenCalledTimes(1);
  });

  it('a press inside the panel that ends on the backdrop does not close a form dialog', () => {
    const first = showOnboardingDialog({ mode: 'passkey', start: async () => {}, locale: 'en' });
    const dialog = document.getElementById('passkey-onboarding')!;
    q('#passkey-onboarding-body').dispatchEvent(new Event('pointerdown', { bubbles: true })); // selection starts in the text
    dialog.dispatchEvent(new MouseEvent('click', { bubbles: true })); // and is released over the backdrop
    expect(document.getElementById('passkey-onboarding')).not.toBeNull();
    dialog.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    dialog.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    return expect(first).resolves.toBe('later');
  });
});

describe('native Sheet keeps Tab inside the panel', () => {
  const tab = (id: string, shiftKey = false) => document.getElementById(id)!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true }));

  it('wraps from the last control to the close button and back', () => {
    openDeleteTripDialog({ tripId: '7', name: 'Japan', loss: LOSS, opener: q('#opener'), onDeleted: vi.fn() }, { remove: vi.fn() });
    q('#delete-trip-confirm').focus();
    tab('delete-trip-dialog');
    expect(document.activeElement).toBe(q('.jp-sheet__close'));
    tab('delete-trip-dialog', true);
    expect(document.activeElement).toBe(q('#delete-trip-confirm'));
  });
});

describe('form dialogs: dialog role, close by Escape and backdrop', () => {
  const ok = (): AuthFlowResult => ({ status: 201, ok: true, error: null, retryAfter: null, attemptsRemaining: null, sentTo: 'a***@b.com' });

  it('password change keeps the OTP field, the fixed footer and the submit link to its form', async () => {
    const onClose = vi.fn();
    const handle: PasswordChangeHandle = openPasswordChangeDialog(
      { email: 'ana@example.com', opener: q('#opener'), onClose },
      { request: async () => ok(), confirm: async () => ok(), toast: vi.fn(), locale: 'en' },
    );
    const panel = panelOf('password-change-dialog');
    expect(panel.getAttribute('role')).toBe('dialog');
    expect(nameOf(panel)).toBe('Change password');
    await vi.waitFor(() => expect(document.activeElement).toBe(q('#pwchange-code')));
    const code = q<HTMLInputElement>('#pwchange-code');
    expect(code.getAttribute('autocomplete')).toBe('one-time-code'); // enhanceOtpInput is untouched
    expect(code.inputMode).toBe('numeric');
    const footer = q('#password-change-dialog .jp-sheet__footer');
    expect(footer.contains(q('#pwchange-submit'))).toBe(true);
    expect(q('#pwchange-submit').getAttribute('form')).toBe(q('#password-change-dialog form').id);
    backdrop('password-change-dialog');
    expect(document.getElementById('password-change-dialog')).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
    handle.close(); // safe twice
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('passkey onboarding: Escape and the backdrop mean "Not now"', async () => {
    const first = showOnboardingDialog({ mode: 'passkey', start: async () => {}, locale: 'en' });
    const panel = panelOf('passkey-onboarding');
    expect(panel.getAttribute('role')).toBe('dialog');
    expect(document.activeElement).toBe(q('#passkey-onboarding-create'));
    escape('passkey-onboarding');
    expect(await first).toBe('later');

    const second = showOnboardingDialog({ mode: 'password', start: async () => {}, locale: 'es' });
    expect(panelOf('passkey-onboarding').lang).toBe('es');
    backdrop('passkey-onboarding');
    expect(await second).toBe('later');
  });
});

describe('no hand-built overlay is left', () => {
  const SRC = resolve(__dirname, '..', 'src');
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : []));

  it('only the Sheet fallback and the AI planner still build .overlay / .modal markup', () => {
    const offenders = files(SRC)
      .filter((f) => !/modules[\\/]sheet\.ts$|pages[\\/]aiPlanner\.ts$/.test(f))
      .filter((f) => /className\s*=\s*['"`][^'"`]*(?<![\w-])(overlay|modal)(?![\w-])|classList\.add\(\s*['"](overlay|modal)['"]/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('the HTML pages no longer carry an .overlay element', () => {
    for (const page of readdirSync(resolve(__dirname, '..')).filter((f) => f.endsWith('.html'))) {
      expect(readFileSync(resolve(__dirname, '..', page), 'utf8'), page).not.toMatch(/class="[^"]*(?<![\w-])overlay(?![\w-])/);
    }
  });

  it('the create-trip fields ask for sentence capitals and a Next key, and the description grows with its text', () => {
    const html = readFileSync(resolve(__dirname, '..', 'dashboard.html'), 'utf8');
    const name = html.match(/<input[^>]*id="trip-name"[^>]*>/)![0];
    expect(name).toContain('enterkeyhint="next"');
    expect(name).toContain('autocapitalize="sentences"');
    expect(html.match(/<textarea[^>]*id="trip-description"[^>]*>/)![0]).toContain('autocapitalize="sentences"');
    expect(readFileSync(resolve(__dirname, '..', 'src', 'styles', 'dashboard.css'), 'utf8')).toMatch(/#trip-description\s*\{[^}]*field-sizing:\s*content/);
  });
});
