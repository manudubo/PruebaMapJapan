// PERF-01 (search): <search-bar> ships only its field; the search code (searchPanel.ts, the index, the
// results styles) is a separate chunk that loads on the first interaction. These checks pin that
// contract; the size win itself is measured by tests/bundle-budget.test.ts on a real build.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

type Bar = HTMLElement & { activate(): Promise<void> };

const SRC = path.resolve(__dirname, '../src/components/SearchBar.ts');

afterEach(() => {
  document.body.innerHTML = '';
});

async function mount(): Promise<Bar> {
  await import('@/components/SearchBar');
  const bar = document.createElement('search-bar') as Bar;
  document.body.appendChild(bar);
  return bar;
}

describe('<search-bar> lazy loading', () => {
  it('never imports the search code statically (a type import is erased)', () => {
    const src = fs.readFileSync(SRC, 'utf8');
    const staticImports = [...src.matchAll(/^import\s+(?!type\b)[^;]*from\s+'([^']+)'/gm)].map((m) => m[1]);
    expect(staticImports.filter((m) => /searchPanel|searchPanelStyles|modules\/search$|userSearchIndex|data\/itinerary/.test(m!))).toEqual([]);
    expect(src).toMatch(/import\('\.\/searchPanel'\)/);
  });

  it('renders a labelled field immediately, with nothing painted and only the base styles', async () => {
    const bar = await mount();
    const root = bar.shadowRoot!;
    const input = root.querySelector<HTMLInputElement>('.search-input')!;
    expect(input.getAttribute('aria-label')).toBeTruthy();
    expect(root.querySelectorAll('style')).toHaveLength(1);
    expect(root.querySelector('.search-results')!.children).toHaveLength(0);
    expect(root.querySelector('.search-container')!.classList.contains('expanded')).toBe(false);
  });

  it('the first focus expands the field and loads the search, which paints the suggestions', async () => {
    const bar = await mount();
    const root = bar.shadowRoot!;
    root.querySelector('.search-input')!.dispatchEvent(new Event('focus'));
    expect(root.querySelector('.search-container')!.classList.contains('expanded')).toBe(true);
    await bar.activate();
    expect(root.querySelectorAll('style')).toHaveLength(2);
    expect(root.querySelector('.search-dropdown')!.classList.contains('open')).toBe(true);
    expect(root.querySelector('.section-header')?.textContent).toBe('Cities');
    expect(root.querySelectorAll('[role="option"]').length).toBeGreaterThan(0);
  });

  it('Cmd/Ctrl + K focuses the field before the search is loaded, and that wakes it', async () => {
    const bar = await mount();
    const root = bar.shadowRoot!;
    const ev = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, cancelable: true, bubbles: true });
    document.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(root.activeElement).toBe(root.querySelector('.search-input'));
    await bar.activate();
    expect(root.querySelector('.search-dropdown')!.classList.contains('open')).toBe(true);
  });

  it('Escape folds the field back to its icon', async () => {
    const bar = await mount();
    const root = bar.shadowRoot!;
    const input = root.querySelector<HTMLInputElement>('.search-input')!;
    input.dispatchEvent(new Event('focus'));
    await bar.activate();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(root.querySelector('.search-container')!.classList.contains('expanded')).toBe(false);
    expect(root.querySelector('.search-dropdown')!.classList.contains('open')).toBe(false);
  });
});
