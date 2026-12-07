import { describe, expect, it } from 'vitest';
import { otpTokenHeader, otpTokenOrigin } from './otp-token-header';
import { buildMessage } from './smtp';

// EXPERIMENTAL (V4-06): OTP-Token header of draft-goto-otp-token-01. Pure functions, no I/O.

const prod = { ENVIRONMENT: 'production' };

describe('otpTokenHeader', () => {
  it('is `"<code>"; origin="<https origin>"` from the first configured origin', () => {
    expect(otpTokenHeader({ ...prod, ALLOWED_ORIGINS: 'https://legion-server.tailad4a36.ts.net,https://other.example' }, '123456')).toEqual({
      'OTP-Token': '"123456"; origin="https://legion-server.tailad4a36.ts.net"',
    });
  });

  it('canonical origin: a non-default port is kept, lower-case, no path', () => {
    expect(otpTokenOrigin({ ...prod, ALLOWED_ORIGINS: 'https://example.org:8443' })).toBe('https://example.org:8443');
    expect(otpTokenOrigin({ ...prod, ALLOWED_ORIGINS: 'https://legion-server.tailad4a36.ts.net' })).toBe('https://legion-server.tailad4a36.ts.net');
  });

  it.each([
    ['upper-case host', 'https://Example.ORG'],
    ['explicit default port', 'https://example.org:443'],
    ['a path', 'https://example.org/app/'],
  ])('a non-canonical configured origin never yields a header (the origin policy drops it): %s', (_l, configured) => {
    expect(otpTokenHeader({ ...prod, ALLOWED_ORIGINS: configured }, '123456')).toBeUndefined();
  });

  it.each([
    ['an http origin', { ...prod, ALLOWED_ORIGINS: 'http://example.org' }],
    ['an empty list', { ...prod, ALLOWED_ORIGINS: '' }],
    ['development (localhost, http)', { ENVIRONMENT: 'development', ALLOWED_ORIGINS: 'http://localhost:3000' }],
    ['the flag off (0)', { ...prod, ALLOWED_ORIGINS: 'https://example.org', OTP_TOKEN_HEADER: '0' }],
    ['the flag off (false)', { ...prod, ALLOWED_ORIGINS: 'https://example.org', OTP_TOKEN_HEADER: ' False ' }],
    ['the flag off (off)', { ...prod, ALLOWED_ORIGINS: 'https://example.org', OTP_TOKEN_HEADER: 'off' }],
  ])('no header for %s', (_l, env) => {
    expect(otpTokenHeader(env, '123456')).toBeUndefined();
  });

  it('is on when the flag is unset or empty (default ON)', () => {
    for (const flag of [undefined, '', '1', 'on']) {
      expect(otpTokenHeader({ ...prod, ALLOWED_ORIGINS: 'https://example.org', OTP_TOKEN_HEADER: flag }, '123456')).toBeDefined();
    }
  });

  it('refuses anything that is not a plain numeric code (nothing to escape in a structured-field string)', () => {
    for (const bad of ['12 34', '12"34', '', 'abcdef', '123456\r\nX: y']) {
      expect(otpTokenHeader({ ...prod, ALLOWED_ORIGINS: 'https://example.org' }, bad)).toBeUndefined();
    }
  });

  it('lands once, at the top level of the SMTP message, before the body', () => {
    const header = otpTokenHeader({ ...prod, ALLOWED_ORIGINS: 'https://example.org' }, '123456')!;
    const raw = buildMessage({ address: 'me@gmail.com' }, { to: 'a@b.co', subject: 'S', text: 'x', html: '<p>x</p>', headers: header });
    const head = raw.split('\r\n\r\n')[0]!;
    expect(head.split('\r\n').filter((l) => l.startsWith('OTP-Token:'))).toEqual(['OTP-Token: "123456"; origin="https://example.org"']);
    expect(raw.match(/OTP-Token/g)).toHaveLength(1);
  });

  it('the SMTP composer refuses a header with a bad name or a control character', () => {
    for (const headers of [{ 'X Bad': 'v' }, { 'X-Ok': 'a\r\nBcc: x@y.z' }] as Array<Record<string, string>>) {
      expect(() => buildMessage({ address: 'me@gmail.com' }, { to: 'a@b.co', subject: 'S', text: 'x', headers })).toThrow();
    }
  });
});
