// Mobile Wave 1, package D: the Sheet primitive (native <dialog>, with the overlay fallback).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerCatalog } from '@/i18n';
import { es } from '@/i18n/catalog/es/sheet';
import { openSheet, supportsNativeDialog, type SheetHandle } from '@/modules/sheet';
import { setLocale } from '@/i18n/locale';

registerCatalog('es', es);

type Proto = { showModal?: () => void; close?: () => void };
const proto = (): Proto => HTMLDialogElement.prototype as unknown as Proto;

function installShim(): void {
  proto().showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  proto().close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
}

function content(): { body: HTMLElement; footer: HTMLElement; first: HTMLButtonElement } {
  const body = document.createElement('div');
  const first = document.createElement('button');
  first.textContent = 'Name';
  body.append(first);
  const footer = document.createElement('div');
  const save = document.createElement('button');
  save.textContent = 'Save';
  footer.append(save);
  return { body, footer, first };
}

describe('openSheet (native dialog)', () => {
  let opener: HTMLButtonElement;
  let sheet: SheetHandle | null = null;
  beforeEach(() => {
    installShim();
    document.body.innerHTML = '<button id="opener">Open</button>';
    opener = document.getElementById('opener') as HTMLButtonElement;
    opener.focus();
  });
  afterEach(() => { sheet?.close(); sheet = null; });

  it('opens a labelled modal dialog with a fixed footer and a labelled close button', () => {
    const c = content();
    sheet = openSheet({ title: 'Edit stop', body: c.body, footer: c.footer });
    expect(sheet.element.tagName).toBe('DIALOG');
    expect(sheet.element.hasAttribute('open')).toBe(true);
    const panel = sheet.element.querySelector('[role]') as HTMLElement;
    expect(panel.getAttribute('role')).toBe('dialog');
    expect(panel.getAttribute('aria-modal')).toBe('true');
    const title = document.getElementById(panel.getAttribute('aria-labelledby')!);
    expect(title?.textContent).toBe('Edit stop');
    expect(sheet.element.querySelector('.jp-sheet__footer')?.textContent).toBe('Save');
    const close = sheet.element.querySelector<HTMLButtonElement>('.jp-sheet__close')!;
    expect(close.getAttribute('aria-label')).toBe('Close');
    expect(close.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(document.documentElement.classList.contains('jp-sheet-open')).toBe(true);
  });

  it('focuses the first control by default, or the configured one', () => {
    const c = content();
    sheet = openSheet({ title: 'T', body: c.body });
    expect(document.activeElement).toBe(c.first);
    sheet.close();
    const c2 = content();
    const safe = c2.footer.querySelector('button')!;
    sheet = openSheet({ title: 'T', body: c2.body, footer: c2.footer, role: 'alertdialog', initialFocus: () => safe });
    expect(document.activeElement).toBe(safe);
    expect(sheet.element.querySelector('[role]')!.getAttribute('role')).toBe('alertdialog');
  });

  it('closes with the button, returns focus to the opener, releases scroll lock, calls onClose once', () => {
    const onClose = vi.fn();
    sheet = openSheet({ title: 'T', body: content().body, onClose });
    sheet.element.querySelector<HTMLButtonElement>('.jp-sheet__close')!.click();
    expect(document.querySelector('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect(document.documentElement.classList.contains('jp-sheet-open')).toBe(false);
    sheet.close();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on Escape (cancel) unless canClose refuses', () => {
    let allow = false;
    sheet = openSheet({ title: 'T', body: content().body, canClose: () => allow });
    const cancel = new Event('cancel', { cancelable: true });
    sheet.element.dispatchEvent(cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(document.querySelector('dialog')).not.toBeNull();
    allow = true;
    sheet.element.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(document.querySelector('dialog')).toBeNull();
  });

  it('closes on backdrop click, but not for an alertdialog', () => {
    sheet = openSheet({ title: 'T', body: content().body });
    sheet.element.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    sheet.element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(document.querySelector('dialog')).toBeNull();
    sheet = openSheet({ title: 'T', body: content().body, role: 'alertdialog' });
    sheet.element.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    sheet.element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(document.querySelector('dialog')).not.toBeNull();
  });

  it('keeps the scroll lock until the last of two sheets closes', () => {
    const a = openSheet({ title: 'A', body: content().body });
    const b = openSheet({ title: 'B', body: content().body });
    a.close();
    expect(document.documentElement.classList.contains('jp-sheet-open')).toBe(true);
    b.close();
    expect(document.documentElement.classList.contains('jp-sheet-open')).toBe(false);
  });

  it('labels the close button in Spanish', () => {
    setLocale('es');
    sheet = openSheet({ title: 'T', body: content().body });
    expect(sheet.element.querySelector('.jp-sheet__close')!.getAttribute('aria-label')).toBe('Cerrar');
  });
});

describe('openSheet (no showModal: overlay fallback)', () => {
  let saved: Proto;
  let sheet: SheetHandle | null = null;
  beforeEach(() => {
    saved = { showModal: proto().showModal, close: proto().close };
    delete proto().showModal;
    document.body.innerHTML = '<main id="page"><button id="opener">Open</button></main>';
    (document.getElementById('opener') as HTMLElement).focus();
  });
  afterEach(() => {
    sheet?.close();
    sheet = null;
    Object.assign(proto(), saved);
  });

  it('detects the missing API and builds overlay + modal with the same contract', () => {
    expect(supportsNativeDialog()).toBe(false);
    const c = content();
    sheet = openSheet({ title: 'T', body: c.body, footer: c.footer });
    expect(sheet.element.tagName).toBe('DIV');
    expect(sheet.element.classList.contains('overlay')).toBe(true);
    const panel = sheet.element.querySelector('[role="dialog"]')!;
    expect(panel.getAttribute('aria-modal')).toBe('true');
    expect(document.getElementById('page')!.hasAttribute('inert')).toBe(true);
    expect(document.activeElement).toBe(c.first);
  });

  it('closes on Escape, restores the page and returns focus', () => {
    sheet = openSheet({ title: 'T', body: content().body });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.querySelector('.jp-sheet')).toBeNull();
    expect(document.getElementById('page')!.hasAttribute('inert')).toBe(false);
    expect(document.activeElement).toBe(document.getElementById('opener'));
  });
});
