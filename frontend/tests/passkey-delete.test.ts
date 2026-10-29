import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DELETE_MARKER_KEY,
  deleteDecision,
  deleteOutcome,
  rememberDelete,
  takeDeleteMarker,
} from '@/modules/passkeyDelete';

function memory() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
  };
}

describe('deleteDecision (ID-D05, page side)', () => {
  it('allows a delete only when another passkey remains in the FRESH list', () => {
    expect(deleteDecision(['a', 'b'], 'a')).toBe('ok');
    expect(deleteDecision(['a'], 'a')).toBe('last');
  });
  it('a credential that is no longer listed is "gone", never deleted again', () => {
    expect(deleteDecision(['b'], 'a')).toBe('gone');
    expect(deleteDecision([], 'a')).toBe('gone');
  });
});

describe('delete marker', () => {
  it('is read once and holds only a credential id', () => {
    const st = memory();
    rememberDelete('cred-1', st);
    expect(st.map.get(DELETE_MARKER_KEY)).toBe('cred-1');
    expect(takeDeleteMarker(st)).toBe('cred-1');
    expect(takeDeleteMarker(st)).toBeNull();
  });
  it('survives a storage that throws', () => {
    const bad = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); }, removeItem: () => { throw new Error('x'); } };
    expect(() => rememberDelete('c', bad)).not.toThrow();
    expect(takeDeleteMarker(bad)).toBeNull();
    expect(takeDeleteMarker(null)).toBeNull();
  });
  it('after the round trip: still listed = refused, gone = removed, no marker = nothing to say', () => {
    expect(deleteOutcome('c', ['c', 'd'])).toBe('refused');
    expect(deleteOutcome('c', ['d'])).toBe('removed');
    expect(deleteOutcome(null, ['c'])).toBe('none');
  });
});

describe('profile wiring (source pins)', () => {
  const src = readFileSync(resolve(__dirname, '../src/pages/profile.ts'), 'utf8');
  it('re-reads the passkey list before sending the delete action, and fails closed', () => {
    const confirm = src.slice(src.indexOf("freshConfirm.textContent = t('profile.passkeys.checking')"));
    expect(confirm.indexOf('fetchPasskeys()')).toBeGreaterThan(-1);
    expect(confirm.indexOf('fetchPasskeys()')).toBeLessThan(confirm.indexOf('delete_credential:'));
    expect(confirm).toContain('deleteCheckFailedMessage()');
  });
  it('the only delete_credential action goes through that check', () => {
    expect(src.match(/delete_credential:/g)).toHaveLength(1);
  });
});
