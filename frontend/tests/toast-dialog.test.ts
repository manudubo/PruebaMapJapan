import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { showToast } from '@/modules/toast';

/** A toast fired with a modal <dialog> open must not end up under its backdrop (top layer beats any z-index). */
describe('showToast with a dialog open', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function openDialog(): HTMLDialogElement {
    const dialog = document.createElement('dialog');
    dialog.setAttribute('open', '');
    document.body.appendChild(dialog);
    return dialog;
  }

  it('puts the toast container inside the open dialog', () => {
    const dialog = openDialog();
    showToast('inside', 'error');
    const container = document.getElementById('toast-container')!;
    expect(container.parentElement).toBe(dialog);
    expect(container.textContent).toContain('inside');
  });

  it('moves the container back to body when the dialog closes', () => {
    const dialog = openDialog();
    showToast('x', 'info');
    dialog.removeAttribute('open');
    dialog.dispatchEvent(new Event('close'));
    expect(document.getElementById('toast-container')!.parentElement).toBe(document.body);
  });

  it('uses the topmost dialog, and body again once none is open', () => {
    const first = openDialog();
    const second = openDialog();
    showToast('a', 'info');
    expect(document.getElementById('toast-container')!.parentElement).toBe(second);
    second.removeAttribute('open');
    first.removeAttribute('open');
    showToast('b', 'info');
    expect(document.getElementById('toast-container')!.parentElement).toBe(document.body);
  });

  it('keeps the container in body when no dialog is open', () => {
    showToast('plain', 'success');
    expect(document.getElementById('toast-container')!.parentElement).toBe(document.body);
  });
});
