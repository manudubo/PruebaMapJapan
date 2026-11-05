/**
 * Planned-versus-actual by category, as a square-bar chart plus the same numbers as a real table
 * (BUDGET-01, docs/design/BUDGET-CURRENCY.md section 7).
 *
 * Not colour-only: every bar carries a text label with its kind ("Planned" / "Actual") and its amount; a
 * category is told apart by its name and by a fill PATTERN (solid, diagonal, dots, cross, stripes), all drawn in
 * one theme colour; planned bars are dashed-outline and lighter, actual bars are solid. Bars are plain <rect>
 * with no rx / ry (square corners, owner rule). The table below holds every figure for screen readers and for
 * anyone who prefers numbers. Floating point is used here only for bar lengths.
 */

import { lazyMessages, t as tr } from '@/i18n';
import { formatMoney, formatPermille, sharesPermille } from '@/modules/money';
import { standing, type BudgetSummary, type Category } from '@/modules/budgetSummary';
import { h } from './h';

const SVG_NS = 'http://www.w3.org/2000/svg';

export const CATEGORY_LABEL: Readonly<Record<Category, string>> = lazyMessages<Category>({
  lodging: 'editor.budget.cat.lodging',
  transport: 'editor.budget.cat.transport',
  food: 'editor.budget.cat.food',
  leisure: 'editor.budget.cat.leisure',
  other: 'editor.budget.cat.other',
});

/** Pattern per category (kept in step with the legend swatch). */
export const CATEGORY_PATTERN: Record<Category, string> = {
  lodging: 'solid',
  transport: 'diagonal',
  food: 'dots',
  leisure: 'cross',
  other: 'stripes',
};

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, ...children: Node[]): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  el.append(...children);
  return el;
}

/** The <defs> with one pattern per category; ids are prefixed so two charts on a page never clash. */
function patternDefs(prefix: string): SVGSVGElement {
  const bg = () => svg('rect', { width: 8, height: 8, fill: 'currentColor', 'fill-opacity': 0.14 });
  const line = (d: string) => svg('path', { d, stroke: 'currentColor', 'stroke-width': 1.6, fill: 'none' });
  const dot = (x: number, y: number) => svg('rect', { x, y, width: 2, height: 2, fill: 'currentColor' });
  const defs = svg('defs');
  const make = (name: string, ...parts: Node[]) =>
    defs.append(svg('pattern', { id: `${prefix}-${name}`, width: 8, height: 8, patternUnits: 'userSpaceOnUse' }, ...parts));
  make('solid', svg('rect', { width: 8, height: 8, fill: 'currentColor' }));
  make('diagonal', bg(), line('M-2 2 L2 -2 M0 8 L8 0 M6 10 L10 6'));
  make('dots', bg(), dot(1, 1), dot(5, 5));
  make('cross', bg(), line('M0 0 L8 8 M8 0 L0 8'));
  make('stripes', bg(), svg('rect', { y: 2, width: 8, height: 2, fill: 'currentColor' }), svg('rect', { y: 6, width: 8, height: 2, fill: 'currentColor' }));
  const root = svg('svg', { width: 0, height: 0, class: 'bd-defs', 'aria-hidden': 'true', focusable: 'false' }, defs);
  return root;
}

function bar(prefix: string, category: Category, kind: 'planned' | 'actual', fraction: number, label: string): SVGSVGElement {
  // A non-zero amount is always at least a sliver wide, so it is never mistaken for zero.
  const pct = fraction <= 0 ? 0 : Math.max(1, Math.min(100, fraction * 100));
  const root = svg('svg', { class: `bd-bar bd-bar--${kind}`, role: 'img', 'aria-label': label, width: '100%', height: 16, preserveAspectRatio: 'none' });
  root.append(svg('line', { x1: 0, y1: 0, x2: 0, y2: 16, class: 'bd-axis' }));
  if (pct > 0) {
    root.append(svg('rect', { x: 0, y: 1, width: `${pct}%`, height: 14, fill: `url(#${prefix}-${CATEGORY_PATTERN[category]})`, class: 'bd-rect' }));
  }
  return root;
}

function legendSwatch(prefix: string, category: Category): SVGSVGElement {
  const root = svg('svg', { class: 'bd-swatch', width: 16, height: 16, viewBox: '0 0 16 16', 'aria-hidden': 'true', focusable: 'false' });
  root.append(svg('rect', { x: 0.5, y: 0.5, width: 15, height: 15, fill: `url(#${prefix}-${CATEGORY_PATTERN[category]})`, class: 'bd-rect' }));
  return root;
}

export interface BudgetChartOptions {
  locale: string;
  /** Unique per chart instance on the page. */
  idPrefix?: string;
}

export function differenceText(difference: bigint, base: string, locale: string): string {
  const s = standing(difference);
  if (s === 'on') return tr('editor.budget.onBudget');
  const amount = formatMoney(difference < 0n ? -difference : difference, base, locale);
  return tr(s === 'over' ? 'editor.budget.over' : 'editor.budget.under', { amount });
}

export function buildBudgetChart(summary: BudgetSummary, opts: BudgetChartOptions): HTMLElement {
  const { locale } = opts;
  const prefix = opts.idPrefix ?? 'bd';
  const base = summary.base;
  let max = 0n;
  for (const c of summary.byCategory) {
    if (c.planned > max) max = c.planned;
    if (c.actual > max) max = c.actual;
  }
  const fractionOf = (v: bigint): number => (max === 0n ? 0 : Number(v) / Number(max));

  const rows = summary.byCategory.map((c) => {
    const name = CATEGORY_LABEL[c.category];
    const line = (kind: 'planned' | 'actual', value: bigint) => {
      const kindName = tr(kind === 'planned' ? 'editor.budget.kind.planned' : 'editor.budget.kind.actual');
      const text = formatMoney(value, base, locale);
      return h('div', { class: 'bd-line' },
        h('span', { class: 'bd-kind', text: kindName }),
        bar(prefix, c.category, kind, fractionOf(value), tr('editor.budget.barLabel', { name, kind: kindName.toLowerCase(), amount: text })),
        h('span', { class: 'bd-val', text }),
      );
    };
    return h('li', { class: 'bd-row' },
      h('div', { class: 'bd-cat' }, legendSwatch(prefix, c.category), h('span', { text: name })),
      line('planned', c.planned),
      line('actual', c.actual),
    );
  });

  return h('figure', { class: 'bd-chart', id: 'budget-chart' },
    h('figcaption', { class: 'bd-caption', text: tr('editor.budget.caption', { base }) }),
    patternDefs(prefix),
    h('ul', { class: 'bd-rows' }, ...rows),
    h('p', { class: 'form-hint', text: tr('editor.budget.patternHint') }),
  );
}

/** The chart's numbers as a table: category, planned, actual, difference in words, share of actual. */
export function buildBudgetTable(summary: BudgetSummary, opts: { locale: string }): HTMLTableElement {
  const { locale } = opts;
  const base = summary.base;
  const shares = sharesPermille(summary.byCategory.map((c) => c.actual));
  const money = (v: bigint) => formatMoney(v, base, locale);

  const labels = [tr('editor.budget.thCategory'), tr('editor.budget.kind.planned'), tr('editor.budget.kind.actual'), tr('editor.budget.thDifference'), tr('editor.budget.thShare')];
  const head = h('thead', {}, h('tr', {}, ...labels.map((label) => h('th', { scope: 'col', text: label }))));
  // Under 480px each row stacks and every cell shows its column name (data-label, CSS).
  const cell = (i: number, text: string) => h('td', { text, attrs: { 'data-label': labels[i] } });
  const body = h('tbody', {}, ...summary.byCategory.map((c, i) =>
    h('tr', {},
      h('th', { scope: 'row', text: CATEGORY_LABEL[c.category] }),
      cell(1, money(c.planned)),
      cell(2, money(c.actual)),
      cell(3, c.planned === 0n && c.actual === 0n ? '-' : differenceText(c.actual - c.planned, base, locale)),
      cell(4, summary.actual === 0n ? '-' : formatPermille(shares[i]!, locale)),
    )));
  const foot = h('tfoot', {}, h('tr', {},
    h('th', { scope: 'row', text: tr('editor.budget.total') }),
    cell(1, money(summary.planned)),
    cell(2, money(summary.actual)),
    cell(3, differenceText(summary.difference, base, locale)),
    cell(4, summary.actual === 0n ? '-' : formatPermille(1000, locale)),
  ));
  return h('table', { class: 'bd-table', id: 'budget-table' },
    h('caption', { class: 'sr-only', text: tr('editor.budget.tableCaption', { base }) }),
    head, body, foot,
  );
}
