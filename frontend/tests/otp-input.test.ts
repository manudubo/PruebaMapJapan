import { describe, it, expect, beforeEach, vi } from 'vitest';
import { enhanceOtpInput, normalizeOtp, applyOtpAttributes } from '@/modules/otpInput';

function setup(onComplete = vi.fn()) {
  document.body.innerHTML = '<input id="c" />';
  const input = document.getElementById('c') as HTMLInputElement;
  const handle = enhanceOtpInput(input, { onComplete });
  return { input, handle, onComplete };
}

function type(input: HTMLInputElement, text: string): void {
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function paste(input: HTMLInputElement, text: string): Event {
  const e = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
  e.clipboardData = { getData: () => text };
  input.dispatchEvent(e);
  return e;
}

describe('normalizeOtp', () => {
  it.each([
    ['123456', '123456'],
    ['123 456', '123456'],
    ['123-456', '123456'],
    ['123 456', '123456'],
    ['​123‍456﻿', '123456'],
    ['  12 34-56\n', '123456'],
    ['1234567', '123456'],
    ['12ab34', '1234'],
    ['abcdef', ''],
    ['', ''],
  ])('%j -> %j', (raw, expected) => {
    expect(normalizeOtp(raw)).toBe(expected);
  });
  it('honours a custom length', () => {
    expect(normalizeOtp('12345678', 8)).toBe('12345678');
    expect(normalizeOtp('12345678', 4)).toBe('1234');
  });
});

describe('enhanceOtpInput attributes', () => {
  it('sets the keyboard and autofill attributes', () => {
    const { input } = setup();
    expect(input.getAttribute('autocomplete')).toBe('one-time-code');
    expect(input.getAttribute('inputmode')).toBe('numeric');
    expect(input.getAttribute('pattern')).toBe('[0-9]{6}');
    expect(input.getAttribute('enterkeyhint')).toBe('go');
    expect(input.getAttribute('autocapitalize')).toBe('off');
    expect(input.spellcheck).toBe(false);
    expect(input.type).toBe('text');
    expect(input.maxLength).toBe(12);
  });
  it('supports enterkeyhint=done', () => {
    document.body.innerHTML = '<input id="c" />';
    const input = document.getElementById('c') as HTMLInputElement;
    enhanceOtpInput(input, { onComplete: () => {}, enterKeyHint: 'done' });
    expect(input.getAttribute('enterkeyhint')).toBe('done');
  });
  it('applyOtpAttributes does not set maxlength', () => {
    const input = document.createElement('input');
    applyOtpAttributes(input);
    expect(input.hasAttribute('maxlength')).toBe(false);
  });
});

describe('enhanceOtpInput with an input built before it is attached', () => {
  it('attaches the live region on focus and announces', () => {
    const input = document.createElement('input');
    enhanceOtpInput(input, { onComplete: () => {} });
    document.body.innerHTML = '';
    document.body.appendChild(input);
    input.dispatchEvent(new Event('focus'));
    const region = document.querySelector('[role="status"]') as HTMLElement;
    expect(region).not.toBeNull();
    type(input, '123456');
    expect(region.textContent).toBe('Code complete');
  });
});

describe('enhanceOtpInput behaviour', () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => { ctx = setup(); });

  it.each([
    ['123 456'],
    ['123-456'],
    ['123 456'],
    ['​123456​'],
  ])('paste %j fills 123456 and completes once', (text) => {
    const e = paste(ctx.input, text);
    expect(e.defaultPrevented).toBe(true);
    expect(ctx.input.value).toBe('123456');
    expect(ctx.onComplete).toHaveBeenCalledTimes(1);
    expect(ctx.onComplete).toHaveBeenCalledWith('123456');
  });

  it('paste of 7 digits keeps the first 6', () => {
    paste(ctx.input, '1234567');
    expect(ctx.input.value).toBe('123456');
    expect(ctx.onComplete).toHaveBeenCalledWith('123456');
  });

  it('paste of letters is ignored', () => {
    paste(ctx.input, 'abcdef');
    expect(ctx.input.value).toBe('');
    expect(ctx.onComplete).not.toHaveBeenCalled();
  });

  it('autofill of "123 456" through an input event is sanitised', () => {
    type(ctx.input, '123 456');
    expect(ctx.input.value).toBe('123456');
    expect(ctx.onComplete).toHaveBeenCalledTimes(1);
  });

  it('typing does not complete before 6 digits and removes non-digits', () => {
    for (const v of ['1', '12', '12a', '123', '1234', '12345']) type(ctx.input, v);
    expect(ctx.input.value).toBe('12345');
    expect(ctx.onComplete).not.toHaveBeenCalled();
    type(ctx.input, '123456');
    expect(ctx.onComplete).toHaveBeenCalledTimes(1);
  });

  it('does not complete twice for the same code (input + change + paste)', () => {
    type(ctx.input, '123456');
    ctx.input.dispatchEvent(new Event('change', { bubbles: true }));
    paste(ctx.input, '123 456');
    expect(ctx.onComplete).toHaveBeenCalledTimes(1);
  });

  it('completes again after the value changes, or after rearm()', () => {
    type(ctx.input, '123456');
    type(ctx.input, '12345');
    type(ctx.input, '654321');
    expect(ctx.onComplete).toHaveBeenCalledTimes(2);
    ctx.handle.rearm();
    ctx.input.dispatchEvent(new Event('change', { bubbles: true }));
    expect(ctx.onComplete).toHaveBeenCalledTimes(3);
  });

  it('announces completion in a polite status region and clears it on edit', () => {
    const region = document.querySelector('[role="status"]') as HTMLElement;
    expect(region).not.toBeNull();
    type(ctx.input, '123456');
    expect(region.textContent).toBe('Code complete');
    type(ctx.input, '12345');
    expect(region.textContent).toBe('');
  });

  it('uses a caller-provided live region', () => {
    document.body.innerHTML = '<input id="c" /><p id="live" role="status"></p>';
    const input = document.getElementById('c') as HTMLInputElement;
    enhanceOtpInput(input, { onComplete: () => {}, liveRegion: document.getElementById('live')!, completeMessage: 'Listo' });
    type(input, '123456');
    expect(document.getElementById('live')!.textContent).toBe('Listo');
    expect(document.querySelectorAll('[role="status"]').length).toBe(1);
  });

  it('value() is sanitised and destroy() detaches', () => {
    ctx.input.value = '1 2 3';
    expect(ctx.handle.value()).toBe('123');
    ctx.handle.destroy();
    expect(document.querySelector('[role="status"]')).toBeNull();
    type(ctx.input, '123456');
    expect(ctx.onComplete).not.toHaveBeenCalled();
  });
});
