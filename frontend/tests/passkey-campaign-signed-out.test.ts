// A tab that is still open after another tab signed out must not write the campaign copy back (SESS-AUDIT-09):
// sign-out drops the shared session hint first, then clears the per-account keys.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hint = vi.hoisted(() => ({ on: true }));
vi.mock('@/auth/keycloak', () => ({
  keycloak: {},
  hasSessionHint: () => hint.on,
  loginRedirectUri: () => '',
  getToken: vi.fn(),
  keycloakBaseUrl: () => '',
  KEYCLOAK_REALM: 'r',
}));

import { LOCAL_KEY_PREFIX, createPrefsStore } from '@/modules/passkeyCampaign';

beforeEach(() => {
  window.localStorage.clear();
  hint.on = true;
});

describe('prefs store after sign-out', () => {
  it('writes the local copy while the session hint is there', async () => {
    const patch = vi.fn().mockResolvedValue(undefined);
    await createPrefsStore('u1', null, patch).save({ shown: 1 } as never);
    expect(window.localStorage.getItem(LOCAL_KEY_PREFIX + 'u1')).not.toBeNull();
  });

  it('leaves nothing behind once the hint is gone', async () => {
    hint.on = false;
    const patch = vi.fn().mockResolvedValue(undefined);
    await createPrefsStore('u1', null, patch).save({ shown: 1 } as never);
    expect(window.localStorage.getItem(LOCAL_KEY_PREFIX + 'u1')).toBeNull();
  });
});
