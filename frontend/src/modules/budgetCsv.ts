/**
 * CSV export of the trip budget (BUDGET-01, later slice). Built in the browser from the rows the budget step has
 * already loaded: no route, no server copy of the budget, nothing leaves the page except the file the person
 * saves. Owner only because the step itself is (COLLAB-01); the public share never carries these rows.
 *
 * Format, pinned by tests/budget-csv.test.ts:
 *  - UTF-8 with a byte-order mark (Excel opens it as UTF-8 instead of guessing a legacy code page), comma
 *    separated, CRLF line ends, fields quoted per RFC 4180 (only when they contain a comma, a quote or a line
 *    break).
 *  - Numbers are locale-neutral: a dot as the decimal separator, no thousands separator, no currency symbol,
 *    written as exact decimal text from the integer minor units (JPY 1500 -> "1500", USD 1250 -> "12.50"). A
 *    spreadsheet whose language uses a decimal comma may need "Data > From text/CSV" with the comma delimiter
 *    to read them as numbers; the values themselves never change with the person's language.
 *  - Dates are ISO (YYYY-MM-DD). Column titles and the category and type names follow the interface language.
 *  - Block 1: one row per expense, with the converted amount and the exchange rate used. A line in a currency
 *    with no rate has both empty (it is not part of any total, exactly as on screen). The last column names the
 *    transit leg the expense is linked to (empty when it has none); it is the last so the others keep their place.
 *  - Block 2, after a blank row: the totals by category, the same rounded-per-line figures as the page.
 *  - CSV injection: a text cell that starts with = + - @ tab, CR or LF would be run as a formula by a
 *    spreadsheet, so it is prefixed with an apostrophe (the text stays readable, and Excel hides the
 *    apostrophe). Numbers come only from integers formatted here, never from user text, so they are not
 *    neutralised (a negative difference must stay a number).
 */

import { t as tr } from '@/i18n';
import { currencyExponent, minorToDecimalString, RATE_DECIMALS } from './money';
import { summarize, type BudgetExpense, type BudgetRate, type Category, type Kind } from './budgetSummary';

export const CSV_BOM = '﻿';
const EOL = '\r\n';

const FORMULA_START = /^[=+\-@\t\r\n]/;

/** Text that a spreadsheet could run as a formula gets a leading apostrophe; anything else is unchanged. */
export function neutraliseFormula(text: string): string {
  return FORMULA_START.test(text) ? `'${text}` : text;
}

/** One text field: formula-neutralised, then quoted when it holds a comma, a quote or a line break. */
export function textCell(text: string): string {
  const safe = neutraliseFormula(text);
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** One numeric field. Only the digits of a plain decimal pass; anything else is a programming error. */
export function numberCell(decimal: string): string {
  if (!/^-?\d+(\.\d+)?$/.test(decimal)) throw new Error(`not a plain decimal: ${decimal}`);
  return decimal;
}

const row = (cells: readonly string[]): string => cells.join(',');

/** A rate as plain decimal text, no trailing zeros: 660000 -> "0.0066", 100000000 -> "1". */
export function rateText(rateE8: number): string {
  return minorToDecimalString(rateE8, RATE_DECIMALS).replace(/0+$/, '').replace(/\.$/, '');
}

const KIND_KEY: Readonly<Record<Kind, 'editor.budget.kind.planned' | 'editor.budget.kind.actual'>> = {
  planned: 'editor.budget.kind.planned',
  actual: 'editor.budget.kind.actual',
};

const CATEGORY_KEY = {
  lodging: 'editor.budget.cat.lodging',
  transport: 'editor.budget.cat.transport',
  food: 'editor.budget.cat.food',
  leisure: 'editor.budget.cat.leisure',
  other: 'editor.budget.cat.other',
} as const satisfies Record<Category, string>;

/** Dated lines first, oldest first; undated ones last; ties keep the order they were added in. */
function ordered(expenses: readonly BudgetExpense[]): BudgetExpense[] {
  return [...expenses].sort((a, b) => {
    if (a.paid_on !== b.paid_on) {
      if (a.paid_on === null) return 1;
      if (b.paid_on === null) return -1;
      return a.paid_on < b.paid_on ? -1 : 1;
    }
    return a.id - b.id;
  });
}

export function buildBudgetCsv(
  base: string,
  expenses: readonly BudgetExpense[],
  rates: readonly BudgetRate[],
  /** The name of the leg an expense is linked to, '' for none. */
  legName: (expense: BudgetExpense) => string = () => '',
): string {
  const summary = summarize(base, expenses, rates);
  const rateOf = new Map(rates.map((r) => [r.currency, r.rate_e8]));
  const baseExp = currencyExponent(base);
  const lines: string[] = [];

  lines.push(row([
    tr('editor.budget.csv.date'),
    tr('editor.budget.thCategory'),
    tr('editor.budget.description'),
    tr('editor.budget.amount'),
    tr('editor.budget.currency'),
    tr('editor.budget.type'),
    tr('editor.budget.csv.inBase', { base }),
    tr('editor.budget.csv.rate', { base }),
    tr('editor.budget.csv.leg'),
  ].map(textCell)));

  for (const x of ordered(expenses)) {
    const converted = summary.converted.get(x.id) ?? null;
    const rate = x.currency === base ? '1' : rateOf.has(x.currency) ? rateText(rateOf.get(x.currency)!) : '';
    lines.push(row([
      textCell(x.paid_on ?? ''),
      textCell(tr(CATEGORY_KEY[x.category])),
      textCell(x.description),
      numberCell(minorToDecimalString(x.amount_minor, currencyExponent(x.currency))),
      textCell(x.currency),
      textCell(tr(KIND_KEY[x.kind])),
      converted === null ? '' : numberCell(minorToDecimalString(converted, baseExp)),
      rate === '' ? '' : numberCell(rate),
      textCell(legName(x)),
    ]));
  }

  const money = (v: bigint) => numberCell(minorToDecimalString(v, baseExp));
  lines.push('');
  lines.push(row([textCell(tr('editor.budget.csv.totalsIn', { base }))]));
  lines.push(row([tr('editor.budget.thCategory'), tr('editor.budget.kind.planned'), tr('editor.budget.kind.actual'), tr('editor.budget.thDifference')].map(textCell)));
  for (const c of summary.byCategory) {
    lines.push(row([textCell(tr(CATEGORY_KEY[c.category])), money(c.planned), money(c.actual), money(c.actual - c.planned)]));
  }
  lines.push(row([textCell(tr('editor.budget.total')), money(summary.planned), money(summary.actual), money(summary.difference)]));
  for (const g of summary.uncounted) {
    lines.push(row([textCell(tr('editor.budget.csv.uncounted')), textCell(g.currency), numberCell(String(g.count))]));
  }

  return CSV_BOM + lines.join(EOL) + EOL;
}

/** A file name that is safe on every system: the trip's name reduced to letters, digits and dashes. */
export function csvFileName(tripName: string, today: string): string {
  const slug = tripName
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${slug || 'trip'}-budget-${today}.csv`;
}

/** Hand the text to the browser as a download. Only this function touches the DOM. */
export function saveCsv(fileName: string, content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
