/**
 * In an in-app browser (WebView) the passkey invitation is hidden: no redirect, no dialog, no preference
 * written. Outside one nothing changes (src/modules/passkeyCampaign.test.ts, passkey-onboarding.test.ts).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/auth/keycloak', () => ({
  keycloak: { login: vi.fn().mockResolvedValue(undefined) },
  loginRedirectUri: vi.fn(() => 'https://app.test/'),
  getToken: vi.fn().mockResolvedValue('t'),
  keycloakBaseUrl: vi.fn(() => 'https://kc.test'),
  hasSessionHint: vi.fn(() => false),
  KEYCLOAK_REALM: 'travelmap',
}));

import { checkPasskeyCampaign, runNewUserOnboarding, createPrefsStore } from '@/modules/passkeyCampaign';
import { keycloak } from '@/auth/keycloak';

const INSTAGRAM_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 300.0.0.0';

describe('passkey invitation in an in-app browser', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('onboarding returns in-app-browser without showing the dialog or saving prefs', async () => {
    const show = vi.fn();
    const store = createPrefsStore('u1', null, async () => {});
    const save = vi.spyOn(store, 'save');
    const out = await runNewUserOnboarding({ isNew: true, userKey: 'u1', store, show, inApp: () => true });
    expect(out).toBe('in-app-browser');
    expect(show).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('the existing-user nudge does not redirect to Keycloak', async () => {
    vi.stubGlobal('PublicKeyCredential', class {});
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(INSTAGRAM_UA);
    await checkPasskeyCampaign('user-in-app');
    expect(keycloak.login).not.toHaveBeenCalled();
    expect(document.cookie).not.toContain('user-in-app');
  });
});
