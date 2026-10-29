import { describe, expect, it } from 'vitest';
import { renderAccountConflict, renderLoadError } from '@/pages/tripCards';

// F1: a 409 email_conflict is not a connection problem, and no retry can fix it.
describe('renderAccountConflict', () => {
  it('says the address belongs to another sign-in, offers no retry, and is announced', () => {
    const grid = document.createElement('div');
    grid.setAttribute('aria-busy', 'true');
    renderAccountConflict(grid);
    const box = grid.querySelector('#trips-conflict')!;
    expect(box.getAttribute('role')).toBe('alert');
    expect(box.textContent).toContain('already has an account');
    expect(box.textContent).toContain('Contact');
    expect(box.textContent).not.toContain('connection');
    expect(grid.querySelector('button')).toBeNull();
    expect(grid.hasAttribute('aria-busy')).toBe(false);
  });
  it('the ordinary load error still offers a retry', () => {
    const grid = document.createElement('div');
    renderLoadError(grid, () => {});
    expect(grid.querySelector('#trips-retry-btn')).not.toBeNull();
  });
});
