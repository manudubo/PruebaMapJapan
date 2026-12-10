import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describeStatus } from '@/pages/trip-edit/status';
import type { QueueSnapshot } from '@/pages/trip-edit/saveQueue';

/** V4-04: the save state is a live region of its own, in words, and nothing from the map hint or the undo bar can leak into it. */
const html = readFileSync(resolve(__dirname, '../trip-edit.html'), 'utf8');
const doc = new DOMParser().parseFromString(html, 'text/html');

const snap = (over: Partial<QueueSnapshot> = {}): QueueSnapshot =>
  ({ status: 'idle', pending: 0, lastSavedAt: null, error: null, issues: [], ...over }) as unknown as QueueSnapshot;

describe('save status words (V4-04)', () => {
  it('says the truth in text for every state, never the old "Changes save automatically"', () => {
    expect(describeStatus(snap({ status: 'saving' })).text).toBe('Saving…');
    expect(describeStatus(snap({ lastSavedAt: 1 })).text).toBe('Saved');
    expect(describeStatus(snap({ status: 'error', error: { kind: 'transient', message: 'x', willRetry: true } })).text).toBe('Not saved. Press Retry.');
    expect(describeStatus(snap({ status: 'offline' })).text).toMatch(/^Offline/);
    expect(describeStatus(snap()).text).not.toMatch(/automatically/i);
  });

  it('carries the time of the last save for the tooltip and the description', () => {
    expect(describeStatus(snap({ lastSavedAt: Date.UTC(2026, 11, 7, 14, 5) })).when).toMatch(/^Last saved at /);
    expect(describeStatus(snap()).when).toBe('Nothing changed yet in this session');
  });
});

describe('live regions of the editor (V4-04)', () => {
  const save = doc.getElementById('save-status')!;

  it('the save state is one polite region that holds only its own text, with no glyph', () => {
    expect(save.getAttribute('role')).toBe('status');
    expect(save.querySelector('.save-dot')).toBeNull();
    expect(save.querySelector('button, input, a')).toBeNull();
    expect(save.contains(doc.getElementById('te-pick-banner'))).toBe(false);
    expect(save.contains(doc.getElementById('te-snackbar'))).toBe(false);
    expect(save.textContent!.trim()).toBe(''); // static skeleton: no untrue text before the trip loads
  });

  it('the last-save description sits outside the live region', () => {
    const when = doc.getElementById('save-when')!;
    expect(save.contains(when)).toBe(false);
    expect(save.getAttribute('aria-describedby')).toBe('save-when');
  });

  it('the hidden map hint and the undo bar are not status regions that wrap buttons', () => {
    const pick = doc.getElementById('te-pick-banner')!;
    const snack = doc.getElementById('te-snackbar')!;
    expect(pick.getAttribute('role')).toBeNull();
    expect(snack.getAttribute('role')).toBeNull();
    expect(doc.getElementById('te-snackbar-msg')!.getAttribute('role')).toBe('status');
    for (const region of doc.querySelectorAll('[role="status"]')) expect(region.querySelector('button')).toBeNull();
  });
});
