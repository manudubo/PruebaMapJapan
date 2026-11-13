import { describe, it, expect, beforeEach } from 'vitest';
import {
  buildBudgetCsv,
  csvFileName,
  CSV_BOM,
  neutraliseFormula,
  numberCell,
  rateText,
  textCell,
} from '@/modules/budgetCsv';
import type { BudgetExpense, BudgetRate } from '@/modules/budgetSummary';
import { setLocale } from '@/i18n';

const E = (id: number, o: Partial<BudgetExpense> = {}): BudgetExpense => ({
  id, kind: 'actual', category: 'food', description: 'Ramen', amount_minor: 1500, currency: 'JPY', paid_on: null, ...o,
});

/** Rows of the CSV without the BOM, split on CRLF (the final CRLF leaves one empty tail entry). */
const lines = (csv: string): string[] => {
  expect(csv.startsWith(CSV_BOM)).toBe(true);
  return csv.slice(1).split('\r\n');
};

beforeEach(() => { setLocale('en'); });

describe('textCell: quoting', () => {
  it('leaves plain text alone', () => {
    expect(textCell('Ramen dinner')).toBe('Ramen dinner');
    expect(textCell('')).toBe('');
  });
  it('quotes a comma, a quote and a line break, doubling quotes', () => {
    expect(textCell('a,b')).toBe('"a,b"');
    expect(textCell('say "hi"')).toBe('"say ""hi"""');
    expect(textCell('one\ntwo')).toBe('"one\ntwo"');
    expect(textCell('one\r\ntwo')).toBe('"one\r\ntwo"');
  });
  it('keeps accents and Japanese text as they are (UTF-8, no escaping)', () => {
    expect(textCell('Cena en Shibuya 渋谷')).toBe('Cena en Shibuya 渋谷');
  });
});

describe('CSV injection protection', () => {
  it.each(['=1+1', '+SUM(A1)', '-2+3', '@cmd', '\tcmd', '\rcmd', '\ncmd'])('prefixes an apostrophe to %j', (value) => {
    expect(neutraliseFormula(value)).toBe(`'${value}`);
  });
  it('does not touch text that only contains the characters later on', () => {
    for (const v of ['a=b', 'ramen - 2', 'x@y.com', ' =1', '1+1']) expect(neutraliseFormula(v)).toBe(v);
  });
  it('neutralises before quoting, so a quoted formula is still defused', () => {
    expect(textCell('=HYPERLINK("http://x","y")')).toBe(`"'=HYPERLINK(""http://x"",""y"")"`);
    expect(textCell('-1,5')).toBe(`"'-1,5"`);
  });
  it('defuses a malicious description in the whole file', () => {
    const csv = buildBudgetCsv('JPY', [E(1, { description: '=cmd|\' /C calc\'!A0' }), E(2, { description: '@SUM(1)' })], []);
    const rows = lines(csv);
    expect(rows[1]).toBe(`,Food,'=cmd|' /C calc'!A0,1500,JPY,Actual,1500,1,`);
    expect(rows[2]).toBe(`,Food,'@SUM(1),1500,JPY,Actual,1500,1,`);
  });
});

describe('numberCell and rateText', () => {
  it('accepts plain decimals, signed or not', () => {
    expect(numberCell('1500')).toBe('1500');
    expect(numberCell('12.50')).toBe('12.50');
    expect(numberCell('-0.5')).toBe('-0.5');
  });
  it('refuses anything else instead of writing it', () => {
    for (const bad of ['', '1,5', '1e3', '=1', '12.', ' 1']) expect(() => numberCell(bad)).toThrow();
  });
  it('writes rates as exact decimals without trailing zeros', () => {
    expect(rateText(660000)).toBe('0.0066');
    expect(rateText(100000000)).toBe('1');
    expect(rateText(15234500000)).toBe('152.345');
    expect(rateText(1)).toBe('0.00000001');
  });
});

describe('buildBudgetCsv', () => {
  const rates: BudgetRate[] = [{ currency: 'USD', rate_e8: 15_000_000_000, as_of: '2026-03-01' }];

  it('starts with the UTF-8 BOM, ends with CRLF and has the English header', () => {
    const csv = buildBudgetCsv('JPY', [E(1)], []);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.endsWith('\r\n')).toBe(true);
    expect(lines(csv)[0]).toBe('Date,Category,Description,Amount,Currency,Type,Amount in JPY,Exchange rate (1 unit = JPY),Transport');
  });

  it('writes one row per expense with the exact decimals of the currency (JPY 0, USD 2, KWD 3)', () => {
    const csv = buildBudgetCsv('JPY', [
      E(1, { paid_on: '2026-03-02', description: 'Ramen', amount_minor: 1500 }),
      E(2, { paid_on: '2026-03-01', category: 'lodging', kind: 'planned', description: 'Hotel, 2 nights', amount_minor: 1250, currency: 'USD' }),
      E(3, { category: 'transport', description: 'Taxi', amount_minor: 1234, currency: 'KWD' }),
    ], rates);
    const rows = lines(csv);
    expect(rows[1]).toBe('2026-03-01,Lodging,"Hotel, 2 nights",12.50,USD,Planned,1875,150,');
    expect(rows[2]).toBe('2026-03-02,Food,Ramen,1500,JPY,Actual,1500,1,');
    // No rate for KWD: listed with its own amount, nothing converted, no rate.
    expect(rows[3]).toBe(',Transport,Taxi,1.234,KWD,Actual,,,');
  });

  it('rounds each line half up and totals the rounded lines (the figures on screen)', () => {
    // 1 minor unit of USD (0.01) at 50 JPY per USD is exactly 0.5 JPY, which rounds up to 1 on each line.
    const half: BudgetRate[] = [{ currency: 'USD', rate_e8: 5_000_000_000, as_of: '2026-03-01' }];
    const csv = buildBudgetCsv('JPY', [E(1, { currency: 'USD', amount_minor: 1 }), E(2, { currency: 'USD', amount_minor: 1 })], half);
    const rows = lines(csv);
    expect(rows[1]).toBe(',Food,Ramen,0.01,USD,Actual,1,50,');
    expect(rows[2]).toBe(',Food,Ramen,0.01,USD,Actual,1,50,');
    // Two rounded lines add to 2; rounding the unrounded sum (1.0) would have said 1.
    expect(rows.find((r) => r.startsWith('Total,'))).toBe('Total,0,2,2');
  });

  it('converts into a two-decimal base with exact text', () => {
    const toUsd: BudgetRate[] = [{ currency: 'JPY', rate_e8: 660_000, as_of: '2026-03-01' }];
    const csv = buildBudgetCsv('USD', [E(1, { amount_minor: 1500 })], toUsd);
    expect(lines(csv)[1]).toBe(',Food,Ramen,1500,JPY,Actual,9.90,0.0066,');
  });

  it('has a totals block by category after a blank row, with the difference signed and uncounted lines named', () => {
    const csv = buildBudgetCsv('JPY', [
      E(1, { kind: 'planned', category: 'food', amount_minor: 1000 }),
      E(2, { kind: 'actual', category: 'food', amount_minor: 1500 }),
      E(3, { kind: 'planned', category: 'lodging', amount_minor: 9000 }),
      E(4, { kind: 'actual', category: 'lodging', amount_minor: 8000 }),
      E(5, { currency: 'EUR', amount_minor: 100 }),
      E(6, { currency: 'EUR', amount_minor: 200 }),
    ], []);
    const rows = lines(csv);
    const at = rows.indexOf('');
    expect(at).toBeGreaterThan(0);
    expect(rows.slice(at + 1)).toEqual([
      'Totals in JPY',
      'Category,Planned,Actual,Difference',
      'Lodging,9000,8000,-1000',
      'Transport,0,0,0',
      'Food,1000,1500,500',
      'Leisure,0,0,0',
      'Other,0,0,0',
      'Total,10000,9500,-500',
      'Not counted (no exchange rate),EUR,2',
      '',
    ]);
  });

  it('puts undated expenses last and keeps insertion order for equal dates', () => {
    const csv = buildBudgetCsv('JPY', [
      E(1, { description: 'undated' }),
      E(3, { description: 'b', paid_on: '2026-03-02' }),
      E(2, { description: 'a', paid_on: '2026-03-02' }),
      E(4, { description: 'first', paid_on: '2026-03-01' }),
    ], []);
    expect(lines(csv).slice(1, 5).map((r) => r.split(',')[2])).toEqual(['first', 'a', 'b', 'undated']);
  });

  it('an empty budget still has the header and an all-zero totals block', () => {
    const rows = lines(buildBudgetCsv('JPY', [], []));
    expect(rows[1]).toBe('');
    expect(rows).toContain('Total,0,0,0');
  });

  it('is locale-neutral for numbers: Spanish labels, dot decimals', () => {
    setLocale('es');
    const rows = lines(buildBudgetCsv('USD', [E(1, { currency: 'USD', amount_minor: 123456, paid_on: '2026-03-01' })], []));
    expect(rows[0]).toContain('Categoría');
    expect(rows[1]).toBe('2026-03-01,Comida,Ramen,1234.56,USD,Real,1234.56,1,');
  });

  it('names the linked transit leg in the last column, neutralised like any text, and leaves it empty for the rest', () => {
    const csv = buildBudgetCsv('JPY', [E(1, { transit_id: 70, paid_on: '2026-03-01' }), E(2, { transit_id: 71, paid_on: '2026-03-02' }), E(3, { paid_on: '2026-03-03' })], [],
      (x) => (x.transit_id === 70 ? 'Train Hikari 503: Tokyo, to Kyoto' : x.transit_id === 71 ? '=1+1' : ''));
    const rows = lines(csv);
    expect(rows[1]).toBe('2026-03-01,Food,Ramen,1500,JPY,Actual,1500,1,"Train Hikari 503: Tokyo, to Kyoto"');
    expect(rows[2]).toBe(`2026-03-02,Food,Ramen,1500,JPY,Actual,1500,1,'=1+1`);
    expect(rows[3]).toBe('2026-03-03,Food,Ramen,1500,JPY,Actual,1500,1,');
  });

  it('handles the maximum amount (1e12 minor units) without losing a digit', () => {
    const rows = lines(buildBudgetCsv('JPY', [E(1, { amount_minor: 1_000_000_000_000 })], []));
    expect(rows[1]).toBe(',Food,Ramen,1000000000000,JPY,Actual,1000000000000,1,');
  });
});

describe('csvFileName', () => {
  it('reduces the trip name to a safe slug with the date', () => {
    expect(csvFileName('Japan 2026', '2026-03-01')).toBe('japan-2026-budget-2026-03-01.csv');
    expect(csvFileName('Año nuevo / Tokio', '2026-03-01')).toBe('ano-nuevo-tokio-budget-2026-03-01.csv');
    expect(csvFileName('../../etc/passwd', '2026-03-01')).toBe('etc-passwd-budget-2026-03-01.csv');
  });
  it('falls back to "trip" when nothing is left', () => {
    expect(csvFileName('東京', '2026-03-01')).toBe('trip-budget-2026-03-01.csv');
    expect(csvFileName('', '2026-03-01')).toBe('trip-budget-2026-03-01.csv');
  });
  it('caps the length of the slug', () => {
    expect(csvFileName('x'.repeat(300), '2026-03-01').length).toBeLessThan(70);
  });
});
