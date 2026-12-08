// @vitest-environment jsdom
// First-run walkthrough (docs/design/ux-redesign-v4/03-new-user-walkthrough-2026-12-08.md, findings 3, 7, 8, 9).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { mountLanguageSwitch } from '@/i18n/languageSwitch';
import { mountThemeSwitch } from '@/modules/themeSwitch';
import { dateShortcuts } from '@/modules/dateShortcuts';
import { renderEmptyState } from '@/pages/tripCards';
import { en } from '@/i18n/catalog/en/site';

const html = (name: string): string => readFileSync(resolve(__dirname, '..', name), 'utf8');

afterEach(() => { document.body.innerHTML = ''; });

describe('landing copy (9)', () => {
  it('the tagline does not repeat the heading', () => {
    expect(en['landing.tagline']).not.toMatch(/plan your next trip/i);
  });
});

describe('empty state (8)', () => {
  it('has one create action and no dashed placeholder box', () => {
    const grid = document.createElement('div');
    document.body.append(grid);
    renderEmptyState(grid, () => {});
    expect(grid.querySelectorAll('button')).toHaveLength(1);
    expect(grid.querySelector('.trips-state-mark')).toBeNull();
  });
});

describe('create-trip dialog (3)', () => {
  const dash = html('dashboard.html');
  it('asks the name first, before dates, and the AI is a quiet link after the fields', () => {
    const name = dash.indexOf('id="trip-name"');
    expect(name).toBeGreaterThan(0);
    expect(dash.indexOf('id="trip-start"')).toBeGreaterThan(name);
    expect(dash.indexOf('id="plan-with-ai-btn"')).toBeGreaterThan(dash.indexOf('id="trip-description"'));
    expect(dash).not.toContain('class="ai-entry"');
    expect(dash).toMatch(/id="plan-with-ai-btn" class="btn btn-link"/);
  });

  it('folds the date fields under "Pick dates" and keeps every date capability', () => {
    document.body.innerHTML = '<input id="s" type="date"><input id="e" type="date"><div id="trip-date-fields"></div>';
    const start = document.getElementById('s') as HTMLInputElement;
    const end = document.getElementById('e') as HTMLInputElement;
    const panel = document.getElementById('trip-date-fields') as HTMLElement;
    panel.hidden = true;
    const root = dateShortcuts({ start, end, panel, now: () => new Date(2026, 11, 8) });
    document.body.append(root);
    const more = root.querySelector<HTMLElement>('.qd-more')!;
    expect(more.hidden).toBe(true);
    const buttons = [...root.querySelectorAll('button')].map((b) => b.textContent);
    expect(buttons).toEqual(expect.arrayContaining(['3 days', '1 week', '2 weeks', 'Pick dates', 'Today', 'Next Monday', 'Next month']));
    // A length choice fills the fields and says the dates in words.
    [...root.querySelectorAll('button')].find((b) => b.textContent === '3 days')!.click();
    expect(start.value).toBe('2026-12-08');
    expect(end.value).toBe('2026-12-10');
    expect(root.querySelector('.qd-summary')?.textContent).toMatch(/^Dates set:/);
    // Pick dates opens the start shortcuts, the typed days and the native fields together.
    const pick = [...root.querySelectorAll('button')].find((b) => b.textContent === 'Pick dates')!;
    pick.click();
    expect(more.hidden).toBe(false);
    expect(panel.hidden).toBe(false);
    expect(pick.getAttribute('aria-expanded')).toBe('true');
    expect(root.querySelector('input[name="quick-days"]')).not.toBeNull();
  });

  it('opens the folded fields when a date error needs to be seen', () => {
    document.body.innerHTML = '<input id="s" type="date"><input id="e" type="date"><div id="p" hidden></div>';
    const panel = document.getElementById('p') as HTMLElement;
    const root = dateShortcuts({ start: document.getElementById('s') as HTMLInputElement, end: document.getElementById('e') as HTMLInputElement, panel });
    document.body.append(root);
    root.dispatchEvent(new Event('qd-open'));
    expect(panel.hidden).toBe(false);
  });
});

describe('language and theme live in the profile (7)', () => {
  it('a compact footer gets no selects; the public footer keeps them', () => {
    document.body.innerHTML = '<footer class="site-footer" data-compact><a href="privacy.html">Privacy</a></footer>';
    expect(mountLanguageSwitch(document, { enabled: true })).toBeNull();
    expect(mountThemeSwitch(document)).toBeNull();
    expect(document.querySelector('.site-footer select')).toBeNull();
    document.body.innerHTML = '<footer class="site-footer"><a href="privacy.html">Privacy</a></footer>';
    expect(mountLanguageSwitch(document, { enabled: true })).not.toBeNull();
    expect(mountThemeSwitch(document)).not.toBeNull();
  });

  it('account pages are compact; the profile still has both slots; public pages keep the full footer', () => {
    for (const page of ['dashboard.html', 'trip-edit.html', 'profile.html']) expect(html(page)).toContain('<footer class="site-footer" data-compact>');
    expect(html('profile.html')).toContain('data-language-slot');
    expect(html('profile.html')).toContain('data-theme-slot');
    for (const page of ['index.html', 'recover.html', 'privacy.html']) expect(html(page)).not.toContain('data-compact');
  });
});
