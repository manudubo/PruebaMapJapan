// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyLink, copyText, shareLink } from '@/modules/share';

function setNav(props: Record<string, unknown>): void {
  for (const [k, v] of Object.entries(props)) Object.defineProperty(navigator, k, { value: v, configurable: true });
}

afterEach(() => {
  setNav({ share: undefined, clipboard: undefined });
  Reflect.deleteProperty(document, 'execCommand');
});

describe('share', () => {
  it('uses navigator.share when present', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    setNav({ share });
    expect(await shareLink({ url: 'https://x/y', title: 'T' })).toBe('shared');
    expect(share).toHaveBeenCalledWith({ url: 'https://x/y', title: 'T' });
  });

  it('a dismissed share sheet is "cancelled" and does not copy', async () => {
    const writeText = vi.fn();
    setNav({ share: vi.fn().mockRejectedValue(new DOMException('x', 'AbortError')), clipboard: { writeText } });
    expect(await shareLink({ url: 'https://x' })).toBe('cancelled');
    expect(writeText).not.toHaveBeenCalled();
  });

  it('falls back to the clipboard when share is missing or refused', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setNav({ share: undefined, clipboard: { writeText } });
    expect(await shareLink({ url: 'https://x' })).toBe('copied');
    setNav({ share: vi.fn().mockRejectedValue(new DOMException('x', 'NotAllowedError')) });
    expect(await shareLink({ url: 'https://y' })).toBe('copied');
    expect(writeText).toHaveBeenLastCalledWith('https://y');
  });

  it('falls back to execCommand when the clipboard API rejects or is absent', async () => {
    const exec = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, 'execCommand', { value: exec, configurable: true });
    setNav({ clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });
    expect(await copyText('abc')).toBe(true);
    setNav({ clipboard: undefined });
    expect(await copyLink('abc')).toBe('copied');
    expect(exec).toHaveBeenCalledWith('copy');
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('reports failure when nothing works, without throwing', async () => {
    Object.defineProperty(document, 'execCommand', { value: () => { throw new Error('no'); }, configurable: true });
    setNav({ clipboard: undefined });
    expect(await copyLink('abc')).toBe('failed');
    expect(await shareLink({ url: 'abc' })).toBe('failed');
  });
});
