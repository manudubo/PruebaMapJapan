// Delete-trip confirmation (TRIP-DEL-01): accessibility contract, single request, every error
// the API can answer, focus handling. Real dialog; the API call is injected.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Mock } from 'vitest';
import {
  openDeleteTripDialog,
  deleteTripErrorMessage,
  describeLoss,
  type DeleteTripHandle,
} from '@/modules/deleteTripDialog';
import { ApiError } from '@/api/client';
import { setTripDeletedNotice, takeTripDeletedNotice, tripDeletedMessage } from '@/modules/tripDeletedNotice';

const q = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const LOSS = { cities: 2, days: 3, places: 5 };

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => { resolve = res; });
  return { promise, resolve };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('delete trip dialog', () => {
  let opener: HTMLButtonElement;
  let onDeleted: Mock<() => void>;
  let handle: DeleteTripHandle;

  const open = (remove: (id: string) => Promise<void>, name = 'Japan 2026') => {
    handle = openDeleteTripDialog({ tripId: '7', name, loss: LOSS, opener, onDeleted }, { remove });
  };

  beforeEach(() => {
    document.body.innerHTML = '<button id="opener">Delete trip…</button>';
    opener = q<HTMLButtonElement>('#opener');
    opener.focus();
    onDeleted = vi.fn();
  });
  afterEach(() => {
    handle?.close();
    document.body.innerHTML = '';
  });

  it('is a labelled, described modal that names the trip and what is lost', () => {
    open(vi.fn());
    const modal = q('[role="alertdialog"]');
    expect(modal.getAttribute('aria-modal')).toBe('true');
    expect(document.getElementById(modal.getAttribute('aria-labelledby')!)!.textContent).toBe('Delete this trip?');
    const described = document.getElementById(modal.getAttribute('aria-describedby')!)!.textContent!;
    expect(described).toContain('“Japan 2026”');
    expect(described).toContain('2 destinations, 3 days with plans and 5 places');
    expect(described).toContain('cannot be undone');
    expect(q('#delete-trip-dialog-error').getAttribute('role')).toBe('alert');
    expect(document.activeElement).toBe(q('#delete-trip-cancel'));
  });

  it('puts the trip name in as text, never as markup', () => {
    open(vi.fn(), '<img src=x onerror=alert(1)>');
    expect(document.querySelector('#delete-trip-dialog img')).toBeNull();
    expect(q('.delete-trip-name').textContent).toContain('<img src=x');
  });

  it('Cancel closes without calling the API and returns focus to the opener', () => {
    const remove = vi.fn();
    open(remove);
    q('#delete-trip-cancel').click();
    expect(document.getElementById('delete-trip-dialog')).toBeNull();
    expect(remove).not.toHaveBeenCalled();
    expect(onDeleted).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(opener);
  });

  it('Escape closes it and returns focus', () => {
    open(vi.fn());
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.getElementById('delete-trip-dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('Tab wraps inside the dialog in both directions', () => {
    open(vi.fn());
    q('#delete-trip-confirm').focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(q('.jp-sheet__close')); // the Sheet's close button is the first stop
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(q('#delete-trip-confirm'));
  });

  it('confirm sends exactly one request even when clicked twice, and ignores Escape meanwhile', async () => {
    const d = deferred();
    const remove = vi.fn(() => d.promise);
    open(remove);
    const confirm = q<HTMLButtonElement>('#delete-trip-confirm');
    confirm.click();
    confirm.click();
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith('7');
    expect(confirm.disabled).toBe(true);
    expect(confirm.getAttribute('aria-busy')).toBe('true');
    expect(q<HTMLButtonElement>('#delete-trip-cancel').disabled).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.getElementById('delete-trip-dialog')).not.toBeNull();
    d.resolve();
    await flush();
    expect(document.getElementById('delete-trip-dialog')).toBeNull();
    expect(onDeleted).toHaveBeenCalledTimes(1);
  });

  it.each([
    [403, /no longer exists or is not yours/],
    [404, /no longer exists or is not yours/],
    [409, /changed at the same moment/],
    [401, /session has ended/],
    [500, /Could not delete the trip/],
  ])('a %i answer is shown inline and the dialog stays usable', async (status, pattern) => {
    open(vi.fn().mockRejectedValue(new ApiError(status, 'x')));
    q('#delete-trip-confirm').click();
    await flush();
    expect(q('#delete-trip-dialog-error').textContent).toMatch(pattern);
    expect(q<HTMLButtonElement>('#delete-trip-confirm').disabled).toBe(false);
    expect(q<HTMLButtonElement>('#delete-trip-cancel').disabled).toBe(false);
    expect(q('#delete-trip-confirm').textContent).toBe('Delete trip');
    expect(document.activeElement).toBe(q('#delete-trip-confirm'));
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it('a network failure says so and a retry can succeed', async () => {
    const remove = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(undefined);
    open(remove);
    q('#delete-trip-confirm').click();
    await flush();
    expect(q('#delete-trip-dialog-error').textContent).toMatch(/Could not reach the server/);
    q('#delete-trip-confirm').click();
    expect(q('#delete-trip-dialog-error').textContent).toBe('');
    await flush();
    expect(remove).toHaveBeenCalledTimes(2);
    expect(onDeleted).toHaveBeenCalledTimes(1);
  });

  it('a second open returns the dialog that is already open', () => {
    open(vi.fn());
    openDeleteTripDialog({ tripId: '7', name: 'x', loss: LOSS, onDeleted }, { remove: vi.fn() });
    expect(document.querySelectorAll('#delete-trip-dialog')).toHaveLength(1);
  });
});

describe('delete trip texts', () => {
  it('describeLoss uses singular and plural and handles an empty trip', () => {
    expect(describeLoss({ cities: 1, days: 1, places: 1 })).toBe('It has 1 destination, 1 day with plans and 1 place.');
    expect(describeLoss({ cities: 0, days: 0, places: 0 })).toBe('It has no destinations or places yet.');
  });
  it('deleteTripErrorMessage never leaks server text and covers 429', () => {
    expect(deleteTripErrorMessage(new ApiError(429, 'x', 'secret detail'))).not.toContain('secret');
    expect(deleteTripErrorMessage(new ApiError(429, 'x'))).toMatch(/Too many requests/);
    expect(deleteTripErrorMessage(null)).toMatch(/Could not reach the server/);
  });
});

describe('trip deleted notice', () => {
  beforeEach(() => sessionStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('is shown once', () => {
    setTripDeletedNotice('Japan 2026');
    expect(takeTripDeletedNotice()).toBe('Trip “Japan 2026” was deleted');
    expect(takeTripDeletedNotice()).toBeNull();
  });
  it('falls back to a generic text for an empty name', () => {
    expect(tripDeletedMessage('  ')).toBe('Trip deleted');
  });
  it('survives blocked storage', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(() => setTripDeletedNotice('x')).not.toThrow();
    expect(takeTripDeletedNotice()).toBeNull();
  });
});
