// The "Save for the trip" panel (WP-10): every state in words, the install offer only after a save, Remove with Undo.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { createSavedStore, type SavedPort, type SavedTrip } from '@/modules/offlineTrip/store';
import type { ApiTrip } from '@/types';

const rows = new Map<string, unknown>();
const port: SavedPort = {
  async getAll() { return [...rows.values()].map((r) => structuredClone(r)); },
  async put(r) { rows.set(r.key, structuredClone(r)); },
  async remove(keys) { keys.forEach((k) => rows.delete(k)); },
};
const memory = createSavedStore(port);

vi.mock('@/modules/offlineTrip/store', async (original) => ({ ...(await original<typeof import('@/modules/offlineTrip/store')>()), savedStore: () => memory }));
vi.mock('@/modules/offlineTrip/files', () => ({ askWorkerForTripFiles: vi.fn(async () => ({ ok: true, total: 40, fetched: 40, failed: 0, bytes: 200_000 })), SAVE_FILES_MESSAGE: 'x' }));
vi.mock('@/api/client', async (original) => ({ ...(await original<typeof import('@/api/client')>()), getTrip: vi.fn() }));
vi.mock('@/api/budgetApi', () => ({ realBudgetApi: { getBudget: vi.fn(async () => ({ base_currency: 'EUR', rates: [{ currency: 'JPY', rate_e8: 1, as_of: '2027-01-01' }] })) } }));

import { getTrip } from '@/api/client';
import { askWorkerForTripFiles } from '@/modules/offlineTrip/files';
import { mount, onSave, resetPanel } from '@/modules/offlineTrip/panel';
import { captureInstallPrompt, releaseInstallPrompt } from '@/modules/offlineTrip/installCapture';

const trip = { id: '11', name: 'Japan', destinations: [{ id: 'd1', city_name: 'Kyoto', lat: 35.01, lng: 135.77, start_date: '2027-03-01', end_date: '2027-03-03', days: [] }] } as unknown as ApiTrip;
const forecast = { daily: { time: ['2027-03-01'], weather_code: [1], temperature_2m_max: [12], temperature_2m_min: [3] } };

function skeleton(): HTMLElement {
  // The panel's static markup, taken from trip.html so a renamed id breaks this test.
  const html = readFileSync(resolve(__dirname, '../trip.html'), 'utf8');
  const section = /<section class="offline-trip"[\s\S]*?<\/section>/.exec(html)![0].replace(' hidden>', '>');
  document.body.innerHTML = section;
  return document.getElementById('offline-trip')!;
}

const q = (id: string): HTMLElement | null => document.getElementById(id);
const text = (id: string): string => q(id)?.textContent ?? '';
const settle = async (): Promise<void> => { for (let i = 0; i < 30; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); };

const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';

function stubNavigator(over: Record<string, unknown> = {}): void {
  vi.stubGlobal('navigator', { onLine: true, userAgent: 'Chrome', platform: 'Linux', maxTouchPoints: 5, storage: { persist: async () => true, persisted: async () => false }, ...over });
}

beforeEach(() => {
  rows.clear();
  resetPanel();
  localStorage.clear();
  stubNavigator();
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(forecast), { status: 200 })));
  vi.mocked(getTrip).mockResolvedValue(trip);
  vi.mocked(askWorkerForTripFiles).mockResolvedValue({ ok: true, total: 40, fetched: 40, failed: 0, bytes: 200_000 });
});
afterEach(() => {
  vi.unstubAllGlobals();
  releaseInstallPrompt();
  document.body.innerHTML = '';
});

describe('the Save panel', () => {
  it('idle: says what Save keeps, offers the button, and offers nothing else (no install, no Remove)', async () => {
    const root = skeleton();
    await mount({ root, sub: 'u1', trip, fromCopy: false });
    expect(text('offline-trip-save')).toBe('Save for the trip');
    expect(q('offline-trip-save')!.getAttribute('aria-disabled')).toBe('false');
    expect(q('offline-trip-intro')!.hidden).toBe(false);
    expect(text('offline-trip-status')).toBe('');
    expect(q('offline-trip-remove')!.hidden).toBe(true);
    expect(q('offline-trip-install')!.hidden).toBe(true);
    expect(q('offline-trip-progress')!.hidden).toBe(true);
  });

  it('saving: the step in words with a progress bar, the button stays focusable but inert', async () => {
    const root = skeleton();
    await mount({ root, sub: 'u1', trip, fromCopy: false });
    let release: (v: ApiTrip) => void = () => undefined;
    vi.mocked(getTrip).mockReturnValue(new Promise<ApiTrip>((r) => { release = r; }));
    const pending = onSave();
    await settle();
    expect(text('offline-trip-status')).toBe('Saving the itinerary and notes (1 of 4)');
    expect(text('offline-trip-save')).toBe('Saving...');
    expect(q('offline-trip-save')!.getAttribute('aria-disabled')).toBe('true');
    expect(q('offline-trip-save')!.hasAttribute('disabled')).toBe(false);
    expect((q('offline-trip-progress') as HTMLProgressElement).hidden).toBe(false);
    expect((q('offline-trip-progress') as HTMLProgressElement).value).toBe(0); // steps finished so far
    await onSave(); // a second tap while saving does nothing
    expect(vi.mocked(getTrip)).toHaveBeenCalledTimes(1);
    release(trip);
    await pending;
  });

  it('saved: "Saved for offline: today at ... (size)", what is included, Update and Remove with what it deletes', async () => {
    const root = skeleton();
    await mount({ root, sub: 'u1', trip, fromCopy: false });
    await onSave();
    expect(text('offline-trip-status')).toMatch(/^Saved for offline: today at .+ \(\d+ KB\)$/);
    expect(text('offline-trip-detail')).toBe('Includes the itinerary and notes, 1 exchange rate, the forecast for 1 city and the app files to open it without a connection.');
    expect(text('offline-trip-save')).toBe('Update saved copy');
    expect(q('offline-trip-intro')!.hidden).toBe(true);
    expect(text('offline-trip-remove')).toBe('Remove saved copy');
    expect(q('offline-trip-remove-note')!.hidden).toBe(false);
    expect(text('offline-trip-remove-note')).toContain('The trip stays in your account');
    expect(text('offline-trip-error')).toBe('');
    expect(rows.size).toBe(1);
  });

  it('says plainly what is missing: no rates, no forecast, no app files', async () => {
    const root = skeleton();
    await mount({ root, sub: 'u1', trip, fromCopy: false });
    vi.mocked(askWorkerForTripFiles).mockResolvedValue(null);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('down'); }));
    const budget = await import('@/api/budgetApi');
    vi.mocked(budget.realBudgetApi.getBudget).mockRejectedValueOnce(new Error('403'));
    await onSave();
    expect(text('offline-trip-detail')).toContain('no exchange rates');
    expect(text('offline-trip-detail')).toContain('no forecast');
    expect(text('offline-trip-detail')).toContain('no app files (the offline worker is not running yet: reload this page, then save again)');
  });

  it('a copy older than a week says how old it is and what to do', async () => {
    const root = skeleton();
    const old: SavedTrip = { key: 'u1/11', sub: 'u1', tripId: '11', v: 1, savedAt: Date.now() - 10 * 86_400_000, savedByUser: 0, trip, budget: null, weather: {}, files: null, dataBytes: 2048 };
    await memory.put(old);
    await mount({ root, sub: 'u1', trip, fromCopy: true });
    expect(text('offline-trip-status')).toMatch(/This copy is 10 days old\. Connect to refresh it\./);
  });

  it('error: what happened and what to do, and the button reads Try again', async () => {
    const root = skeleton();
    await mount({ root, sub: 'u1', trip, fromCopy: false });
    vi.mocked(getTrip).mockRejectedValue(new TypeError('Failed to fetch'));
    await onSave();
    expect(text('offline-trip-error')).toBe('The server did not answer, so nothing was saved. Try again in a moment.');
    expect(text('offline-trip-save')).toBe('Try again');
    expect(rows.size).toBe(0);
    vi.mocked(getTrip).mockResolvedValue(trip);
    await onSave();
    expect(text('offline-trip-error')).toBe('');
    expect(rows.size).toBe(1);
  });

  it('offline: the button is inert and the status says why; a tap makes no request', async () => {
    stubNavigator({ onLine: false });
    const root = skeleton();
    await mount({ root, sub: 'u1', trip, fromCopy: true });
    expect(q('offline-trip-save')!.getAttribute('aria-disabled')).toBe('true');
    expect(text('offline-trip-status')).toBe('You are offline. Connect to save or update the copy.');
    vi.mocked(getTrip).mockClear();
    await onSave();
    expect(vi.mocked(getTrip)).not.toHaveBeenCalled();
  });

  it('a full phone and a browser that blocks storage are told apart', async () => {
    const root = skeleton();
    await mount({ root, sub: 'u1', trip, fromCopy: false });
    const { SavedStoreError } = await import('@/modules/offlineTrip/store');
    vi.spyOn(memory, 'put').mockRejectedValueOnce(new SavedStoreError('quota', 'full'));
    await onSave();
    expect(text('offline-trip-error')).toContain('no space left');
    vi.spyOn(memory, 'put').mockRejectedValueOnce(new SavedStoreError('unavailable', 'blocked'));
    await onSave();
    expect(text('offline-trip-error')).toContain('does not let the app keep data');
    vi.restoreAllMocks();
  });

  it('Remove deletes the copy and says so; Undo puts it back', async () => {
    const root = skeleton();
    await mount({ root, sub: 'u1', trip, fromCopy: false });
    await onSave();
    q('offline-trip-remove')!.click();
    await settle();
    expect(rows.size).toBe(0);
    expect(text('offline-trip-status')).toBe('Saved copy removed from this device. The trip is still in your account.');
    expect(q('offline-trip-undo')!.hidden).toBe(false);
    expect(document.activeElement).toBe(q('offline-trip-undo'));
    expect(text('offline-trip-save')).toBe('Save for the trip');
    q('offline-trip-undo')!.click();
    await settle();
    expect(rows.size).toBe(1);
    expect(text('offline-trip-status')).toContain('Saved copy restored.');
    expect(q('offline-trip-undo')!.hidden).toBe(true);
  });

  it('opening a trip that was already saved: shown as saved, and brought up to date from the server\'s answer', async () => {
    const root = skeleton();
    const first = skeleton();
    await mount({ root: first, sub: 'u1', trip, fromCopy: false });
    await onSave();
    const renamed = { ...trip, name: 'Japan 2027' } as ApiTrip;
    resetPanel();
    await mount({ root, sub: 'u1', trip: renamed, fromCopy: false });
    await settle();
    expect((await memory.get('u1', '11'))?.trip.name).toBe('Japan 2027');
    expect(text('offline-trip-status')).toMatch(/^Saved for offline/);
  });

  it('a different account sees nothing of it', async () => {
    const root = skeleton();
    await mount({ root, sub: 'u1', trip, fromCopy: false });
    await onSave();
    resetPanel();
    const other = skeleton();
    await mount({ root: other, sub: 'u2', trip, fromCopy: false });
    expect(text('offline-trip-save')).toBe('Save for the trip');
    expect(q('offline-trip-remove')!.hidden).toBe(true);
  });
});

describe('the install offer', () => {
  it('never on mount: not on load, and not for a trip that was only opened', async () => {
    captureInstallPrompt();
    window.dispatchEvent(new Event('beforeinstallprompt', { cancelable: true }));
    const root = skeleton();
    await mount({ root, sub: 'u1', trip, fromCopy: false });
    expect(q('offline-trip-install')!.hidden).toBe(true);
    expect(q('offline-trip-install-btn')).toBeNull();
  });

  it('Android: a button after a save that opens the browser\'s own prompt once', async () => {
    captureInstallPrompt();
    const prompt = vi.fn(async () => undefined);
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt, userChoice: Promise.resolve({ outcome: 'accepted' as const }) });
    window.dispatchEvent(event);
    const root = skeleton();
    await mount({ root, sub: 'u1', trip, fromCopy: false });
    await onSave();
    const button = q('offline-trip-install-btn') as HTMLButtonElement;
    expect(button.textContent).toBe('Install the app');
    expect(q('offline-trip-install')!.textContent).toContain('Add the app to your home screen');
    button.click();
    await settle();
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(q('offline-trip-install')!.hidden).toBe(true);
    expect(text('offline-trip-status')).toContain('App installed.');
  });

  it('iOS Safari: the 3-step guide after a save, dismissed for good with Got it', async () => {
    stubNavigator({ userAgent: IOS, platform: 'iPhone' });
    const root = skeleton();
    await mount({ root, sub: 'u1', trip, fromCopy: false });
    await onSave();
    const steps = [...document.querySelectorAll('#offline-trip-install li')].map((li) => li.textContent);
    expect(steps).toEqual(['Tap the Share button in Safari.', 'Choose "Add to Home Screen".', 'Open the app from your home screen.']);
    expect(q('offline-trip-install')!.textContent).toContain('Safari can clear the saved data of a site that is not installed.');
    (q('offline-trip-install')!.querySelector('button') as HTMLButtonElement).click();
    expect(q('offline-trip-install')!.hidden).toBe(true);
    await onSave(); // saving again does not ask again
    expect(q('offline-trip-install')!.hidden).toBe(true);
  });

  it('already installed: no offer, whatever the platform', async () => {
    stubNavigator({ userAgent: IOS, platform: 'iPhone', standalone: true });
    const root = skeleton();
    await mount({ root, sub: 'u1', trip, fromCopy: false });
    await onSave();
    expect(q('offline-trip-install')!.hidden).toBe(true);
  });
});
