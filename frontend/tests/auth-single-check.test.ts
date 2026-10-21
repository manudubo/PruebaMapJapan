// One session check per document (docs/design/SESSION-MANAGEMENT.md section 8): the navbar, the page,
// the search box, login() and register() all join the same attempt; a bfcache restore or a tab
// becoming visible never starts a second iframe check.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ inits: 0, refreshes: 0 }));

vi.mock('keycloak-js', () => ({
  default: class FakeKeycloak {
    authenticated = false;
    token: string | undefined;
    refreshToken: string | undefined;
    tokenParsed: Record<string, unknown> | undefined;
    init = vi.fn(async () => {
      h.inits++;
      this.authenticated = true;
      this.token = 'tok';
      this.refreshToken = 'ref';
      this.tokenParsed = { sub: 'user-1' };
      return true;
    });
    login = vi.fn(async () => {});
    register = vi.fn(async () => {});
    isTokenExpired = vi.fn(() => false);
    updateToken = vi.fn(async () => {
      h.refreshes++;
      return true;
    });
  },
}));

import * as auth from '@/auth/keycloak';
import { watchAuth } from '@/auth/authStatusUI';

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  h.inits = 0;
  h.refreshes = 0;
  auth.__resetAuthForTests();
  document.body.innerHTML = '<main id="main-content"></main>';
});

describe('one check per document', () => {
  it('many callers share one keycloak init', async () => {
    const answers = await Promise.all([auth.initKeycloak(), auth.initKeycloak(), auth.initKeycloak()]);
    watchAuth({});
    watchAuth({});
    await auth.login();
    await auth.register(undefined, { probe: false });
    await Promise.all([auth.initKeycloak(), auth.retryAuth()]);
    expect(answers).toEqual([true, true, true]);
    expect(h.inits).toBe(1);
  });

  it('a tab becoming visible or the browser coming online does not run a check, only a due token refresh', async () => {
    await auth.initKeycloak();
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('online'));
    await Promise.resolve();
    expect(h.inits).toBe(1);
  });

  it('a back/forward cache restore re-validates with a token refresh, not with a new check', async () => {
    await auth.initKeycloak();
    const restore = new Event('pageshow') as Event & { persisted: boolean };
    restore.persisted = true;
    window.dispatchEvent(restore);
    await Promise.resolve();
    await Promise.resolve();
    expect(h.refreshes).toBe(1);
    expect(h.inits).toBe(1);
  });
});
