// @vitest-environment jsdom
// WP-06: the search field and the planner fields declare what the on-screen keyboard should offer, and the open
// search never leaves the keyboard focus on a control that is no longer shown (WCAG 2.2 SC 2.4.11, P6).
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { closeAiPlanner, openAiPlanner } from '../src/pages/aiPlanner';

type Bar = HTMLElement & { activate(): Promise<void> };

afterEach(() => {
  closeAiPlanner();
  document.body.innerHTML = '';
});

async function mount(): Promise<{ bar: Bar; root: ShadowRoot; input: HTMLInputElement; container: HTMLElement }> {
  await import('@/components/SearchBar');
  const bar = document.createElement('search-bar') as Bar;
  document.body.appendChild(bar);
  const root = bar.shadowRoot!;
  return { bar, root, input: root.querySelector<HTMLInputElement>('.search-input')!, container: root.querySelector<HTMLElement>('.search-container')! };
}

describe('search field attributes', () => {
  it('is a search field with a search key, no capitalisation or autocorrect', async () => {
    const { input } = await mount();
    expect(input.type).toBe('search');
    expect(input.getAttribute('enterkeyhint')).toBe('search');
    expect(input.getAttribute('inputmode')).toBe('search');
    expect(input.getAttribute('autocapitalize')).toBe('off');
    expect(input.getAttribute('autocomplete')).toBe('off');
    expect(input.getAttribute('spellcheck')).toBe('false');
  });

  it('result rows are at least 44px tall and the hover look is gated', () => {
    const css = fs.readFileSync(path.resolve(__dirname, '../src/components/searchPanelStyles.ts'), 'utf8');
    expect(/\.search-result\s*\{[^}]*min-height:\s*var\(--jp-target,\s*44px\)/.test(css)).toBe(true);
    const ungated = css.replace(/@media \(hover: hover\) \{[\s\S]*?\n\}\n/g, '');
    expect(ungated).not.toMatch(/:hover/);
  });
});

describe('2.4.11 baseline: focus is never left on a hidden search control', () => {
  it('Escape closes the results, folds the field and drops the focus from it', async () => {
    const { bar, root, input, container } = await mount();
    input.focus();
    await bar.activate();
    expect(root.querySelector('.search-dropdown')!.classList.contains('open')).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(root.querySelector('.search-dropdown')!.classList.contains('open')).toBe(false);
    expect(container.classList.contains('expanded')).toBe(false);
    expect(root.activeElement).toBeNull();
  });

  it('moving focus to a control outside the bar closes the results (they never stay open over the next control)', async () => {
    const { bar, root, input } = await mount();
    const next = document.createElement('button');
    document.body.appendChild(next);
    input.focus();
    await bar.activate();
    expect(root.querySelector('.search-dropdown')!.classList.contains('open')).toBe(true);
    next.focus();
    expect(root.querySelector('.search-dropdown')!.classList.contains('open')).toBe(false);
    expect(root.querySelector('.search-container')!.classList.contains('expanded')).toBe(false);
  });

  it('focus moving between the field and a result keeps the results open', async () => {
    const { bar, root, input } = await mount();
    input.focus();
    await bar.activate();
    root.querySelector<HTMLElement>('.search-result')!.focus();
    expect(root.querySelector('.search-dropdown')!.classList.contains('open')).toBe(true);
  });

  it('the close button (phones have no Escape key) folds the sheet and blurs', async () => {
    const { bar, root, input, container } = await mount();
    input.focus();
    await bar.activate();
    const close = root.querySelector<HTMLButtonElement>('.close-btn')!;
    expect(close.getAttribute('aria-label')).toBeTruthy();
    close.click();
    expect(container.classList.contains('expanded')).toBe(false);
    expect(root.activeElement).toBeNull();
  });
});

describe('planner field attributes', () => {
  it('every setup field declares its keyboard', () => {
    openAiPlanner();
    const q = (n: string): HTMLElement => document.querySelector<HTMLElement>(`[name="${n}"]`)!;
    expect(q('ai-provider-secret').getAttribute('enterkeyhint')).toBe('next');
    expect(q('ai-provider-secret').getAttribute('autocapitalize')).toBe('off');
    expect(q('ai-model').getAttribute('enterkeyhint')).toBe('next');
    expect(q('ai-model').getAttribute('autocapitalize')).toBe('off');
    expect(q('ai-prompt').getAttribute('enterkeyhint')).toBe('enter');
    expect(q('ai-start').getAttribute('type')).toBe('date');
    expect(q('ai-start').getAttribute('autocomplete')).toBe('off');
    expect(q('ai-days').getAttribute('inputmode')).toBe('numeric');
    expect(q('ai-days').getAttribute('enterkeyhint')).toBe('done');
  });

  it('the stylesheet sizes textareas by content, keeps the action bar above the safe area and has no 11px literal', () => {
    const css = fs.readFileSync(path.resolve(__dirname, '../src/styles/ai-planner.css'), 'utf8');
    expect(css).toMatch(/field-sizing:\s*content/);
    expect(css).toMatch(/var\(--jp-safe-bottom,\s*0px\)/);
    expect(css).not.toMatch(/font-size:\s*1[01]px/);
  });
});
