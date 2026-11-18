// D-12 (WP-05): the dashboard has ONE live region, a status line apart from the list. The trips grid is not live: with
// aria-live on it a screen reader read every card of the list as an announcement when the trips loaded.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const html = readFileSync(resolve(__dirname, '../dashboard.html'), 'utf8');
const doc = new DOMParser().parseFromString(html, 'text/html');

describe('dashboard live regions', () => {
  it('the trips grid is not a live region', () => {
    const grid = doc.getElementById('trips-grid')!;
    expect(grid).not.toBeNull();
    expect(grid.hasAttribute('aria-live')).toBe(false);
    expect(grid.hasAttribute('role')).toBe(false);
    expect(grid.querySelector('[aria-live], [role="status"], [role="alert"]')).toBeNull();
  });

  it('a separate status region exists, outside the grid, and is the only aria-live of the trips area', () => {
    const status = doc.getElementById('trips-status')!;
    expect(status).not.toBeNull();
    expect(status.getAttribute('role')).toBe('status');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(doc.getElementById('trips-grid')!.contains(status)).toBe(false);
    expect(status.textContent?.trim()).toBe(''); // starts empty: nothing is announced until the list changes
    expect([...doc.querySelectorAll('[aria-live]')].map((e) => e.id)).toEqual(['trips-status']);
  });
});
