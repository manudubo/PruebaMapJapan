// The profile page, the passkey list, the delete-passkey rules and the account deletion in Spanish (I18N-01).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { initI18n } from '@/i18n';
import { setLocale } from '@/i18n/locale';
import { buildPasskeyItem, emptyPasskeysMessage, renderPasskeyList, renderPasskeyListError } from '@/modules/passkeyList';
import { deleteBusyMessage, deleteFailedMessage, deleteGoneMessage, deleteLastMessage, deleteNotFreshMessage, deletedMessage } from '@/modules/passkeyDelete';
import { DELETE_MESSAGES, EXPORT_MESSAGES, classifyDeleteFailure, exportFailureMessage } from '@/modules/accountDeleteMessages';
import { ApiError } from '@/api/client';
import { openDeleteConfirmDialog, openDeleteIntroDialog, runExport, __resetAccountDialogsForTests } from '@/modules/accountDeleteDialog';

const text = (el: Element | null | undefined): string => (el?.textContent ?? '').trim();
const page = (name: string): string => {
  const html = readFileSync(resolve(__dirname, '..', name), 'utf8');
  return html.slice(html.indexOf('<head>'), html.indexOf('</html>'));
};

beforeEach(() => setLocale('es'));
afterEach(() => {
  __resetAccountDialogsForTests();
  document.body.innerHTML = '';
  document.documentElement.lang = 'en';
});

describe('profile.html in Spanish', () => {
  it('sets <html lang> and every marked text from the catalog', () => {
    document.documentElement.innerHTML = page('profile.html');
    initI18n();
    expect(document.documentElement.lang).toBe('es');
    expect(document.title).toBe('Mi perfil');
    expect(text(document.getElementById('profile-name'))).toBe('Mi perfil');
    expect(text(document.getElementById('section-info-title'))).toBe('Información de la cuenta');
    expect(text(document.getElementById('btn-change-password'))).toBe('Cambiar contraseña');
    expect(text(document.getElementById('btn-add-passkey'))).toBe('Agregar passkey');
    expect(document.querySelector('#btn-add-passkey svg')).not.toBeNull();
    expect(text(document.getElementById('section-data-title'))).toBe('Tus datos');
    expect(text(document.getElementById('btn-export'))).toBe('Descargar mis datos');
    expect(text(document.getElementById('btn-delete-account'))).toBe('Eliminar mi cuenta…');
    expect(text(document.getElementById('btn-logout'))).toBe('Cerrar sesión');
    expect(text(document.querySelector('.passkey-list .loading-row'))).toBe('Cargando passkeys…');
  });

  it('Sign out starts disabled, like the other actions: its listener is wired after sign-in, and a tap before that did nothing', () => {
    document.documentElement.innerHTML = page('profile.html');
    expect((document.getElementById('btn-logout') as HTMLButtonElement).disabled).toBe(true);
    expect(readFileSync(resolve(__dirname, '../src/pages/profile.ts'), 'utf8')).toContain('logoutBtn.disabled = false');
  });

  it('stays English by default', () => {
    setLocale(null);
    document.documentElement.innerHTML = page('profile.html');
    initI18n();
    expect(document.documentElement.lang).toBe('en');
    expect(text(document.getElementById('btn-delete-account'))).toBe('Delete my account…');
  });
});

describe('account-deleted.html in Spanish', () => {
  it('heading, both states and the lists', () => {
    document.documentElement.innerHTML = page('account-deleted.html');
    initI18n();
    expect(document.documentElement.lang).toBe('es');
    expect(document.title).toBe('Cuenta eliminada');
    expect(text(document.getElementById('deleted-title'))).toBe('Tu cuenta fue eliminada');
    expect(text(document.getElementById('deleted-done'))).toMatch(/^Tus viajes, lugares/);
    expect(text(document.getElementById('deleted-pending'))).toMatch(/^Tu cuenta se cerró/);
    expect(text(document.querySelector('li'))).toMatch(/^Copias de seguridad: las copias hechas antes de hoy/);
    expect(text(document.querySelector('a.btn'))).toBe('Ir a la página de inicio');
  });
});

describe('passkey list and delete messages in Spanish', () => {
  it('items, dates, empty and error states', () => {
    const item = buildPasskeyItem({ id: 'a', type: 'webauthn-passwordless', createdDate: Date.UTC(2026, 0, 15, 12) }, () => {});
    expect(text(item.querySelector('.passkey-name'))).toBe('Passkey');
    expect(text(item.querySelector('.passkey-meta'))).toMatch(/^Registrada: 15 ene 2026$/);
    expect(text(item.querySelector('button'))).toBe('Eliminar');
    const list = document.createElement('ul');
    renderPasskeyList(list, [], () => {});
    expect(text(list)).toBe('Todavía no tenés ninguna passkey registrada.');
    expect(emptyPasskeysMessage()).toBe(text(list));
    renderPasskeyListError(list);
    expect(text(list)).toBe('No se pudo cargar la lista de passkeys.');
  });

  it('the four messages around deleting a passkey', () => {
    expect(deleteLastMessage()).toBe('Tenés que registrar otra passkey en otro dispositivo antes de eliminar esta.');
    expect(deleteGoneMessage()).toBe('Esa passkey ya se había eliminado. Se actualizó la lista.');
    expect(deleteBusyMessage()).toBe('Hay otro cambio en tus passkeys en curso. Intentá de nuevo en un momento.');
    expect(deleteFailedMessage()).toMatch(/así que no se cambió nada\. Intentá de nuevo en un momento\.$/);
    expect(deleteNotFreshMessage()).toMatch(/^No se completó el inicio de sesión/);
    expect(deletedMessage()).toBe('Passkey eliminada.');
  });
});

describe('account deletion in Spanish: errors are mapped by status and code, never the server text', () => {
  const err = (status: number, code?: string): ApiError => new ApiError(status, code ?? 'x', 'Server says something else');

  it.each([
    [err(403, 'reauth_required'), 'reauth', /demasiado viejo.*No se eliminó nada/],
    [err(422, 'validation_error'), 'mismatch', /Esa no es la dirección/],
    [err(429), 'rate', /Demasiados intentos/],
    [err(503), 'unavailable', /no está disponible/],
    [err(409, 'account_deleting'), 'in_progress', /en curso/],
    [err(401), 'session', /Tu sesión terminó/],
    [new TypeError('x'), 'network', /No se pudo conectar/],
    [err(500), 'other', /No pudimos saber/],
  ] as const)('%#: %s', (e, kind, re) => {
    expect(classifyDeleteFailure(e)).toBe(kind);
    expect(DELETE_MESSAGES[kind]).toMatch(re);
    expect(DELETE_MESSAGES[kind]).not.toContain('Server says');
  });

  it('export messages', () => {
    expect(EXPORT_MESSAGES.ok).toBe('Tus datos se descargaron como un archivo JSON.');
    expect(exportFailureMessage(err(429))).toMatch(/Demasiadas exportaciones/);
    expect(exportFailureMessage(err(413))).toMatch(/demasiado grandes/);
    expect(exportFailureMessage(new TypeError('x'))).toMatch(/No se pudo conectar/);
  });

  it('the export runs and says so in Spanish', async () => {
    const r = await runExport({ exportData: () => Promise.resolve(new Blob(['{}'])), save: vi.fn() });
    expect(r).toEqual({ ok: true, message: 'Tus datos se descargaron como un archivo JSON.' });
  });
});

describe('delete dialogs in Spanish', () => {
  it('intro dialog', () => {
    openDeleteIntroDialog({ onContinue: () => Promise.resolve() });
    const dialog = document.getElementById('delete-account-dialog')!;
    expect(text(dialog.querySelector('h2'))).toBe('¿Eliminar tu cuenta?');
    expect(text(dialog.querySelector('#delete-account-export'))).toBe('Descargar mis datos (JSON)');
    expect(text(dialog.querySelector('#delete-account-cancel'))).toBe('Cancelar');
    expect(text(dialog.querySelector('#delete-account-continue'))).toBe('Continuar y volver a iniciar sesión');
  });

  it('confirm dialog with an e-mail and without', () => {
    const noop = (): Promise<void> => Promise.resolve();
    openDeleteConfirmDialog({ email: 'ana@example.com', onReauth: noop, onDeleted: () => {} });
    const dialog = document.getElementById('delete-account-dialog')!;
    expect(text(dialog.querySelector('h2'))).toBe('Confirmá: eliminar tu cuenta para siempre');
    expect(text(dialog.querySelector('label'))).toBe('Tu dirección de correo');
    expect(text(dialog.querySelector('.delete-account-hint'))).toBe('Se espera: ana@example.com');
    expect(text(dialog.querySelector('#delete-account-confirm'))).toBe('Eliminar mi cuenta definitivamente');
    __resetAccountDialogsForTests();
    openDeleteConfirmDialog({ email: '', onReauth: noop, onDeleted: () => {} });
    expect(text(document.querySelector('label'))).toBe('Escribí DELETE');
  });
});
