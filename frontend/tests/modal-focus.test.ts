// UX-01: keyboard contract of the in-markup create-trip dialog (modules/modalFocus.ts).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { engageModalFocus, type ModalFocusHandle } from '@/modules/modalFocus';

function key(k: string, shiftKey = false): KeyboardEvent {
  const e = new KeyboardEvent('keydown', { key: k, shiftKey, bubbles: true, cancelable: true });
  document.dispatchEvent(e);
  return e;
}

describe('engageModalFocus', () => {
  let allowClose = true;
  const requestClose = vi.fn();
  const handles: ModalFocusHandle[] = [];
  afterEach(() => { handles.splice(0).forEach((h) => h.release()); });

  beforeEach(() => {
    allowClose = true;
    requestClose.mockReset();
    document.body.innerHTML = `
      <div class="container"><button id="opener">New</button></div>
      <div id="overlay"><input id="a"><button id="b">Cancel</button><button id="c">Create</button>
        <button id="gone" hidden>hidden</button></div>`;
    (document.getElementById('opener') as HTMLElement).focus();
  });

  function engage() {
    const h = engageModalFocus({
      modal: document.getElementById('overlay')!,
      initialFocus: () => document.getElementById('a'),
      inertTargets: () => [document.querySelector('.container')],
      canClose: () => allowClose,
      requestClose,
    });
    handles.push(h);
    return h;
  }

  it('moves focus in and makes the page behind inert; release restores both', () => {
    const h = engage();
    expect(document.activeElement?.id).toBe('a');
    expect(document.querySelector('.container')?.hasAttribute('inert')).toBe(true);
    h.release();
    expect(document.querySelector('.container')?.hasAttribute('inert')).toBe(false);
    expect(document.activeElement?.id).toBe('opener');
  });

  it('Tab wraps last -> first and Shift+Tab first -> last, skipping hidden controls', () => {
    engage();
    document.getElementById('c')!.focus();
    expect(key('Tab').defaultPrevented).toBe(true);
    expect(document.activeElement?.id).toBe('a');
    expect(key('Tab', true).defaultPrevented).toBe(true);
    expect(document.activeElement?.id).toBe('c');
  });

  it('Tab from outside the dialog is pulled back in', () => {
    engage();
    (document.getElementById('opener') as HTMLElement).focus();
    key('Tab');
    expect(document.activeElement?.id).toBe('a');
  });

  it('Escape asks to close, unless a request is running', () => {
    engage();
    allowClose = false;
    expect(key('Escape').defaultPrevented).toBe(true);
    expect(requestClose).not.toHaveBeenCalled();
    allowClose = true;
    key('Escape');
    expect(requestClose).toHaveBeenCalledTimes(1);
  });

  it('release removes the key listener', () => {
    engage().release();
    key('Escape');
    expect(requestClose).not.toHaveBeenCalled();
  });
});
