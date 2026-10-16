import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import app from '../index';
import { __resetRateLimitsForTests, __setRateLimitingEnabledForTests } from '../middleware/rate-limit';
import { signupThrottleSettings } from './signup-gate';

let now = 60_000 * 16_666_667;

beforeEach(() => {
  now = 60_000 * 16_666_667;
  __setRateLimitingEnabledForTests(true);
  __resetRateLimitsForTests({ now: () => now });
});
afterEach(() => __setRateLimitingEnabledForTests(false));

const ask = (ip: string | null, env: Record<string, string> = {}) =>
  app.request('/internal/signup-gate', { headers: ip ? { 'X-Signup-Client': ip } : {} }, env);

describe('GET /internal/signup-gate (REG-06)', () => {
  it('lets 10 attempts per address through, then answers 429 with Retry-After and a plain-text body', async () => {
    for (let i = 0; i < 10; i++) expect((await ask('203.0.113.7')).status, `attempt ${i + 1}`).toBe(204);
    const res = await ask('203.0.113.7');
    expect(res.status).toBe(429);
    expect(Number(res.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(Number(res.headers.get('Retry-After'))).toBeLessThanOrEqual(15 * 60);
    expect(res.headers.get('Content-Type')).toMatch(/^text\/plain/);
    expect(await res.text()).toMatch(/Too many sign-up attempts/);
  });

  it('counts per address: another address is not affected', async () => {
    for (let i = 0; i < 11; i++) await ask('203.0.113.7');
    expect((await ask('203.0.113.8')).status).toBe(204);
  });

  it('a blocked address that stops is let in again after at most two windows (blocked tries count too)', async () => {
    for (let i = 0; i < 11; i++) await ask('203.0.113.7');
    expect((await ask('203.0.113.7')).status).toBe(429);
    now += 30 * 60_000;
    expect((await ask('203.0.113.7')).status).toBe(204);
  });

  it('IPv6 addresses of one /64 share a bucket', async () => {
    for (let i = 0; i < 10; i++) await ask(`2001:db8:1:2::${i + 1}`);
    expect((await ask('2001:db8:1:2:ffff::1')).status).toBe(429);
    expect((await ask('2001:db8:1:3::1')).status).toBe(204);
  });

  it('SIGNUP_THROTTLE_LIMIT / _WINDOW_MIN are read from the environment', async () => {
    const env = { SIGNUP_THROTTLE_LIMIT: '2', SIGNUP_THROTTLE_WINDOW_MIN: '1' };
    expect((await ask('198.51.100.1', env)).status).toBe(204);
    expect((await ask('198.51.100.1', env)).status).toBe(204);
    const res = await ask('198.51.100.1', env);
    expect(res.status).toBe(429);
    expect(Number(res.headers.get('Retry-After'))).toBeLessThanOrEqual(60);
  });

  it('SIGNUP_THROTTLE_LIMIT=0 turns it off', async () => {
    for (let i = 0; i < 30; i++) expect((await ask('198.51.100.2', { SIGNUP_THROTTLE_LIMIT: '0' })).status).toBe(204);
  });

  it('refuses a call without the client header instead of sharing one bucket', async () => {
    expect((await ask(null)).status).toBe(400);
    expect((await ask('not-an-ip')).status).toBe(400);
  });

  it('ignores a forged X-Forwarded-For: only the proxy-set header counts', async () => {
    const hit = (xff: string) =>
      app.request('/internal/signup-gate', { headers: { 'X-Signup-Client': '203.0.113.9', 'X-Forwarded-For': xff } });
    for (let i = 0; i < 10; i++) await hit(`10.0.0.${i}`);
    expect((await hit('10.9.9.9')).status).toBe(429);
  });

  it('is not part of the public /api surface (no /api/internal route)', async () => {
    expect((await app.request('/api/internal/signup-gate', { headers: { 'X-Signup-Client': '203.0.113.7' } })).status).toBe(404);
  });
});

describe('signupThrottleSettings', () => {
  it('defaults to 10 per 15 minutes and ignores unusable values', () => {
    expect(signupThrottleSettings({})).toEqual({ limit: 10, windowMin: 15 });
    expect(signupThrottleSettings({ SIGNUP_THROTTLE_LIMIT: 'abc', SIGNUP_THROTTLE_WINDOW_MIN: '0' })).toEqual({ limit: 10, windowMin: 15 });
    expect(signupThrottleSettings({ SIGNUP_THROTTLE_LIMIT: '5', SIGNUP_THROTTLE_WINDOW_MIN: '60' })).toEqual({ limit: 5, windowMin: 60 });
  });
});
