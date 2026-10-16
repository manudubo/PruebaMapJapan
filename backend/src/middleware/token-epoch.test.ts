import { describe, it, expect } from 'vitest';
import { isTokenRevoked } from './user';

// RI-01: the comparison is on whole seconds of the epoch; no epoch never revokes.
describe('isTokenRevoked', () => {
  const epoch = new Date('2026-10-16T10:00:00.900Z'); // 10:00:00 + 900 ms
  const sec = Math.floor(epoch.getTime() / 1000);

  it('no epoch: nothing is revoked, whatever the token carries', () => {
    expect(isTokenRevoked(1, null)).toBe(false);
    expect(isTokenRevoked(undefined, undefined)).toBe(false);
  });

  it('refuses a token issued in an earlier second, accepts the same second and later', () => {
    expect(isTokenRevoked(sec - 1, epoch)).toBe(true);
    expect(isTokenRevoked(sec, epoch)).toBe(false); // the epoch's own second (floor): not "before"
    expect(isTokenRevoked(sec + 1, epoch)).toBe(false);
  });

  it('an epoch on an exact second behaves the same', () => {
    const exact = new Date(sec * 1000);
    expect(isTokenRevoked(sec - 1, exact)).toBe(true);
    expect(isTokenRevoked(sec, exact)).toBe(false);
  });

  it('a token that cannot prove its age is refused once an epoch exists', () => {
    for (const iat of [undefined, null, 'x', Number.NaN, Number.POSITIVE_INFINITY, {}]) expect(isTokenRevoked(iat, epoch)).toBe(true);
  });
});
