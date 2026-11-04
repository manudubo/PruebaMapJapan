import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/auth/keycloak', () => ({
  getToken: vi.fn().mockResolvedValue('fake'),
  isAuthenticated: vi.fn().mockReturnValue(true),
  revalidateSession: vi.fn().mockResolvedValue(true),
}));
vi.mock('@/auth/authStatusUI', () => ({ showSessionEndedNotice: vi.fn() }));

import { ApiError, deleteMyAccount, exportMyData } from '@/api/client';

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => vi.unstubAllGlobals());

describe('exportMyData', () => {
  it('GETs /users/me/export with the bearer token and returns the file, not a JSON envelope', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response('{"format":"travelmap-export","version":1}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const blob = await exportMyData();
    // jsdom's Blob lacks .text(); read the actual returned bytes through its FileReader.
    const content = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(blob);
    });
    expect(content).toContain('travelmap-export');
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
