// WP-11, the small pieces: the build switch and its wiring, the sign-out warning, what sign-out and a 401 do to the queue, the
// header the client sends, and that nothing of the queue is in a page's entry chunk.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isChangeQueueEnabled } from '@/modules/changeQueueFlag';
import { confirmSignOut, unsentChangeCount } from '@/auth/signOutGuard';
import { OFFLINE_DB_NAME, QUEUE_COUNT_KEY_PREFIX, USER_STORAGE_PREFIXES, clearUserStorage } from '@/auth/clientState';
import { request } from '@/api/client';
import { DB_NAME } from '@/modules/offlineTrip/store';

const root = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(resolve(root, p), 'utf8');

describe('the build switch VITE_FEATURE_CHANGE_QUEUE', () => {
  it.each([
    [undefined, true], ['', true], ['true', true], ['1', true], ['anything', true],
    ['false', false], ['FALSE', false], ['0', false], ['off', false], ['no', false], [' off ', false],
  ])('%j -> %s', (flag, expected) => {
    expect(isChangeQueueEnabled(flag)).toBe(expected);
  });

  it('is wired like the other switches: Dockerfile ARG and ENV, compose build arg, .env.example', () => {
    expect(read('deploy/selfhost/frontend/Dockerfile')).toMatch(/ARG VITE_FEATURE_CHANGE_QUEUE=/);
    expect(read('deploy/selfhost/frontend/Dockerfile')).toContain('VITE_FEATURE_CHANGE_QUEUE=${VITE_FEATURE_CHANGE_QUEUE}');
    expect(read('deploy/selfhost/docker-compose.frontend.yml')).toContain('VITE_FEATURE_CHANGE_QUEUE: ${FEATURE_CHANGE_QUEUE:-true}');
    expect(read('deploy/selfhost/.env.example')).toMatch(/^FEATURE_CHANGE_QUEUE=true$/m);
  });

  it('the trip page loads the queue only behind the switch and only as a lazy chunk', () => {
    const page = read('frontend/src/pages/tripDetail.ts');
    expect(page).toContain("const changeQueueOn = isChangeQueueEnabled();");
    expect(page).toMatch(/if \(!changeQueueOn \|\| mode !== 'owner' \|\| !sub \|\| queueMounting\) return;/);
    // No static import of the queue (that would put its code in the entry chunk): types and a dynamic import only.
    const staticImports = page.split('\n').filter((l) => /^import\b/.test(l) && /changeQueue\//.test(l) && !/^import type\b/.test(l) && !/changeQueueFlag/.test(l));
    expect(staticImports).toEqual([]);
    expect(page).toContain("import('@/modules/changeQueue/mount')");
    // The shared pieces the entry does carry are types and one flag.
    expect(read('frontend/src/modules/todayNowCard.ts')).not.toMatch(/changeQueue\//);
  });

  it('trip.html has the one queue section, hidden until it has something to say', () => {
    const html = read('frontend/trip.html');
    expect(html.match(/id="change-queue"/g)).toHaveLength(1);
    expect(html).toMatch(/<section class="change-queue" id="change-queue" hidden><\/section>/);
  });
});

describe('what sign-out and a 401 do to the queue', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('the queue lives in the database a voluntary sign-out deletes', () => {
    expect(DB_NAME).toBe(OFFLINE_DB_NAME);
    const deleteDatabase = vi.fn();
    vi.stubGlobal('indexedDB', { deleteDatabase });
    clearUserStorage();
    expect(deleteDatabase).toHaveBeenCalledWith(OFFLINE_DB_NAME);
    vi.unstubAllGlobals();
  });

  it('the count key is cleared with the other per-account keys, and only on sign-out', () => {
    expect(USER_STORAGE_PREFIXES.some((p) => `${QUEUE_COUNT_KEY_PREFIX}u1`.startsWith(p))).toBe(true);
    localStorage.setItem(`${QUEUE_COUNT_KEY_PREFIX}u1`, '2');
    clearUserStorage();
    expect(localStorage.getItem(`${QUEUE_COUNT_KEY_PREFIX}u1`)).toBeNull();
  });

  it('a 401 never touches the queue: the code that handles it does not reference the outbox or its database', () => {
    const client = read('frontend/src/api/client.ts');
    expect(client).not.toMatch(/outbox|travelmap-offline|deleteOfflineDb|clearUserStorage/);
    // endSession clears the automatic trip copy only, as before WP-11.
    expect(client).toContain('clearTripCache();');
    const keycloak = read('frontend/src/auth/keycloak.ts');
    const expire = keycloak.slice(keycloak.indexOf('export function expireSession'), keycloak.indexOf('export async function revalidateSession'));
    expect(expire).not.toMatch(/clearUserStorage|deleteOfflineDb/);
  });

  it('no token is ever written to IndexedDB by the queue', () => {
    for (const file of ['outbox.ts', 'send.ts', 'index.ts', 'sync.ts', 'mount.ts']) {
      const text = read(`frontend/src/modules/changeQueue/${file}`).replace(/\/\*[\s\S]*?\*\//g, '');
      expect(text, file).not.toMatch(/getToken|Authorization|access_token|keycloak\.token/);
    }
  });
});

describe('the sign-out warning', () => {
  beforeEach(() => localStorage.clear());

  it('says nothing when nothing is waiting, without loading anything', async () => {
    const ask = vi.fn(() => false);
    await expect(confirmSignOut('u1', ask)).resolves.toBe(true);
    expect(ask).not.toHaveBeenCalled();
    expect(unsentChangeCount(undefined)).toBe(0);
  });

  it('asks, with the count in words, when changes are waiting; Cancel keeps the person signed in', async () => {
    localStorage.setItem(`${QUEUE_COUNT_KEY_PREFIX}u1`, '2');
    const ask = vi.fn(() => false);
    await expect(confirmSignOut('u1', ask)).resolves.toBe(false);
    expect(ask).toHaveBeenCalledWith('2 changes have not been sent yet. If you sign out now they are deleted from this device. Sign out anyway?');
    await expect(confirmSignOut('u1', () => true)).resolves.toBe(true);
  });

  it('counts the signed-in account only', () => {
    localStorage.setItem(`${QUEUE_COUNT_KEY_PREFIX}u2`, '4');
    expect(unsentChangeCount('u1')).toBe(0);
    expect(unsentChangeCount('u2')).toBe(4);
  });

  it('blocked storage reads as nothing waiting', () => {
    expect(unsentChangeCount('u1', { getItem: () => { throw new DOMException('blocked', 'SecurityError'); } })).toBe(0);
  });

  it('both sign-out buttons ask first', () => {
    expect(read('frontend/src/components/Navbar.ts')).toContain('confirmSignOut(getUserInfo()?.id)');
    expect(read('frontend/src/pages/profile.ts')).toContain('confirmSignOut(getUserInfo()?.id)');
  });
});

describe('the client', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends the Idempotency-Key header only when asked, and If-Match only with a version', async () => {
    const calls: Array<Record<string, string>> = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      calls.push(init.headers as Record<string, string>);
      return new Response(JSON.stringify({ success: true, data: {} }), { status: 201 });
    }));
    await request('/trips/1/expenses', { method: 'POST', body: {}, auth: false, idempotencyKey: 'key-0001-abcd' });
    await request('/trips/1/expenses', { method: 'POST', body: {}, auth: false });
    await request('/trips/1/destinations/2/days/3/activities/4', { method: 'PATCH', body: {}, auth: false, ifMatch: 5 });
    expect(calls[0]!['Idempotency-Key']).toBe('key-0001-abcd');
    expect(calls[1]!['Idempotency-Key']).toBeUndefined();
    expect(calls[2]!['If-Match']).toBe('"5"');
    expect(calls[2]!['Idempotency-Key']).toBeUndefined();
  });
});
