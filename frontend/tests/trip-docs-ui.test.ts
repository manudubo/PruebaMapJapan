// WP-19: the Documents section, the details sheet, Remove with Undo, the Today entry, the viewer and the sign-out question,
// with the real modules over the in-memory IndexedDB of tests/helpers/fakeIdb.ts.
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { setLocale } from '@/i18n/locale';
import { resetSavedStore } from '@/modules/offlineTrip/store';
import { mountTripDocs, resetTripDocs, type DocsHandle } from '@/modules/tripDocs/mount';
import { resetDocsStore } from '@/modules/tripDocs/store';
import { splitForDay, withDocuments } from '@/modules/tripDocs/today';
import { downloadName, openDocument } from '@/modules/tripDocs/viewer';
import { tripDays } from '@/modules/tripDocs/view';
import { confirmSignOut } from '@/auth/signOutGuard';
import { signOutWarning } from '@/modules/tripDocs/signOut';
import { createTodayExtras } from '@/modules/changeQueue/tools';
import { renderTodayNow } from '@/modules/todayNowCard';
import type { QueueController } from '@/modules/changeQueue/index';
import type { TodayDraw } from '@/modules/todayExtras';
import type { ApiDestination, ApiTrip } from '@/types';
import { createFakeIdb, stubKeyRange } from './helpers/fakeIdb';

const stop = {
  id: '1', trip_id: '7', city_name: 'Kyoto', country: 'Japan', start_date: '2026-03-01', end_date: '2026-03-03', lat: 35.01, lng: 135.76, zoom_level: 12, order_index: 0, version: 1,
  days: [
    {
      id: '2', date: '2026-03-02', label: null, color_hex: null, order_index: 0, version: 1,
      activities: [{ id: '9', name: 'Fushimi Inari', lat: 34.967, lng: 135.773, notes: 'Early', is_optional: false, is_generic: false, maps_url: null, order_index: 0, time: null, version: 4 }],
    },
    { id: '3', date: '2026-03-03', label: null, color_hex: null, order_index: 1, activities: [] },
  ],
} as unknown as ApiDestination;
const trip = { id: '7', name: 'Japan', destinations: [stop], role: 'owner' } as unknown as ApiTrip;
const NOW = (): Date => new Date(2026, 2, 2, 12, 0);

const pdf = (name = 'ticket.pdf', size = 64): File => new File([new Uint8Array(size)], name, { type: 'application/pdf' });
const png = (name = 'qr.png', size = 64): File => new File([new Uint8Array(size)], name, { type: 'image/png' });

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const settle = async (): Promise<void> => { for (let i = 0; i < 30; i++) await tick(); };

function installDialogShim(): void {
  const proto = HTMLDialogElement.prototype as unknown as { showModal?: () => void; close?: () => void };
  proto.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  proto.close = function (this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
}

function stubStorage(storage: { persist(): Promise<boolean>; persisted(): Promise<boolean> }): void {
  Object.defineProperty(navigator, 'storage', { value: storage, configurable: true });
}

async function pick(root: HTMLElement, files: File[]): Promise<void> {
  const input = root.querySelector<HTMLInputElement>('#trip-docs-input')!;
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  input.dispatchEvent(new Event('change'));
  await settle();
}

let idb = createFakeIdb();
let root: HTMLElement;
let onChange: Mock<() => void>;
let handle: DocsHandle;

async function mount(): Promise<void> {
  onChange = vi.fn<() => void>();
  handle = await mountTripDocs({ root, sub: 'u1', trip, onChange });
}

beforeEach(() => {
  installDialogShim();
  localStorage.clear();
  document.body.innerHTML = '<section id="trip-docs" hidden></section>';
  root = document.getElementById('trip-docs')!;
  idb = createFakeIdb();
  vi.stubGlobal('indexedDB', idb.factory);
  stubKeyRange();
  resetSavedStore();
  resetDocsStore();
  resetTripDocs();
});

afterEach(() => {
  Reflect.deleteProperty(navigator, 'storage');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetTripDocs();
});

describe('the Documents section', () => {
  it('shows the empty state with ONE primary action, says "only on this device", and picks files the iOS-friendly way', async () => {
    await mount();
    expect(root.hidden).toBe(false);
    expect(root.querySelector('h2')?.textContent).toBe('Documents');
    expect(root.textContent).toContain('Only on this device. Not uploaded, not synced and not part of the saved trip.');
    expect(root.textContent).toContain('No documents yet.');
    const add = [...root.querySelectorAll('button')].filter((b) => b.textContent === 'Add document');
    expect(add).toHaveLength(1);
    const input = root.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(input.accept).toBe('image/*,application/pdf');
    expect(input.hasAttribute('capture')).toBe(false); // iOS then offers Photo Library, Take Photo and Choose File
    expect(root.querySelectorAll('input[type="file"]')).toHaveLength(1);
    expect(root.querySelector('.trip-docs-undo')?.hasAttribute('hidden')).toBe(true);
  });

  it('adds a file: it is listed with its name, kind and size, the count is said in a live region, and the browser is asked to keep it', async () => {
    const persist = vi.fn(async () => true);
    stubStorage({ persist, persisted: vi.fn(async () => false) });
    await mount();
    expect(persist).not.toHaveBeenCalled(); // never on load
    await pick(root, [pdf('Shinkansen.pdf', 2048)]);
    const rows = root.querySelectorAll('.trip-docs-row');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.querySelector('.trip-docs-label')?.textContent).toBe('Shinkansen.pdf');
    expect(rows[0]!.querySelector('.trip-docs-meta')?.textContent).toBe('PDF file, 2 KB');
    const status = root.querySelector('#trip-docs-status')!;
    expect(status.getAttribute('role')).toBe('status');
    expect(status.textContent).toBe('Added 1 document. It stays only on this device.');
    expect(persist).toHaveBeenCalledTimes(1);
    expect(root.textContent).toContain('Your browser agreed to keep these documents on this device.');
    expect(root.textContent).toContain('Remove saved copy does not remove documents.');
    expect(root.textContent).toContain('This trip uses 2 KB of 60 MB.');
    expect(localStorage.getItem('travelmap.docs.count.u1')).toBe('1');
    expect(onChange).toHaveBeenCalled();
  });

  it('says honestly when the browser did not promise to keep the files', async () => {
    stubStorage({ persist: vi.fn(async () => false), persisted: vi.fn(async () => false) });
    await mount();
    await pick(root, [png()]);
    expect(root.textContent).toContain('Your browser did not promise to keep these documents.');
  });

  it('says in words why a file was refused, with what to do (type, size)', async () => {
    await mount();
    await pick(root, [new File(['x'], 'notes.docx', { type: 'application/msword' })]);
    const alert = root.querySelector('#trip-docs-error')!;
    expect(alert.getAttribute('role')).toBe('alert');
    expect(alert.textContent).toBe('"notes.docx" is not a photo, a screenshot or a PDF, so it was not added.');
    const big = { name: 'huge.pdf', type: 'application/pdf', size: 16 * 1024 * 1024 } as unknown as File;
    await pick(root, [big]);
    expect(alert.textContent).toBe('"huge.pdf" is bigger than 15 MB, so it was not added. Choose a smaller file, or take a screenshot of the ticket.');
    expect(root.querySelectorAll('.trip-docs-row')).toHaveLength(0);
  });

  it('says it when the browser is full', async () => {
    await mount();
    idb.failNextWrite('QuotaExceededError');
    await pick(root, [pdf('a.pdf')]);
    expect(root.querySelector('#trip-docs-error')?.textContent).toBe('"a.pdf" was not saved: this device has no room left. Free some space on the device or remove a document, then add it again.');
  });

  it('says it when the browser cannot keep files at all (no IndexedDB), and offers no Add button', async () => {
    vi.stubGlobal('indexedDB', undefined);
    resetSavedStore();
    resetDocsStore();
    await mount();
    expect(root.textContent).toContain('This browser cannot keep documents on the device');
    expect(root.querySelector('#trip-docs-add')?.hasAttribute('hidden')).toBe(true);
  });

  it('says "This device removed your documents. Add them again." when the browser emptied the database', async () => {
    localStorage.setItem('travelmap.docs.count.u1', '2'); // what the last visit left
    await mount(); // a new database: nothing there
    expect(root.querySelector('#trip-docs-status')?.textContent).toBe('This device removed your documents. Add them again.');
    await pick(root, [pdf()]);
    expect(root.querySelector('#trip-docs-status')?.textContent).not.toContain('removed your documents');
  });

  it('keeps documents per account: another account on the device sees none of them', async () => {
    await mount();
    await pick(root, [pdf('mine.pdf')]);
    resetTripDocs();
    document.body.innerHTML = '<section id="trip-docs" hidden></section>';
    root = document.getElementById('trip-docs')!;
    handle = await mountTripDocs({ root, sub: 'someone-else', trip, onChange: vi.fn() });
    expect(root.querySelectorAll('.trip-docs-row')).toHaveLength(0);
    expect(root.textContent).toContain('No documents yet.');
  });

  it('works with no connection: nothing in the section asks the network', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    await mount();
    await pick(root, [pdf()]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('details, rename, day, Remove and Undo', () => {
  it('renames and tags a day from one sheet; the day choices are the trip\'s own dates', async () => {
    await mount();
    await pick(root, [pdf('a.pdf')]);
    expect(tripDays(trip).map((d) => d.date)).toEqual(['2026-03-02', '2026-03-03']);
    root.querySelector<HTMLButtonElement>('.trip-docs-details')!.click();
    const name = document.getElementById('trip-docs-name') as HTMLInputElement;
    const day = document.getElementById('trip-docs-day') as HTMLSelectElement;
    expect([...day.options].map((o) => o.value)).toEqual(['', '2026-03-02', '2026-03-03']);
    name.value = 'Flight home';
    day.value = '2026-03-02';
    [...document.querySelectorAll('.jp-sheet__footer button')].find((b) => b.textContent === 'Save')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();
    expect(root.querySelector('.trip-docs-label')?.textContent).toBe('Flight home');
    expect(root.querySelector('.trip-docs-meta')?.textContent).toMatch(/^PDF file, 1 KB, .*2/);
    expect(root.querySelector('#trip-docs-status')?.textContent).toBe('Saved "Flight home".');
    expect(document.querySelector('.jp-sheet')).toBeNull(); // the sheet closed
  });

  it('Remove has no confirmation: it says what happened and offers Undo, which brings the same document back', async () => {
    await mount();
    await pick(root, [png('qr.png', 128)]);
    root.querySelector<HTMLButtonElement>('.trip-docs-details')!.click();
    [...document.querySelectorAll('.jp-sheet__footer button')].find((b) => b.textContent === 'Remove from this device')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();
    expect(root.querySelectorAll('.trip-docs-row')).toHaveLength(0);
    expect(root.querySelector('#trip-docs-status')?.textContent).toBe('Removed "qr.png" from this device.');
    const undo = root.querySelector<HTMLButtonElement>('#trip-docs-undo')!;
    expect(undo.hidden).toBe(false);
    expect(document.activeElement).toBe(undo);
    undo.click();
    await settle();
    expect(root.querySelectorAll('.trip-docs-row')).toHaveLength(1);
    expect(root.querySelector('#trip-docs-status')?.textContent).toBe('Brought back "qr.png".');
    expect(root.querySelector<HTMLButtonElement>('#trip-docs-undo')!.hidden).toBe(true);
    expect(localStorage.getItem('travelmap.docs.count.u1')).toBe('1');
  });

  it('removing the last document clears the count the sign-out reads', async () => {
    await mount();
    await pick(root, [pdf()]);
    root.querySelector<HTMLButtonElement>('.trip-docs-details')!.click();
    [...document.querySelectorAll('.jp-sheet__footer button')].find((b) => b.textContent === 'Remove from this device')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();
    expect(localStorage.getItem('travelmap.docs.count.u1')).toBeNull();
  });
});

describe('the Today card entry', () => {
  const draw = (today = '2026-03-02'): TodayDraw => ({ trip, stop, dayKey: today, dayLabel: 'Mar 2', today, activities: [], next: null });

  it('there is no entry while there are no documents, and none shows an Add button', async () => {
    await mount();
    expect(handle.extras(undefined)).toBeUndefined();
    const h = document.body.appendChild(document.createElement('div'));
    renderTodayNow(h, { trip, stop, now: NOW, appleMaps: false, extras: handle.extras(undefined) })();
    expect(h.textContent).not.toContain('Documents');
  });

  it('ONE entry "Documents (N)" once there are documents, in the quick-action row, never drawn twice and never with an Add', async () => {
    await mount();
    await pick(root, [pdf('a.pdf'), png('b.png')]);
    const queue = { snapshot: () => ({ entries: [] }), enqueue: vi.fn(), engine: {} } as unknown as QueueController;
    const base = createTodayExtras({ controller: queue, sub: 'u1', now: NOW, wake: null });
    const extras = handle.extras(base)!;
    const h = document.body.appendChild(document.createElement('div'));
    const stopCard = renderTodayNow(h, { trip, stop, now: NOW, appleMaps: false, extras });
    const entries = (): HTMLElement[] => [...h.querySelectorAll<HTMLElement>('.td-today-entry')];
    expect(entries().map((e) => e.textContent)).toEqual(['Documents (2)']);
    expect(entries()[0]!.dataset['cqTool']).toBe('docs');
    expect(entries()[0]!.closest('.cq-tools')?.querySelector('.cq-tool[data-cq-tool="add"]')).not.toBeNull(); // the queue's row
    expect(h.textContent).not.toContain('Add document');
    stopCard.refresh(handle.extras(base));
    stopCard.refresh(handle.extras(base));
    expect(entries()).toHaveLength(1);
    expect(h.querySelectorAll('.cq-tools')).toHaveLength(1);
  });

  it('without the queue the entry makes its own row', async () => {
    await mount();
    await pick(root, [pdf()]);
    const h = document.body.appendChild(document.createElement('div'));
    renderTodayNow(h, { trip, stop, now: NOW, appleMaps: false, extras: handle.extras(undefined) })();
    expect(h.querySelectorAll('.td-today .td-today-entry')).toHaveLength(1);
  });

  it('opens a sheet with the documents of today first, then the rest', async () => {
    await mount();
    await pick(root, [pdf('first.pdf'), pdf('second.pdf'), pdf('third.pdf')]);
    expect(root.querySelectorAll('.trip-docs-details')).toHaveLength(3);
    // Tag the second one for today.
    root.querySelectorAll<HTMLButtonElement>('.trip-docs-details')[1]!.click();
    (document.getElementById('trip-docs-day') as HTMLSelectElement).value = '2026-03-02';
    [...document.querySelectorAll('.jp-sheet__footer button')].find((b) => b.textContent === 'Save')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();
    const extras = handle.extras(undefined)!;
    const node = extras.render(draw()) as HTMLElement;
    document.body.append(node);
    node.querySelector<HTMLButtonElement>('.td-today-entry')!.click();
    const body = document.querySelector('.td-today-body')!;
    expect([...body.querySelectorAll('h3')].map((h) => h.textContent)).toEqual(['For today', 'Other documents']);
    expect([...body.querySelectorAll('.trip-docs-label')].map((l) => l.textContent)).toEqual(['second.pdf', 'first.pdf', 'third.pdf']);
    expect(body.textContent).toContain('Only on this device.');
    expect(body.querySelector('button#trip-docs-add')).toBeNull();
  });

  it('splits documents by day (pure)', () => {
    const d = (label: string, day: string | null): never => ({ label, day }) as never;
    const { forToday, others } = splitForDay([d('a', null), d('b', '2026-03-02'), d('c', '2026-03-03')], '2026-03-02');
    expect(forToday.map((x) => x.label)).toEqual(['b']);
    expect(others.map((x) => x.label)).toEqual(['a', 'c']);
  });

  it('removing the last document takes the entry away again', async () => {
    await mount();
    await pick(root, [pdf()]);
    const extras = handle.extras(undefined)!;
    root.querySelector<HTMLButtonElement>('.trip-docs-details')!.click();
    [...document.querySelectorAll('.jp-sheet__footer button')].find((b) => b.textContent === 'Remove from this device')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();
    expect(extras.render(draw())).toBeNull(); // a wrapper made earlier cannot draw "Documents (0)"
    expect(handle.extras(undefined)).toBeUndefined();
  });

  it('withDocuments passes the queue overlay through', async () => {
    await mount();
    await pick(root, [pdf()]);
    const overlay = { waitingLabel: 'Waiting', places: [{ name: 'X' }], notes: {} };
    const wrapped = withDocuments({ render: () => null, overlay: () => overlay }, { controller: { snapshot: () => ({ docs: [{}] }) } as never, open: vi.fn() })!;
    expect(wrapped.overlay(draw())).toBe(overlay);
  });
});

describe('the viewer', () => {
  const meta = (kind: 'image' | 'pdf', over: Record<string, unknown> = {}): never =>
    ({ key: 'u1/7/1', v: 1, sub: 'u1', tripId: '7', id: '1', label: 'Ticket', kind, mime: kind === 'pdf' ? 'application/pdf' : 'image/png', size: 4, day: null, addedAt: 1, ...over }) as never;

  it('an image opens in the page: white, as wide as the screen, with the brightness tip and a big Close', async () => {
    const onError = vi.fn();
    await openDocument(meta('image'), { getBlob: async () => new Blob(['abc'], { type: 'image/png' }), onError });
    await settle();
    const panel = document.querySelector('.td-viewer')!;
    expect(panel).not.toBeNull();
    const img = panel.querySelector<HTMLImageElement>('img.td-image')!;
    expect(img.src.startsWith('data:image/png;base64,')).toBe(true); // a data: URL: the page's CSP already allows it for images
    expect(img.alt).toBe('Ticket');
    expect(panel.textContent).toContain('To scan a QR, raise your screen brightness.');
    const close = panel.querySelector<HTMLButtonElement>('.td-close')!;
    expect(close.textContent).toBe('Close');
    close.click();
    expect(document.querySelector('.td-viewer')).toBeNull();
    expect(onError).not.toHaveBeenCalled();
  });

  it('an image the browser cannot decode says so and offers Download', async () => {
    const createUrl = vi.fn(() => 'blob:fake-1');
    const revokeUrl = vi.fn();
    await openDocument(meta('image', { mime: 'image/heic' }), { getBlob: async () => new Blob(['abc'], { type: 'image/heic' }), onError: vi.fn(), createUrl, revokeUrl });
    await settle();
    document.querySelector('img.td-image')!.dispatchEvent(new Event('error'));
    const panel = document.querySelector('.td-viewer')!;
    expect(panel.textContent).toContain('This browser cannot show this image.');
    const link = panel.querySelector<HTMLAnchorElement>('a[download]')!;
    expect(link.textContent).toBe('Download');
    expect(link.download).toBe('Ticket.heic');
    panel.querySelector<HTMLButtonElement>('.td-close')!.click();
    expect(revokeUrl).toHaveBeenCalledWith('blob:fake-1');
  });

  it('a PDF opens its window INSIDE the tap, before the bytes are read, then points it at the file and revokes the URL later', async () => {
    const order: string[] = [];
    const win = { closed: false, location: { href: '' }, close: vi.fn() };
    const openWindow = vi.fn(() => { order.push('window'); return win as unknown as Window; });
    // The bytes come from IndexedDB a moment later: the window cannot wait for them.
    const getBlob = vi.fn(() => new Promise<Blob>((resolve) => { setTimeout(() => { order.push('bytes'); resolve(new Blob(['%PDF'], { type: 'application/pdf' })); }, 0); }));
    const revokeUrl = vi.fn();
    const done = openDocument(meta('pdf'), { getBlob, onError: vi.fn(), openWindow, createUrl: () => 'blob:fake-2', revokeUrl, revokeAfterMs: 30 });
    expect(order).toEqual(['window']); // synchronously, before the first await
    await done;
    expect(order).toEqual(['window', 'bytes']);
    expect(win.location.href).toBe('blob:fake-2');
    expect(revokeUrl).not.toHaveBeenCalled();
    await vi.waitFor(() => { expect(revokeUrl).toHaveBeenCalledWith('blob:fake-2'); });
  });

  it('a PDF the browser blocked falls back to real links in words: Open PDF and Download', async () => {
    const revokeUrl = vi.fn();
    await openDocument(meta('pdf'), { getBlob: async () => new Blob(['%PDF']), onError: vi.fn(), openWindow: () => null, createUrl: () => 'blob:fake-3', revokeUrl });
    const sheet = document.querySelector('.td-sheet')!;
    expect(sheet.textContent).toContain('Your browser did not open the PDF.');
    const open = sheet.querySelector<HTMLAnchorElement>('a[target="_blank"]')!;
    expect(open.textContent).toBe('Open PDF');
    expect(open.rel).toBe('noopener');
    expect(open.getAttribute('href')).toBe('blob:fake-3');
    expect(sheet.querySelector<HTMLAnchorElement>('a[download]')!.download).toBe('Ticket.pdf');
    sheet.querySelector<HTMLButtonElement>('.td-close')!.click();
    expect(revokeUrl).toHaveBeenCalledWith('blob:fake-3');
  });

  it('a document that cannot be read from the device says so and closes the blank window', async () => {
    const win = { closed: false, location: { href: '' }, close: vi.fn() };
    const onError = vi.fn();
    await openDocument(meta('pdf'), { getBlob: async () => null, onError, openWindow: () => win as unknown as Window });
    expect(win.close).toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith('This document could not be read from the device. Remove it and add it again.');
  });

  it('download names keep the label and add the extension of the type once', () => {
    expect(downloadName({ label: 'Flight', mime: 'application/pdf' })).toBe('Flight.pdf');
    expect(downloadName({ label: 'Flight.pdf', mime: 'application/pdf' })).toBe('Flight.pdf');
    expect(downloadName({ label: 'a/b:c', mime: 'image/png' })).toBe('a-b-c.png');
  });
});

describe('the sign-out question', () => {
  beforeEach(() => localStorage.clear());

  it('asks nothing when nothing would be lost', async () => {
    const askDocs = vi.fn();
    await expect(confirmSignOut('u1', () => true, askDocs)).resolves.toBe(true);
    expect(askDocs).not.toHaveBeenCalled();
  });

  it('with documents on the device it asks with the counts, once, and the answer decides', async () => {
    localStorage.setItem('travelmap.docs.count.u1', '3');
    const askDocs = vi.fn(async () => false);
    await expect(confirmSignOut('u1', () => true, askDocs)).resolves.toBe(false);
    expect(askDocs).toHaveBeenCalledWith({ changes: 0, docs: 3 });
    await expect(confirmSignOut('u1', () => false, async () => true)).resolves.toBe(true);
  });

  it('one combined question when changes are waiting too', async () => {
    localStorage.setItem('travelmap.docs.count.u1', '2');
    localStorage.setItem('travelmap.queue.count.u1', '4');
    const askDocs = vi.fn(async () => true);
    const ask = vi.fn(() => true);
    await confirmSignOut('u1', ask, askDocs);
    expect(askDocs).toHaveBeenCalledWith({ changes: 4, docs: 2 });
    expect(ask).not.toHaveBeenCalled(); // not a second dialog
  });

  it('only changes waiting: still the WP-11 confirm, unchanged', async () => {
    localStorage.setItem('travelmap.queue.count.u1', '2');
    const ask = vi.fn(() => false);
    await expect(confirmSignOut('u1', ask)).resolves.toBe(false);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('the account of another person on the device is not counted', async () => {
    localStorage.setItem('travelmap.docs.count.someone-else', '5');
    const askDocs = vi.fn();
    await expect(confirmSignOut('u1', () => true, askDocs)).resolves.toBe(true);
    expect(askDocs).not.toHaveBeenCalled();
  });

  it('the sheet is an alert dialog with Cancel focused, and only "Sign out and remove" says yes', async () => {
    localStorage.setItem('travelmap.docs.count.u1', '2');
    const first = confirmSignOut('u1');
    await settle();
    const panel = document.querySelector('[role="alertdialog"]')!;
    expect(panel.textContent).toContain('Signing out removes 2 documents from this device. They are not saved anywhere else.');
    const buttons = [...panel.querySelectorAll('.jp-sheet__footer button')];
    expect(buttons.map((b) => b.textContent)).toEqual(['Cancel', 'Sign out and remove']);
    expect(document.activeElement).toBe(buttons[0]);
    (buttons[0] as HTMLButtonElement).click();
    await expect(first).resolves.toBe(false);

    const second = confirmSignOut('u1');
    await settle();
    ([...document.querySelectorAll('[role="alertdialog"] .jp-sheet__footer button')].at(-1) as HTMLButtonElement).click();
    await expect(second).resolves.toBe(true);
  });

  it('Escape is a Cancel', async () => {
    localStorage.setItem('travelmap.docs.count.u1', '1');
    const pending = confirmSignOut('u1');
    await settle();
    document.querySelector('dialog')!.dispatchEvent(new Event('cancel', { cancelable: true }));
    await expect(pending).resolves.toBe(false);
  });

  it('the words, in both languages, with one number for each part', () => {
    expect(signOutWarning(0, 1)).toBe('Signing out removes 1 document from this device. It is not saved anywhere else.');
    expect(signOutWarning(3, 2)).toBe('Signing out removes 3 changes that were not sent and 2 documents from this device. They are not saved anywhere else.');
    setLocale('es');
    expect(signOutWarning(0, 2)).toBe('Al cerrar sesión se borran 2 documentos de este dispositivo. No están guardados en ningún otro lugar.');
    expect(signOutWarning(1, 1)).toBe('Al cerrar sesión se borran 1 cambio que no se envió y 1 documento de este dispositivo. No están guardados en ningún otro lugar.');
  });
});

describe('Spanish', () => {
  it('the section speaks Spanish with voseo', async () => {
    setLocale('es');
    await mount();
    expect(root.querySelector('h2')?.textContent).toBe('Documentos');
    expect(root.textContent).toContain('Solo en este dispositivo.');
    expect([...root.querySelectorAll('button')].map((b) => b.textContent)).toContain('Agregar documento');
    await pick(root, [new File(['x'], 'a.docx', { type: 'application/msword' })]);
    expect(root.querySelector('#trip-docs-error')?.textContent).toBe('"a.docx" no es una foto, una captura ni un PDF, así que no se agregó.');
  });
});
