/**
 * «Mesi a confronto» (doc/cashflow-revisione/README.md §§ 5.2.1, 10.2.1): the month beside the closed ones at the same
 * day, its sentence and its geometry. Today = 24 December 2026. Every figure is invented and round.
 */

import { describe, expect, it } from 'vitest';
import type { Expense } from '@/types/expenses';
import {
  buildSpendingTrend,
  monthsViewUnavailableReason,
  parseTrendView,
  type MonthsComparison,
  type TrendMonthPeriod,
} from '@/lib/utils/spendingTrend';
import { describeMonthsComparison } from '@/lib/utils/cashflowNarrative';
import { narrativeToText } from '@/lib/utils/narrative';
import { MONTHS_AXIS_HEIGHT, layoutMonthsComparison, monthsDomain } from '@/lib/utils/monthsComparisonLayout';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';

const at = (year: number, month: number, day: number) => new Date(year, month - 1, day, 12);
const NOW = at(2026, 12, 24);
const DECEMBER: TrendMonthPeriod = { kind: 'month', year: 2026, month: 12 };

let nextId = 0;
const row = (amount: number, date: Date): Expense =>
  ({ id: `r${nextId++}`, userId: 'u1', type: 'variable', categoryId: 'c', categoryName: 'Spesa', currency: 'EUR', amount: -amount, date, createdAt: date, updatedAt: date }) as Expense;

/** [year, month, total, spent by the 24th] */
const CLOSED: [number, number, number, number][] = [
  [2025, 12, 2650, 2300],
  [2026, 1, 2200, 1850],
  [2026, 2, 2100, 1800],
  [2026, 3, 4200, 3900],
  [2026, 4, 2050, 1700],
  [2026, 5, 2300, 1950],
  [2026, 6, 2150, 1750],
  [2026, 7, 2400, 2050],
  [2026, 8, 4600, 3600],
  [2026, 9, 2000, 1650],
  [2026, 10, 2350, 2000],
  [2026, 11, 2250, 1900],
];
const closedRows = CLOSED.flatMap(([y, m, total, by24]) => [row(by24, at(y, m, 24)), row(total - by24, at(y, m, 25))]);
const trendWith = (spent: number, period = DECEMBER) => buildSpendingTrend([...closedRows, row(spent, at(2026, 12, 3))], period, NOW);
const comparisonWith = (spent: number): MonthsComparison => trendWith(spent).monthsComparison!;
const text = (c: MonthsComparison) => narrativeToText(describeMonthsComparison(c)).replace(/[\u00a0\u202f]/g, ' ');

describe('the months at the same day (§ 10.2.1, case 1)', () => {
  const comparison = comparisonWith(1700);

  it('reads every closed month at the 24th and leaves March and August out', () => {
    expect(comparison.day).toBe(24);
    expect(comparison.months.map((m) => m.value)).toEqual(CLOSED.map(([, , , by24]) => by24));
    expect(comparison.months.filter((m) => !m.kept).map((m) => m.month)).toEqual([3, 8]);
  });

  it('takes mean, lowest and highest from the kept months alone', () => {
    expect(comparison.average).toBe(1895);
    expect(comparison.low).toMatchObject({ year: 2026, month: 9, value: 1650 });
    expect(comparison.high).toMatchObject({ year: 2025, month: 12, value: 2300 });
    expect(comparison.current).toMatchObject({ year: 2026, month: 12, value: 1700, leftOut: 0 });
  });

  it('never counts the period in the mean or in the ends', () => {
    const lower = comparisonWith(100);
    expect(lower.average).toBe(1895);
    expect(lower.low.value).toBe(1650);
  });

  it('judges a closed period whole, and a later month is not there', () => {
    const november = trendWith(1700, { kind: 'month', year: 2026, month: 11 }).monthsComparison!;
    expect(november.day).toBeNull();
    expect(november.current.value).toBe(2250);
    expect(november.months.at(-1)).toMatchObject({ year: 2026, month: 10, value: 2350 });
    expect(text(november)).toMatch(/^A novembre hai speso 2\.250 €/);
  });
});

describe('the sentence', () => {
  it.each([
    [1700, 'Al 24 dicembre hai speso 1.700 €, 195 € in meno della media. Su 10 mesi solo settembre aveva speso meno (1.650 €).'],
    [1650, 'Al 24 dicembre hai speso 1.650 €, 245 € in meno della media. È il più basso di 10 mesi.'],
    [1600, 'Al 24 dicembre hai speso 1.600 €, 295 € in meno della media. È il più basso di 10 mesi.'],
    [1895, 'Al 24 dicembre hai speso 1.895 €, come la media. 5 mesi su 10 avevano speso meno.'],
    [2400, 'Al 24 dicembre hai speso 2.400 €, 505 € in più della media. È il più alto di 10 mesi.'],
  ])('with %i € spent', (spent, expected) => {
    expect(text(comparisonWith(spent))).toBe(expected);
  });

  it('judges «meno» on the printed euro', () => {
    // 1.650,40 prints 1.650 €, the same figure as September's: a tie, not a month that spent less.
    expect(text(comparisonWith(1650.4))).toContain('È il più basso di 10 mesi.');
  });
});

describe('when the view is there', () => {
  it('is off in a month ahead of today and without two closed months, with the reason', () => {
    const january = trendWith(1700, { kind: 'month', year: 2027, month: 1 });
    expect(january.monthsComparison).toBeNull();
    expect(monthsViewUnavailableReason(january)).toBe('Il mese non è ancora iniziato');
    const young = buildSpendingTrend([row(500, at(2026, 11, 5)), row(300, at(2026, 12, 3))], DECEMBER, NOW);
    expect(young.monthsComparison).toBeNull();
    expect(monthsViewUnavailableReason(young)).toBe('Servono almeno 2 mesi chiusi');
    expect(monthsViewUnavailableReason(trendWith(1700))).toBeNull();
  });

  it('reads only its own stored word, else the day by day', () => {
    expect(parseTrendView('mesi')).toBe('mesi');
    expect(parseTrendView('altro')).toBe('giorno');
    expect(parseTrendView(null)).toBe('giorno');
  });
});

describe('the geometry', () => {
  const figuresOf = (c: MonthsComparison) =>
    [...c.months.map((m) => m.value), c.current.value].map((v) => cachedFormatCurrencyEUR(v, true).replace(/\s*€/, ''));
  const layoutOf = (c: MonthsComparison, width: number, height: number, compact: boolean) => layoutMonthsComparison(c, figuresOf(c), { width, height, compact });

  it('scales on the kept months and the period, so an out-of-scale month squashes nothing', () => {
    const domain = monthsDomain(comparisonWith(1700));
    expect(domain.min).toBe(1650 - 143); // 650 × 22%
    expect(domain.max).toBe(2300 + 143);
    const marks = layoutOf(comparisonWith(1700), 600, 300, false).marks;
    expect(marks.map((m) => m.off)).toEqual([null, null, null, 'up', null, null, null, null, 'up', null, null, null, null]);
  });

  it('keeps 200 € of room when every month spent the same, and never goes below zero', () => {
    const c = comparisonWith(1700);
    const flat = { ...c, average: 100, current: { ...c.current, value: 100 }, low: { ...c.low, value: 100 }, high: { ...c.high, value: 100 } };
    expect(monthsDomain(flat)).toEqual({ min: 0, max: 300 });
  });

  it('keeps the three labels 30px apart, the mean on its line', () => {
    const c = comparisonWith(1895);
    const near = { ...c, low: { ...c.low, value: 1890 }, high: { ...c.high, value: 1900 }, current: { ...c.current, value: 3000 } };
    const { high, average, low } = layoutOf(near, 600, 300, false).references;
    expect(average.labelY).toBe(average.y);
    expect(average.labelY - high.labelY).toBeGreaterThanOrEqual(30);
    expect(low.labelY - average.labelY).toBeGreaterThanOrEqual(30);
  });

  it('below `desktop:` writes only the period and the months off the scale', () => {
    const marks = layoutOf(comparisonWith(1700), 320, 208, true).marks;
    expect(marks.filter((m) => m.label).every((m) => m.current || m.off)).toBe(true);
    expect(marks.filter((m) => m.off).every((m) => m.label)).toBe(true);
  });

  it('keeps the period\'s figure under its point, also with few closed months (review of #378)', () => {
    const c = comparisonWith(1700);
    const few = { ...c, months: c.months.slice(-3) };
    const current = layoutOf(few, 600, 300, false).marks.at(-1)!;
    expect(current.label!.x).toBe(current.x);
  });

  it.each([
    ['1440', 560, 300, false],
    ['a phone', 320, 208, true],
    ['a narrow phone', 280, 208, true],
  ])('writes no figure over another nor outside the box: %s', (_name, width, height, compact) => {
    for (const spent of [100, 1650, 1700, 1895, 2050, 5000]) {
      const c = comparisonWith(spent);
      const figures = figuresOf(c);
      const { marks } = layoutOf(c, width, height, compact);
      const boxes = marks.flatMap((m, i) => {
        if (!m.label) return [];
        const w = (figures[i].length + (m.off ? 2 : 0)) * 6.6;
        const left = m.label.x - w / 2;
        return [{ left, right: left + w, top: m.label.y - 9, bottom: m.label.y + 2 }];
      });
      for (const [i, a] of boxes.entries()) {
        expect(a.left).toBeGreaterThanOrEqual(-0.01);
        expect(a.top).toBeGreaterThanOrEqual(0);
        expect(a.bottom).toBeLessThanOrEqual(height - MONTHS_AXIS_HEIGHT);
        for (const b of boxes.slice(i + 1)) {
          const overlap = a.left < b.right - 0.01 && b.left < a.right - 0.01 && a.top < b.bottom && b.top < a.bottom;
          expect(overlap, `spent ${spent}: ${JSON.stringify([a, b])}`).toBe(false);
        }
      }
    }
  });
});
