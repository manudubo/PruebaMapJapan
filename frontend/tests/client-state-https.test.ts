// @vitest-environment-options { "url": "https://app.test/PruebaMapJapan/dashboard.html" }
// SESS-AUDIT-09, the https half: on a secure origin the passkey-nudge cookie is Secure and scoped to the app.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { passkeyNudgeCookie } from '@/auth/clientState';

afterEach(() => vi.unstubAllEnvs());

describe('passkeyNudgeCookie over https', () => {
  it('adds Secure and keeps the app Path', () => {
    expect(window.location.protocol).toBe('https:');
    vi.stubEnv('BASE_URL', '/PruebaMapJapan/');
    expect(passkeyNudgeCookie('sub-1')).toBe('pnk_sub-1=1; max-age=2592000; Path=/PruebaMapJapan/; SameSite=Strict; Secure');
  });

  it('is stored by the browser jar on a secure origin and readable from the app pages', () => {
    vi.stubEnv('BASE_URL', '/PruebaMapJapan/');
    document.cookie = passkeyNudgeCookie('sub-2');
    expect(document.cookie).toContain('pnk_sub-2=1');
    document.cookie = 'pnk_sub-2=; max-age=0; Path=/PruebaMapJapan/; Secure';
    expect(document.cookie).not.toContain('pnk_sub-2=');
  });
});
