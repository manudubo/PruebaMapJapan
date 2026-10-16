// UX-02: a failed lazy import of the map chunk must leave a message and a retry, not an empty box.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadMapWithRetry, MAP_LOAD_ERROR_CLASS } from '@/modules/mapLoadError';

let host: HTMLElement;
const panel = () => host.querySelector<HTMLElement>(`.${MAP_LOAD_ERROR_CLASS}`);
const button = () => panel()?.querySelector<HTMLButtonElement>('button') ?? null;

beforeEach(() => {
  document.body.innerHTML = '<div id="map"></div>';
  host = document.getElementById('map')!;
});

describe('loadMapWithRetry', () => {
  it('hands the module over and shows nothing when the import works', async () => {
    const ready = vi.fn();
    await loadMapWithRetry(host, () => Promise.resolve({ ok: 1 }), ready);
    expect(ready).toHaveBeenCalledWith({ ok: 1 });
    expect(panel()).toBeNull();
  });

  it('a failed import shows an alert with a retry button that has focus', async () => {
    await loadMapWithRetry(host, () => Promise.reject(new TypeError('Failed to fetch dynamically imported module')), vi.fn());
    expect(panel()?.getAttribute('role')).toBe('alert');
    expect(panel()?.textContent).toContain('could not be loaded');
    expect(button()?.textContent).toBe('Try again');
    expect(document.activeElement).toBe(button());
  });

  it('retry that works removes the panel and initialises the map once', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce({ ok: 2 });
    const ready = vi.fn();
    await loadMapWithRetry(host, load, ready);
    button()!.click();
    await vi.waitFor(() => expect(ready).toHaveBeenCalledTimes(1));
    expect(ready).toHaveBeenCalledWith({ ok: 2 });
    expect(panel()).toBeNull();
  });

  it('when the retry fails too, it offers a page reload instead of promising another import works', async () => {
    const reload = vi.fn();
    await loadMapWithRetry(host, () => Promise.reject(new Error('x')), vi.fn(), reload);
    button()!.click();
    await vi.waitFor(() => expect(button()?.textContent).toBe('Reload page'));
    expect(panel()?.textContent).toContain('Reload the page');
    expect(panel()!.querySelectorAll(`.${MAP_LOAD_ERROR_CLASS}`)).toHaveLength(0);
    expect(host.querySelectorAll(`.${MAP_LOAD_ERROR_CLASS}`)).toHaveLength(1);
    button()!.click();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('an error while initialising a map that did load is not reported as a load failure', async () => {
    await expect(loadMapWithRetry(host, () => Promise.resolve({}), () => { throw new Error('init'); })).rejects.toThrow('init');
    expect(panel()).toBeNull();
  });
});
