import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@/auth/keycloak', () => ({
  getToken: vi.fn().mockResolvedValue('mock-token'),
  isAuthenticated: vi.fn().mockReturnValue(true),
  login: vi.fn().mockResolvedValue(undefined),
  revalidateSession: vi.fn().mockResolvedValue(true),
}));
vi.mock('@/auth/authStatusUI', () => ({ showSessionEndedNotice: vi.fn(), showSessionDoubtNotice: vi.fn() }));

import { createTransit, updateTransit, deleteTransit } from '@/api/client';

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { vi.unstubAllGlobals(); });

const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data }), { status: 200, headers: { 'Content-Type': 'application/json' } });

describe('transit endpoints', () => {
  it('POST /trips/:id/transits with the body and the bearer token', async () => {
    fetchMock.mockImplementation(async () => ok({ id: 5 }));
    await createTransit('3', { from_destination_id: 1, to_destination_id: 2, mode: 'flight', number: 'JL 082' });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toMatch(/\/trips\/3\/transits$/);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ from_destination_id: 1, to_destination_id: 2, mode: 'flight', number: 'JL 082' });
    expect(init.headers.Authorization).toBe('Bearer mock-token');
  });

  it('PATCH and DELETE /trips/:id/transits/:legId', async () => {
    fetchMock.mockImplementation(async () => ok({}));
    await updateTransit('3', '9', { arrive_at: null });
    await deleteTransit('3', '9');
    expect(String(fetchMock.mock.calls[0]![0])).toMatch(/\/trips\/3\/transits\/9$/);
    expect(fetchMock.mock.calls[0]![1].method).toBe('PATCH');
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual({ arrive_at: null });
    expect(fetchMock.mock.calls[1]![1].method).toBe('DELETE');
  });
});
