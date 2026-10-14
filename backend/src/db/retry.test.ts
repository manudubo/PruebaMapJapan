import { describe, it, expect, vi, afterEach } from 'vitest';
import { MAX_ATTEMPTS, isRetryableConcurrencyError, withConcurrencyRetry } from './retry';

const pgError = (code: string) => new Error('Failed query', { cause: Object.assign(new Error('x'), { code }) });

afterEach(() => vi.restoreAllMocks());

describe('isRetryableConcurrencyError', () => {
  it.each([
    ['40P01', true],
    ['40001', true],
    ['23503', false],
    ['23505', false],
    ['57P01', false],
  ])('SQLSTATE %s → %s (also through a Drizzle cause wrapper)', (code, expected) => {
    expect(isRetryableConcurrencyError(pgError(code))).toBe(expected);
    expect(isRetryableConcurrencyError({ code })).toBe(expected);
  });

  it('is false for errors without a SQLSTATE', () => {
    expect(isRetryableConcurrencyError(new Error('boom'))).toBe(false);
    expect(isRetryableConcurrencyError(undefined)).toBe(false);
  });
});

describe('withConcurrencyRetry', () => {
  it('returns the first result without retrying', async () => {
    const fn = vi.fn().mockResolvedValue('ok');
    await expect(withConcurrencyRetry('t', fn)).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('retries a deadlock and returns the later success', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fn = vi.fn().mockRejectedValueOnce(pgError('40P01')).mockResolvedValue('ok');
    await expect(withConcurrencyRetry('t', fn)).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('gives up after MAX_ATTEMPTS and rethrows the last error', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const err = pgError('40001');
    const fn = vi.fn().mockRejectedValue(err);
    await expect(withConcurrencyRetry('t', fn)).rejects.toBe(err);
    expect(fn).toHaveBeenCalledTimes(MAX_ATTEMPTS);
  });

  it('never retries other errors', async () => {
    const err = pgError('23505');
    const fn = vi.fn().mockRejectedValue(err);
    await expect(withConcurrencyRetry('t', fn)).rejects.toBe(err);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
