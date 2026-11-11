// Mobile Wave 1, package D: --jp-kb published from window.visualViewport.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initViewportKeyboard, keyboardInset, KEYBOARD_VAR } from '@/modules/viewportKeyboard';

class FakeViewport extends EventTarget {
  height = 800;
  offsetTop = 0;
  scale = 1;
}

const root = document.documentElement;
const kb = (): string => root.style.getPropertyValue(KEYBOARD_VAR);

describe('keyboardInset', () => {
  it('is the strip the visual viewport no longer covers', () => {
    expect(keyboardInset(800, { height: 500, offsetTop: 0, scale: 1 })).toBe(300);
    expect(keyboardInset(800, { height: 450, offsetTop: 50, scale: 1 })).toBe(300);
  });
  it('ignores browser chrome, and pinch zoom', () => {
    expect(keyboardInset(800, { height: 760, offsetTop: 0, scale: 1 })).toBe(0);
    expect(keyboardInset(800, { height: 400, offsetTop: 0, scale: 2 })).toBe(0);
  });
});

describe('initViewportKeyboard', () => {
  let vv: FakeViewport;
  let frames: FrameRequestCallback[];
  const flush = (): void => frames.splice(0).forEach((cb) => cb(0));

  beforeEach(() => {
    vv = new FakeViewport();
    frames = [];
    vi.stubGlobal('innerHeight', 800);
    Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal('cancelAnimationFrame', () => { frames.length = 0; });
  });
  afterEach(() => {
    initViewportKeyboard()();
    vi.unstubAllGlobals();
    Object.defineProperty(window, 'visualViewport', { value: undefined, configurable: true });
  });

  it('starts at 0px and follows the keyboard, coalesced to one write per frame', () => {
    initViewportKeyboard();
    expect(kb()).toBe('0px');
    vv.height = 500;
    vv.dispatchEvent(new Event('resize'));
    vv.dispatchEvent(new Event('scroll'));
    expect(frames).toHaveLength(1);
    expect(kb()).toBe('0px');
    flush();
    expect(kb()).toBe('300px');
    vv.height = 800;
    vv.dispatchEvent(new Event('resize'));
    flush();
    expect(kb()).toBe('0px');
  });

  it('is idempotent: one set of listeners, same disposer', () => {
    const add = vi.spyOn(vv, 'addEventListener');
    const a = initViewportKeyboard();
    const b = initViewportKeyboard();
    expect(b).toBe(a);
    expect(add).toHaveBeenCalledTimes(2);
  });

  it('dispose removes listeners and the property; init works again afterwards', () => {
    const dispose = initViewportKeyboard();
    dispose();
    expect(kb()).toBe('');
    vv.height = 500;
    vv.dispatchEvent(new Event('resize'));
    flush();
    expect(kb()).toBe('');
    initViewportKeyboard();
    expect(kb()).toBe('300px');
  });

  it('does nothing without visualViewport', () => {
    Object.defineProperty(window, 'visualViewport', { value: undefined, configurable: true });
    expect(() => initViewportKeyboard()()).not.toThrow();
    expect(kb()).toBe('');
  });
});
