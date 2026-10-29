import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api/client';
import { __resetAccountDialogsForTests, openDeleteConfirmDialog, openDeleteIntroDialog, runExport } from '@/modules/accountDeleteDialog';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  document.body.innerHTML = '<main id="page"><button id="opener" type="button">Delete</button></main>';
});
afterEach(() => {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  __resetAccountDialogsForTests();
  vi.restoreAllMocks();
});

describe('intro dialog', () => {
  it('is an alertdialog with focus on Cancel, the page behind inert, and says what stays and for how long', () => {
    const opener = $('opener');
    opener.focus();
    openDeleteIntroDialog({ opener, onContinue: async () => {} });
    const modal = document.querySelector('[role="alertdialog"]') as HTMLElement;
    expect(modal.getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement?.id).toBe('delete-account-cancel');
    expect($('page').hasAttribute('inert')).toBe(true);
    expect(modal.textContent).toContain('14 days');
    expect(modal.textContent).toContain('cannot be undone');
    expect(modal.textContent).toContain('Download your data first');
  });

  it('Escape and Cancel close it, focus returns to the opener, the page is usable again', () => {
    const opener = $('opener');
    opener.focus();
    openDeleteIntroDialog({ opener, onContinue: async () => {} });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.getElementById('delete-account-dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect($('page').hasAttribute('inert')).toBe(false);
  });

  it('the export runs first, saves the file and reports it without leaving the dialog', async () => {
    const save = vi.fn();
    openDeleteIntroDialog({ onContinue: async () => {} }, { exportData: async () => new Blob(['{}']), save });
    $('delete-account-export').click();
    await flush();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]![1]).toMatch(/^travelmap-export-\d{4}-\d{2}-\d{2}\.json$/);
    expect($('delete-account-dialog').querySelector('[role="status"]')?.textContent).toContain('downloaded');
    expect(document.getElementById('delete-account-dialog')).not.toBeNull();
  });

  it('a failed export is a role=alert message and nothing is saved', async () => {
    const save = vi.fn();
    openDeleteIntroDialog({ onContinue: async () => {} }, { exportData: async () => { throw new ApiError(429, 'rate_limited'); }, save });
    $('delete-account-export').click();
    await flush();
    expect(save).not.toHaveBeenCalled();
    expect($('delete-account-error').textContent).toContain('Too many');
    expect($('delete-account-error').getAttribute('role')).toBe('alert');
  });

  it('Continue starts the sign-in once (double click) and stays busy; a failure comes back honest', async () => {
    const onContinue = vi.fn().mockRejectedValueOnce(new Error('x'));
    openDeleteIntroDialog({ onContinue });
    $('delete-account-continue').click();
    $('delete-account-continue').click();
    expect(onContinue).toHaveBeenCalledTimes(1);
    await flush();
    expect($('delete-account-error').textContent).toContain('Nothing was deleted');
    expect(($('delete-account-continue') as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('confirmation dialog', () => {
  const open = (extra: Partial<Parameters<typeof openDeleteConfirmDialog>[0]> = {}, remove = vi.fn().mockResolvedValue({ state: 'deleted' })) => {
    const onDeleted = vi.fn();
    const onReauth = vi.fn().mockResolvedValue(undefined);
    openDeleteConfirmDialog({ email: 'ana@example.com', onDeleted, onReauth, ...extra }, { remove });
    return { onDeleted, onReauth, remove };
  };
  const type = (v: string) => {
    const input = $('delete-account-confirm-input') as HTMLInputElement;
    input.value = v;
    input.dispatchEvent(new Event('input'));
  };

  it('focus starts in the field; the irreversible button stays disabled until the address matches', () => {
    open();
    expect(document.activeElement?.id).toBe('delete-account-confirm-input');
    const confirm = $('delete-account-confirm') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    type('ana@exampl');
    expect(confirm.disabled).toBe(true);
    type(' ANA@example.com ');
    expect(confirm.disabled).toBe(false);
    expect($('delete-account-confirm-input').getAttribute('aria-describedby')).toContain('delete-account-error');
  });

  it('sends the typed address once and leaves through onDeleted (200 -> not pending)', async () => {
    const { remove, onDeleted } = open();
    type('ana@example.com');
    $('delete-account-confirm').click();
    $('delete-account-confirm').click();
    await flush();
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith('ana@example.com');
    expect(onDeleted).toHaveBeenCalledWith(false);
    expect(document.getElementById('delete-account-dialog')).toBeNull();
  });

  it('202 deleting is passed on as pending', async () => {
    const { onDeleted } = open({}, vi.fn().mockResolvedValue({ state: 'deleting' }));
    type('ana@example.com');
    $('delete-account-confirm').click();
    await flush();
    expect(onDeleted).toHaveBeenCalledWith(true);
  });

  it('403 reauth_required offers "Sign in again", which restarts the round trip', async () => {
    const { onReauth, onDeleted } = open({}, vi.fn().mockRejectedValue(new ApiError(403, 'reauth_required')));
    type('ana@example.com');
    $('delete-account-confirm').click();
    await flush();
    expect($('delete-account-error').textContent).toContain('Nothing was deleted');
    expect(onDeleted).not.toHaveBeenCalled();
    $('delete-account-reauth').click();
    expect(onReauth).toHaveBeenCalledTimes(1);
  });

  it.each([
    [new ApiError(503, 'try_again_later'), 'not available'],
    [new ApiError(429, 'rate_limited'), 'Too many'],
    [new ApiError(422, 'confirmation_mismatch'), 'not the address'],
    [new TypeError('Failed to fetch'), 'reach the server'],
  ])('%#: the message is shown in the dialog, nothing leaves, and the form is usable again', async (err, text) => {
    const { onDeleted } = open({}, vi.fn().mockRejectedValue(err));
    type('ana@example.com');
    $('delete-account-confirm').click();
    await flush();
    expect($('delete-account-error').textContent).toContain(text);
    expect(onDeleted).not.toHaveBeenCalled();
    expect(($('delete-account-confirm') as HTMLButtonElement).disabled).toBe(false);
    expect(($('delete-account-confirm-input') as HTMLInputElement).disabled).toBe(false);
  });

  it('409 account_deleting means it is already under way: leave as pending', async () => {
    const { onDeleted } = open({}, vi.fn().mockRejectedValue(new ApiError(409, 'account_deleting')));
    type('ana@example.com');
    $('delete-account-confirm').click();
    await flush();
    expect(onDeleted).toHaveBeenCalledWith(true);
  });

  it('an account with no address is confirmed by typing DELETE', () => {
    open({ email: '' });
    const confirm = $('delete-account-confirm') as HTMLButtonElement;
    type('ana@example.com');
    expect(confirm.disabled).toBe(true);
    type('delete');
    expect(confirm.disabled).toBe(false);
  });

  it('Escape closes it while idle', () => {
    open();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.getElementById('delete-account-dialog')).toBeNull();
  });
});

describe('runExport', () => {
  it('never throws: a network error is a message', async () => {
    const r = await runExport({ exportData: async () => { throw new TypeError('offline'); } });
    expect(r.ok).toBe(false);
    expect(r.message).toContain('reach the server');
  });
});
