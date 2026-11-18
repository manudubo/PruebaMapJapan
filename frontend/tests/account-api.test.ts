import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Blob as NodeBlob } from 'node:buffer';

vi.mock('@/auth/keycloak', () => ({
  getToken: vi.fn().mockResolvedValue('fake'),
  isAuthenticated: vi.fn().mockReturnValue(true),
  revalidateSession: vi.fn().mockResolvedValue(true),
}));
vi.mock('@/auth/authStatusUI', () => ({ showSessionEndedNotice: vi.fn(), showSessionDoubtNotice: vi.fn() }));

import { ApiError, deleteMyAccount, exportMyData } from '@/api/client';

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => vi.unstubAllGlobals());

describe('exportMyData', () => {
  it.each(['fetch Response', 'browser Blob', 'Node Blob'] as const)('GETs /users/me/export with the bearer token and returns the file, not a JSON envelope (%s)', async (implementation) => {
    const body = '{"format":"travelmap-export","version":1}';
    const response = new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
    const expectedBlob = implementation === 'browser Blob'
      ? new Blob([body], { type: 'application/json' })
      : implementation === 'Node Blob'
        ? new NodeBlob([body], { type: 'application/json' }) as unknown as Blob
        : undefined;
    if (expectedBlob) vi.spyOn(response, 'blob').mockResolvedValue(expectedBlob);
    vi.mocked(fetch).mockResolvedValue(response);
    const blob = await exportMyData();
    if (expectedBlob) expect(blob).toBe(expectedBlob);
    // Native fetch returns Node Blob on some supported Node versions; jsdom's Blob has
    // no .text(), while its FileReader rejects Node Blob. Exercise both representations.
    const content = typeof blob.text === 'function' ? await blob.text() : await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(blob);
    });
    expect(content).toBe(body);
    expect(blob.type).toBe('application/json');
    const [url, init] = vi.mocked(fetch).mock.calls[0]!;
    expect(String(url)).toMatch(/\/users\/me\/export$/);
    expect((init as RequestInit).method).toBe('GET');
    expect(((init as RequestInit).headers as Record<string, string>)['Authorization']).toBe('Bearer fake');
  });

  it('keeps the status of a refusal (429, 413) as an ApiError', async () => {
    vi.mocked(fetch).mockResolvedValue(json(429, { success: false, error: 'rate_limited' }));
    await expect(exportMyData()).rejects.toMatchObject({ status: 429 });
    vi.mocked(fetch).mockResolvedValue(json(413, { success: false, error: 'export_too_large', code: 'export_too_large' }));
    await expect(exportMyData()).rejects.toBeInstanceOf(ApiError);
  });
});

describe('deleteMyAccount', () => {
  it('DELETEs /users/me with the typed confirmation and returns the state', async () => {
    vi.mocked(fetch).mockResolvedValue(json(202, { success: true, data: { state: 'deleting' } }));
    expect(await deleteMyAccount('ana@example.com')).toEqual({ state: 'deleting' });
    const [url, init] = vi.mocked(fetch).mock.calls[0]!;
    expect(String(url)).toMatch(/\/users\/me$/);
    expect((init as RequestInit).method).toBe('DELETE');
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ confirm: 'ana@example.com' });
  });

  it('reauth_required (403) is an ApiError with that code, and does NOT trigger the session-ended handling', async () => {
    vi.mocked(fetch).mockResolvedValue(json(403, { success: false, error: 'reauth_required', code: 'reauth_required' }));
    await expect(deleteMyAccount('x')).rejects.toMatchObject({ status: 403, code: 'reauth_required' });
    const ui = await import('@/auth/authStatusUI');
    expect(ui.showSessionEndedNotice).not.toHaveBeenCalled();
  });
});
