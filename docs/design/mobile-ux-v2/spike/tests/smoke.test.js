// The same jsdom test for every candidate: mount the spike app, delete a row, undo it, reorder, type.
import { describe, it, expect, beforeEach } from 'vitest';

const cand = process.env.CAND;
const loaders = {
  vanilla: () => import('../vanilla/main.js'),
  preact: () => import('../preact/main.jsx'),
  lit: () => import('../lit/main.js'),
  svelte: () => import('../svelte/main.js'),
  solid: () => import('../solid/main.jsx'),
};
const tick = () => new Promise((r) => setTimeout(r, 30));
const q = (k, r) => document.querySelector(`[data-key="${k}"] [data-role="${r}"]`);

describe(cand, () => {
  beforeEach(async () => {
    document.body.innerHTML = '<div id="app"></div>';
    window.PerformanceObserver = window.PerformanceObserver || class { observe() {} };
  });
  it('mounts 200 rows, moves, deletes, undoes and edits a name', async () => {
    await loaders[cand]();
    await tick();
    expect(document.querySelectorAll('[data-key]').length).toBe(200);
    q('a3', 'more').click(); await tick();
    expect(q('a3', 'more').getAttribute('aria-expanded')).toBe('true');
    q('a3', 'down').click(); await tick();
    const keys = () => [...document.querySelectorAll('[data-key]')].map((e) => e.getAttribute('data-key'));
    expect(keys().indexOf('a3')).toBe(4);
    q('a3', 'delete').click(); await tick();
    expect(document.querySelectorAll('[data-key]').length).toBe(199);
    document.querySelector('[data-role="undo"]').click(); await tick();
    expect(document.querySelectorAll('[data-key]').length).toBe(200);
    const input = q('a7', 'name');
    input.value = 'Edited'; input.dispatchEvent(new Event('input', { bubbles: true })); await tick();
    expect(document.querySelector('.status').textContent).toBe('Saving');
  });
});
