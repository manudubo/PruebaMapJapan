import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { showToast, installGlobalErrorHandler, TOAST_MS } from '@/modules/toast';

describe('showToast', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('creates #toast-container on first call', () => {
    showToast('hello', 'error');
    expect(document.getElementById('toast-container')).not.toBeNull();
  });

  it('reuses existing container on subsequent calls', () => {
    showToast('a', 'error');
    showToast('b', 'error');
    expect(document.querySelectorAll('#toast-container').length).toBe(1);
  });

  it('appends toast with correct type class', () => {
    showToast('msg', 'error');
    expect(document.querySelector('.toast--error')).not.toBeNull();
    document.body.innerHTML = '';
    showToast('msg', 'success');
    expect(document.querySelector('.toast--success')).not.toBeNull();
    document.body.innerHTML = '';
    showToast('msg', 'info');
    expect(document.querySelector('.toast--info')).not.toBeNull();
  });

  it('newest toast is first child (prepend order)', () => {
    showToast('first', 'error');
    showToast('second', 'success');
    const container = document.getElementById('toast-container')!;
    expect(container.firstElementChild?.querySelector('.toast-msg')?.textContent).toBe('second');
  });

  it('an error stays 10 s and the rest 6 s (they were 4 s: too short to read an error, WCAG 2.2.1)', () => {
    expect(TOAST_MS).toEqual({ error: 10000, success: 6000, info: 6000 });
    showToast('msg', 'error');
    const card = document.querySelector('.toast')!;
    vi.advanceTimersByTime(TOAST_MS.error - 1);
    expect(card.classList.contains('toast--exiting')).toBe(false);
    vi.advanceTimersByTime(1);
    expect(card.classList.contains('toast--exiting')).toBe(true);
    vi.advanceTimersByTime(200);
    expect(document.body.contains(card)).toBe(false);
  });

  it('a success toast leaves after 6 s', () => {
    showToast('done', 'success');
    const card = document.querySelector('.toast')!;
    vi.advanceTimersByTime(TOAST_MS.success - 1);
    expect(card.classList.contains('toast--exiting')).toBe(false);
    vi.advanceTimersByTime(1);
    expect(card.classList.contains('toast--exiting')).toBe(true);
  });

  describe('paused while the toast is held (WCAG 2.2.1)', () => {
    const fire = (el: Element, type: string): void => { el.dispatchEvent(new Event(type, { bubbles: type === 'focusin' || type === 'focusout' })); };

    it('keyboard focus on the close button pauses; leaving restarts the full window', () => {
      showToast('msg', 'error');
      const card = document.querySelector('.toast')!;
      vi.advanceTimersByTime(9000);
      fire(card.querySelector('.toast-close')!, 'focusin');
      vi.advanceTimersByTime(60000);
      expect(card.classList.contains('toast--exiting')).toBe(false);
      fire(card.querySelector('.toast-close')!, 'focusout');
      vi.advanceTimersByTime(TOAST_MS.error - 1);
      expect(card.classList.contains('toast--exiting')).toBe(false);
      vi.advanceTimersByTime(1);
      expect(card.classList.contains('toast--exiting')).toBe(true);
    });

    it('a finger (pointerdown ... pointerleave) or the mouse over the toast pauses it', () => {
      showToast('msg', 'error');
      const card = document.querySelector('.toast')!;
      fire(card, 'pointerdown');
      vi.advanceTimersByTime(60000);
      expect(card.classList.contains('toast--exiting')).toBe(false);
      fire(card, 'pointerleave');
      vi.advanceTimersByTime(TOAST_MS.error);
      expect(card.classList.contains('toast--exiting')).toBe(true);
    });

    it('stays paused while either the pointer or the focus is still on it', () => {
      showToast('msg', 'error');
      const card = document.querySelector('.toast')!;
      fire(card, 'pointerenter');
      fire(card.querySelector('.toast-close')!, 'focusin');
      fire(card, 'pointerleave');
      vi.advanceTimersByTime(60000);
      expect(card.classList.contains('toast--exiting')).toBe(false);
      fire(card.querySelector('.toast-close')!, 'focusout');
      vi.advanceTimersByTime(TOAST_MS.error);
      expect(card.classList.contains('toast--exiting')).toBe(true);
    });
  });

  it('close button adds .toast--exiting and removes after 200ms', () => {
    showToast('msg', 'error');
    const btn = document.querySelector('.toast-close') as HTMLButtonElement;
    btn.click();
    const card = document.querySelector('.toast')!;
    expect(card.classList.contains('toast--exiting')).toBe(true);
    vi.advanceTimersByTime(200);
    expect(document.body.contains(card)).toBe(false);
  });

  it('toast-msg span contains the message text', () => {
    showToast('Test message', 'info');
    expect(document.querySelector('.toast-msg')?.textContent).toBe('Test message');
  });

  it('close button has aria-label="Dismiss"', () => {
    showToast('msg', 'error');
    expect(document.querySelector('.toast-close')?.getAttribute('aria-label')).toBe('Dismiss');
  });
});

describe('installGlobalErrorHandler', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('shows error toast on unhandledrejection', () => {
    installGlobalErrorHandler();
    const handled = Promise.reject(new Error('test'));
    handled.catch(() => {});
    const event = new PromiseRejectionEvent('unhandledrejection', {
      promise: handled,
      reason: new Error('test'),
      cancelable: true,
    });
    window.dispatchEvent(event);
    expect(document.querySelector('.toast--error')).not.toBeNull();
    expect(document.querySelector('.toast-msg')?.textContent).toBe('An unexpected error occurred');
  });

  it('calls event.preventDefault() to suppress console output', () => {
    installGlobalErrorHandler();
    const handled = Promise.reject(new Error('test'));
    handled.catch(() => {});
    const event = new PromiseRejectionEvent('unhandledrejection', {
      promise: handled,
      reason: new Error('test'),
      cancelable: true,
    });
    const preventDefaultSpy = vi.spyOn(event, 'preventDefault');
    window.dispatchEvent(event);
    expect(preventDefaultSpy).toHaveBeenCalled();
  });

  it('does not add a generic error toast for an unhandled ApiError(401) (BUG-02)', async () => {
    const { ApiError } = await import('@/api/client');
    installGlobalErrorHandler();
    const reason = new ApiError(401, 'unauthorized');
    const handled = Promise.reject(reason);
    handled.catch(() => {});
    const event = new PromiseRejectionEvent('unhandledrejection', {
      promise: handled,
      reason,
      cancelable: true,
    });
    const preventDefaultSpy = vi.spyOn(event, 'preventDefault');
    window.dispatchEvent(event);
    expect(preventDefaultSpy).toHaveBeenCalled();
    expect(document.querySelector('.toast--error')).toBeNull();
  });
});
