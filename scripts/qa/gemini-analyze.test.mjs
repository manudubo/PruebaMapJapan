import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { callGemini, parseGeminiJson, updateChangelog } from './gemini-analyze.mjs';

test('parseGeminiJson parses plain JSON and strips markdown fences', () => {
  const plain = parseGeminiJson('{"scores":{"overall":90},"bugs":[]}');
  assert.equal(plain.scores.overall, 90);

  const fenced = parseGeminiJson('```json\n{"scores":{"overall":85},"bugs":[]}\n```');
  assert.equal(fenced.scores.overall, 85);

  assert.throws(() => parseGeminiJson(''), /Empty JSON response/);
  assert.throws(() => parseGeminiJson('{not-valid-json'), /Invalid JSON/);
  assert.throws(() => parseGeminiJson('[1, 2, 3]'), /must be an object/);
});

test('callGemini retries on 429 and 503 then succeeds', async () => {
  let calls = 0;
  const mockFetch = async () => {
    calls++;
    if (calls === 1) {
      return { ok: false, status: 429, text: async () => 'rate limited' };
    }
    if (calls === 2) {
      return { ok: false, status: 503, text: async () => 'overloaded' };
    }
    return {
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: '{"scores":{"overall":88},"bugs":[]}' }] } }],
        usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20, totalTokenCount: 120 },
      }),
    };
  };

  const result = await callGemini({
    apiKey: 'test-key',
    parts: [{ text: 'hello' }],
    fetchImpl: mockFetch,
    maxAttempts: 3,
    baseDelayMs: 1,
  });

  assert.equal(calls, 3);
  assert.equal(result.scores.overall, 88);
});

test('callGemini does not retry on 404 and fails after maxAttempts on 503', async () => {
  let calls404 = 0;
  await assert.rejects(
    () =>
      callGemini({
        apiKey: 'test-key',
        parts: [{ text: 'hello' }],
        fetchImpl: async () => {
          calls404++;
          return { ok: false, status: 404, text: async () => 'not found' };
        },
        maxAttempts: 3,
        baseDelayMs: 1,
      }),
    /HTTP 404/
  );
  assert.equal(calls404, 1);

  let calls503 = 0;
  await assert.rejects(
    () =>
      callGemini({
        apiKey: 'test-key',
        parts: [{ text: 'hello' }],
        fetchImpl: async () => {
          calls503++;
          return { ok: false, status: 503, text: async () => 'down' };
        },
        maxAttempts: 3,
        baseDelayMs: 1,
      }),
    /HTTP 503/
  );
  assert.equal(calls503, 3);
});

test('updateChangelog creates and updates rows idempotently by date', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-changelog-'));
  const changelogPath = path.join(tmpDir, 'CHANGELOG.md');

  updateChangelog(changelogPath, { scores: { overall: 80, ux: 82, ui: 85, functional: 74 }, bugs: [{}] }, '2026-12-02');
  updateChangelog(changelogPath, { scores: { overall: 86, ux: 88, ui: 90, functional: 80 }, bugs: [] }, '2026-12-02');

  const content = fs.readFileSync(changelogPath, 'utf8');
  const matches = content.match(/\| 2026-12-02 \|/g) || [];
  assert.equal(matches.length, 1);
  assert.match(content, /\| 2026-12-02 \| 86\/100 \|/);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});
