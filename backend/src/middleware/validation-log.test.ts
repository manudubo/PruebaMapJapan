import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';

// A 422 used to leave "POST /api/trips 422 in 2 ms" in the access log with no
// reason. The log line now says which fields failed and why, and never the values.
vi.mock('../middleware/auth', () => import('../test-utils/fake-auth'));

import { closeDbPools } from '../db';
import { call } from '../test-utils/app';
import { closeTestPool, insertUser, resetDb } from '../test-utils/db';
import { __setLogSinkForTests, setMinLogLevel } from '../observability/logger';
import { toLoggedIssues } from './request-context';
import { zValidator } from '../validation/validator';
import { Hono } from 'hono';
import { z } from 'zod';
import { requestContext } from './request-context';

let lines: string[] = [];
let restore: () => void = () => {};
beforeEach(async () => {
  await resetDb();
  await insertUser({ keycloak_id: 'owner', email: 'owner@example.com', name: 'owner' });
  lines = [];
  setMinLogLevel('info'); // the access log is info; the suite default is warn
  restore = __setLogSinkForTests((_level, line) => { lines.push(line); });
});
afterEach(() => { restore(); setMinLogLevel('warn'); });
afterAll(async () => {
  await closeDbPools();
  await closeTestPool();
});

const accessLines = (): Array<Record<string, unknown>> =>
  lines.map((l) => JSON.parse(l) as Record<string, unknown>).filter((l) => l['event'] === 'http.request');

describe('validation 422 access log', () => {
  it('logs path and message of each failing field', async () => {
    const res = await call('POST', '/api/trips', {
      sub: 'owner',
      body: { name: 'Japan', start_date: '20260-10-13', end_date: '2026-10-01' },
    });
    expect(res.status).toBe(422);
    const line = accessLines().find((l) => l['status'] === 422)!;
    expect(line['route']).toBe('/api/trips');
    expect(line['validation_issues']).toContainEqual({ path: 'start_date', message: 'Invalid date' });
  });

  it('reports the date-order issue on end_date', async () => {
    await call('POST', '/api/trips', {
      sub: 'owner',
      body: { name: 'Japan', start_date: '2026-10-02', end_date: '2026-10-01' },
    });
    const line = accessLines().find((l) => l['status'] === 422)!;
    expect(line['validation_issues']).toEqual([
      { path: 'end_date', message: 'end_date must be on or after start_date' },
    ]);
  });

  it('never prints a request value, however it looks', async () => {
    const secret = 'S3cr3t-VALUE-9f2c';
    const evil = `<script>alert('${secret}')</script>`;
    const long = 'L'.repeat(5000);
    await call('POST', '/api/trips', {
      sub: 'owner',
      body: {
        name: long,
        description: `a\u0000${evil}`,
        start_date: `bob@example.com ${secret}`,
        end_date: `eyJhbGciOi.${secret}.abcdefgh`,
        cover_image_url: `javascript:${evil}`,
        is_public: secret,
        extra: secret,
      },
    });
    const all = lines.join('\n');
    expect(accessLines().find((l) => l['status'] === 422)).toBeTruthy();
    expect(all).not.toContain(secret);
    expect(all).not.toContain('alert(');
    expect(all).not.toContain('bob@example.com');
    expect(all).not.toContain('LLLLLLLLLL');
    const issues = accessLines().find((l) => l['status'] === 422)!['validation_issues'] as Array<{ path: string; message: string }>;
    expect(issues.length).toBeGreaterThan(0);
    for (const i of issues) expect(Object.keys(i).sort()).toEqual(['message', 'path']);
  });

  it('a successful or non-validation response carries no validation_issues', async () => {
    await call('POST', '/api/trips', { sub: 'owner', body: { name: 'ok' } });
    await call('GET', '/api/trips/999999', { sub: 'owner' });
    for (const l of accessLines()) expect(l).not.toHaveProperty('validation_issues');
  });
});

describe('toLoggedIssues', () => {
  it('caps at 10 issues and 200 chars per string', () => {
    const many = Array.from({ length: 25 }, (_, n) => ({ path: ['items', n], message: 'm'.repeat(500) }));
    const out = toLoggedIssues(many);
    expect(out).toHaveLength(10);
    expect(out[0]!.message).toHaveLength(200);
    expect(out[9]!.path).toBe('items.9');
    expect(toLoggedIssues([{ path: ['p'.repeat(900)], message: 'x' }])[0]!.path).toHaveLength(200);
  });

  it('swaps messages that quote the input for the issue code', () => {
    const out = toLoggedIssues([
      { path: ['kind'], message: "Invalid enum value. Expected 'a' | 'b', received 'SECRET'", code: 'invalid_enum_value' },
      { path: [], message: "Unrecognized key(s) in object: 'SECRET'", code: 'unrecognized_keys' },
      { path: ['n'], message: 'Required', code: 'invalid_type' },
    ]);
    expect(JSON.stringify(out)).not.toContain('SECRET');
    expect(out.map((i) => i.message)).toEqual(['invalid_enum_value', 'unrecognized_keys', 'Required']);
  });

  it('is wired through the real validator on a strict-enum body', async () => {
    const app = new Hono();
    app.use('*', requestContext);
    app.post('/x', zValidator('json', z.object({ kind: z.enum(['a', 'b']) }).strict()), (c) => c.json({ ok: true }));
    const res = await app.request('/x', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'SECRET-ENUM', SECRET_KEY: 1 }),
    });
    expect(res.status).toBe(422);
    expect(lines.join('\n')).not.toContain('SECRET');
    expect(accessLines()[0]!['validation_issues']).toBeTruthy();
  });
});
