import { describe, expect, it } from 'vitest';
import { OtpEmailConfigError, resolveEmailConfig, resolveMailSender } from './otp-email';

// MAIL-01: one sender for Keycloak and the backend. MAIL_FROM(+MAIL_FROM_NAME) is the
// canonical pair; EMAIL_FROM and SMTP_FROM are aliases that must agree with it.
describe('resolveMailSender', () => {
  it('is undefined when nothing is set (blank values count as unset)', () => {
    expect(resolveMailSender({})).toBeUndefined();
    expect(resolveMailSender({ MAIL_FROM: ' ', EMAIL_FROM: '', SMTP_FROM: '' })).toBeUndefined();
  });

  it('combines MAIL_FROM and MAIL_FROM_NAME', () => {
    expect(resolveMailSender({ MAIL_FROM: 'me@gmail.com', MAIL_FROM_NAME: 'Japan Trip' })).toEqual({
      name: 'Japan Trip',
      address: 'me@gmail.com',
      formatted: 'Japan Trip <me@gmail.com>',
    });
  });

  it.each([
    ['MAIL_FROM', { MAIL_FROM: 'Trip <me@gmail.com>' }],
    ['EMAIL_FROM alias', { EMAIL_FROM: 'Trip <me@gmail.com>' }],
    ['SMTP_FROM alias', { SMTP_FROM: 'Trip <me@gmail.com>' }],
  ])('reads "Name <addr>" from %s', (_label, env) => {
    expect(resolveMailSender(env)?.formatted).toBe('Trip <me@gmail.com>');
  });

  it('accepts several sources that agree (address compared case-insensitively)', () => {
    const s = resolveMailSender({
      MAIL_FROM: 'Me@Gmail.com',
      MAIL_FROM_NAME: 'Trip',
      EMAIL_FROM: 'Trip <me@gmail.com>',
      SMTP_FROM: 'me@gmail.com',
    });
    expect(s).toMatchObject({ address: 'Me@Gmail.com', name: 'Trip' });
  });

  it('a bare alias plus MAIL_FROM_NAME takes the name', () => {
    expect(resolveMailSender({ EMAIL_FROM: 'me@gmail.com', MAIL_FROM_NAME: 'Trip' })?.formatted).toBe('Trip <me@gmail.com>');
  });

  it('has no display name when none is configured', () => {
    expect(resolveMailSender({ EMAIL_FROM: 'me@gmail.com' })?.formatted).toBe('me@gmail.com');
  });

  it.each([
    ['MAIL_FROM vs EMAIL_FROM', { MAIL_FROM: 'a@gmail.com', EMAIL_FROM: 'b@gmail.com' }, /MAIL_FROM and EMAIL_FROM name different sender addresses/],
    ['EMAIL_FROM vs SMTP_FROM', { EMAIL_FROM: 'a@gmail.com', SMTP_FROM: 'b@gmail.com' }, /EMAIL_FROM and SMTP_FROM name different sender addresses/],
    ['name in MAIL_FROM vs MAIL_FROM_NAME', { MAIL_FROM: 'A <a@gmail.com>', MAIL_FROM_NAME: 'B' }, /MAIL_FROM and MAIL_FROM_NAME disagree/],
    ['name in alias vs MAIL_FROM_NAME', { EMAIL_FROM: 'A <a@gmail.com>', MAIL_FROM_NAME: 'B' }, /EMAIL_FROM and MAIL_FROM_NAME disagree/],
    ['MAIL_FROM_NAME without an address', { MAIL_FROM_NAME: 'B' }, /MAIL_FROM_NAME is set but MAIL_FROM/],
    ['invalid MAIL_FROM', { MAIL_FROM: 'not an address' }, /MAIL_FROM is not a valid address/],
    ['header injection in the name', { MAIL_FROM: 'a@gmail.com', MAIL_FROM_NAME: 'x\r\nBcc: v@x.io' }, /MAIL_FROM_NAME must not contain/],
    ['angle brackets in the name', { MAIL_FROM: 'a@gmail.com', MAIL_FROM_NAME: 'x <y>' }, /MAIL_FROM_NAME must not contain/],
  ])('refuses %s', (_label, env, message) => {
    expect(() => resolveMailSender(env)).toThrow(OtpEmailConfigError);
    expect(() => resolveMailSender(env)).toThrow(message);
  });

  it('error messages never contain the SMTP password', () => {
    const env = { ENVIRONMENT: 'production', SMTP_HOST: 'smtp.gmail.com', SMTP_USER: 'a@gmail.com', SMTP_PASS: 'hunter2 hunter2', MAIL_FROM: 'a@gmail.com', EMAIL_FROM: 'b@gmail.com' };
    expect(() => resolveEmailConfig(env)).toThrow(/different sender addresses/);
    try {
      resolveEmailConfig(env);
    } catch (e) {
      expect(String(e)).not.toContain('hunter2');
    }
  });
});

describe('resolveEmailConfig sender', () => {
  const smtp = { ENVIRONMENT: 'production', EMAIL_PROVIDER: 'smtp', SMTP_HOST: 'smtp.gmail.com', SMTP_USER: 'me@gmail.com', SMTP_PASS: 'x' };

  it('MAIL_FROM + MAIL_FROM_NAME drive the SMTP From', () => {
    const c = resolveEmailConfig({ ...smtp, MAIL_FROM: 'me@gmail.com', MAIL_FROM_NAME: 'Japan Trip' });
    expect(c).toMatchObject({ provider: 'smtp', smtp: { from: 'Japan Trip <me@gmail.com>' } });
  });

  it('legacy EMAIL_FROM alone still works', () => {
    expect(resolveEmailConfig({ ...smtp, EMAIL_FROM: 'TravelMap <me@gmail.com>' })).toMatchObject({ smtp: { from: 'TravelMap <me@gmail.com>' } });
  });

  it('SMTP without any sender names MAIL_FROM', () => {
    expect(() => resolveEmailConfig(smtp)).toThrow(/set MAIL_FROM/);
  });

  it('Resend uses the same sender pair', () => {
    const c = resolveEmailConfig({ ENVIRONMENT: 'production', RESEND_API_KEY: 're_x', MAIL_FROM: 'noreply@example.com', MAIL_FROM_NAME: 'Trip' });
    expect(c).toMatchObject({ provider: 'resend', from: 'Trip <noreply@example.com>' });
  });
});
