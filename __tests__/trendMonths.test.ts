/**
 * «Scegli i mesi» (CF13; doc/cashflow-revisione/README.md §§ 5.2.1, 10.2.1): the app's proposal, the reader's choice over
 * it, what is stored. Today = 24 December 2026. Every figure is invented and round.
 */

import { describe, expect, it } from 'vitest';
import type { SpendingTrendMonths } from '@/types/assets';
import type { Expense } from '@/types/expenses';
import { buildSpendingTrend, type SpendingTrend, type TrendMonthPeriod } from '@/lib/utils/spendingTrend';
import { canToggleTrendMonth, parseTrendMonths, rebaseTrendMonths, toggleTrendMonth, trendMonthKey } from '@/lib/utils/trendMonths';
import { describeMonthsComparison, describeTrendMonths } from '@/lib/utils/cashflowNarrative';
import { monthsDomain } from '@/lib/utils/monthsComparisonLayout';
import { narrativeToText } from '@/lib/utils/narrative';

const at = (year: number, month: number, day: number) => new Date(year, month - 1, day, 12);
const NOW = at(2026, 12, 24);
const DECEMBER: TrendMonthPeriod = { kind: 'month', year: 2026, month: 12 };
const NONE: SpendingTrendMonths = { out: [], in: [] };

let nextId = 0;
const row = (amount: number, date: Date): Expense =>
  ({ id: `r${nextId++}`, userId: 'u1', type: 'variable', categoryId: 'c', categoryName: 'Spesa', currency: 'EUR', amount: -amount, date, createdAt: date, updatedAt: date }) as Expense;

/** [year, month, total, spent by the 24th] */
const CLOSED: [number, number, number, number][] = [
  [2025, 12, 2650, 2300], [2026, 1, 2200, 1850], [2026, 2, 2100, 1800], [2026, 3, 4200, 3900], [2026, 4, 2050, 1700], [2026, 5, 2300, 1950],
  [2026, 6, 2150, 1750], [2026, 7, 2400, 2050], [2026, 8, 4600, 3600], [2026, 9, 2000, 1650], [2026, 10, 2350, 2000], [2026, 11, 2250, 1900],
];
const rowsOf = (closed: typeof CLOSED) => [...closed.flatMap(([y, m, total, by24]) => [row(by24, at(y, m, 24)), row(total - by24, at(y, m, 25))]), row(1700, at(2026, 12, 3))];
const ROWS = rowsOf(CLOSED);
const trendWith = (choice: SpendingTrendMonths, period = DECEMBER, rows = ROWS) => buildSpendingTrend(rows, period, NOW, choice);
const monthOf = (trend: SpendingTrend, key: string) => trend.months.find((m) => trendMonthKey(m.year, m.month) === key)!;
const tap = (choice: SpendingTrendMonths, key: string, period = DECEMBER, rows = ROWS) => {
  const trend = trendWith(choice, period, rows);
  return toggleTrendMonth(choice, trend, monthOf(trend, key));
};
const reading = (trend: SpendingTrend) => narrativeToText(describeMonthsComparison(trend.monthsComparison!)).replace(/[\u00a0\u202f]/g, ' ');

describe('the three cases of § 10.2.1', () => {
  it.each([
    { name: '1 · the proposal', choice: NONE, kept: 10, total: 2245, average: 1895, low: 1650, high: 2300, delta: 195, line: 'Media di 10 mesi su 12. Fuori scala: marzo e agosto.' },
    { name: '2 · December 2025 out too', choice: { out: ['2025-12'], in: [] }, kept: 9, total: 2200, average: 1850, low: 1650, high: 2050, delta: 150, line: 'Media di 9 mesi su 12. Fuori scala: marzo e agosto. Tolto da te: dicembre 2025.' },
    { name: '3 · and March back', choice: { out: ['2025-12'], in: ['2026-03'] }, kept: 10, total: 2400, average: 2055, low: 1650, high: 3900, delta: 355, line: 'Media di 10 mesi su 12. Fuori scala: agosto. Tolto da te: dicembre 2025. Rimesso da te: marzo.' },
  ])('$name', ({ choice, kept, total, average, low, high, delta, line }) => {
    const trend = trendWith(choice);
    const media = trend.comparisons[0];
    expect(media.label).toBe(`Media ${kept} mesi`);
    expect(media.total).toBeCloseTo(total, 6);
    expect(trend.monthsComparison!.average).toBeCloseTo(average, 6);
    expect(trend.monthsComparison!.low.value).toBe(low);
    expect(trend.monthsComparison!.high.value).toBe(high);
    expect(describeTrendMonths(trend)).toBe(line);
    expect(reading(trend)).toBe(`Al 24 dicembre hai speso 1.700 €, ${delta} € in meno della media. Su ${kept} mesi solo settembre aveva speso meno (1.650 €).`);
  });

  it('puts a month back in the scale of the axis with it', () => {
    expect(monthsDomain(trendWith(NONE).monthsComparison!).max).toBeLessThan(3600);
    expect(monthsDomain(trendWith({ out: [], in: ['2026-03'] }).monthsComparison!).max).toBeGreaterThan(3900);
  });

  it('leaves the other two comparisons alone: a month taken out can still be compared with', () => {
    const [, , yearAgo] = trendWith({ out: ['2025-12'], in: [] }).comparisons;
    expect(yearAgo).toMatchObject({ label: 'Dicembre 2025', available: true, total: 2650 });
  });

  it('never judges again: taking months out moves no other month', () => {
    const judged = (choice: SpendingTrendMonths) => trendWith(choice).months.filter((m) => m.outOfScale).map((m) => m.month);
    expect(judged({ out: ['2025-12', '2026-07', '2026-10'], in: ['2026-03'] })).toEqual(judged(NONE));
  });
});

describe('a tap', () => {
  it('stores only what differs from the proposal, and undoes itself', () => {
    const one = tap(NONE, '2025-12');
    expect(one).toEqual({ out: ['2025-12'], in: [] });
    const two = tap(one, '2026-03');
    expect(two).toEqual({ out: ['2025-12'], in: ['2026-03'] });
    expect(tap(two, '2026-03')).toEqual(one); // out of `in`, never into `out`
    expect(tap(one, '2025-12')).toEqual(NONE);
  });

  it('holds for the calendar month, in another period too', () => {
    const november = trendWith({ out: ['2026-10'], in: [] }, { kind: 'month', year: 2026, month: 11 });
    expect(monthOf(november, '2026-10')).toMatchObject({ kept: false, manual: 'out' });
  });

  it('a stored choice that the judgement has caught up with is the app\'s, and a tap still puts the month back', () => {
    const trend = trendWith({ out: ['2026-08'], in: [] });
    expect(monthOf(trend, '2026-08')).toMatchObject({ kept: false, manual: null });
    expect(tap({ out: ['2026-08'], in: [] }, '2026-08')).toEqual({ out: [], in: ['2026-08'] });
  });

  it('cannot take out one of the last two', () => {
    const three = rowsOf(CLOSED.slice(-3));
    const choice = { out: ['2026-09'], in: [] };
    const trend = trendWith(choice, DECEMBER, three);
    expect(trend.months.map((m) => canToggleTrendMonth(trend.months, m))).toEqual([true, false, false]);
    expect(tap(choice, '2026-10', DECEMBER, three)).toBe(choice);
  });
});

describe('a choice that leaves fewer than two months', () => {
  // Chosen in December, when more months were there: in this period only September and October are closed.
  const choice = { out: ['2026-05', '2026-09'], in: [] };
  const rows = rowsOf(CLOSED.slice(-3));
  const november: TrendMonthPeriod = { kind: 'month', year: 2026, month: 11 };

  it('gives way to the proposal, and the line says so', () => {
    const trend = trendWith(choice, november, rows);
    expect(trend.choiceIgnored).toBe(true);
    expect(trend.months.every((m) => m.kept && m.manual === null)).toBe(true);
    expect(describeTrendMonths(trend)).toBe('Media di 2 mesi su 2. La tua scelta lascerebbe meno di 2 mesi: qui vale la proposta.');
  });

  it('starts a tap from what is shown, keeping the choices about other months', () => {
    const threeKept = { months: [1, 2, 3].map((month) => ({ year: 2026, month, total: 100, outOfScale: false, kept: true, manual: null })), choiceIgnored: true };
    expect(toggleTrendMonth({ out: ['2025-05', '2026-01', '2026-02'], in: [] }, threeKept, threeKept.months[2])).toEqual({ out: ['2025-05', '2026-03'], in: [] });
  });
});

describe('the line and the stored value', () => {
  it('says when nothing is out, uses the plural, and is silent without a mean', () => {
    expect(describeTrendMonths(trendWith(NONE, DECEMBER, rowsOf(CLOSED.slice(-4))))).toBe('Media di 4 mesi su 4. Nessun mese escluso.');
    expect(describeTrendMonths(trendWith({ out: ['2026-01', '2026-02'], in: ['2026-03', '2026-08'] }))).toBe('Media di 10 mesi su 12. Tolti da te: gennaio e febbraio. Rimessi da te: marzo e agosto.');
    expect(describeTrendMonths(trendWith(NONE, DECEMBER, rowsOf([])))).toBeNull();
  });

  it('reads the two lists back, and anything malformed as absent', () => {
    expect(parseTrendMonths({ out: ['2026-05', '2025-12', '2025-12'], in: ['2026-03'] })).toEqual({ out: ['2025-12', '2026-05'], in: ['2026-03'] });
    expect(parseTrendMonths({ out: [], in: [] })).toEqual({ out: [], in: [] });
    for (const bad of [undefined, null, 'x', [], { out: ['2026-01'] }, { out: {}, in: [] }]) expect(parseTrendMonths(bad)).toBeUndefined();
    expect(parseTrendMonths({ out: ['2026-13', 7, '2026-1', '2026-04'], in: ['2026-04', '2026-02'] })).toEqual({ out: [], in: ['2026-02'] });
  });
});

describe('rebaseTrendMonths', () => {
  const before = { out: ['2026-01', '2026-05'], in: ['2026-03'] };
  it('touches only the months the reader changed', () => {
    // 2026-01 put back, 2026-04 taken out, 2026-03 back to the judgement; 2026-11 and 2026-08 came from another device.
    const after = { out: ['2026-04', '2026-05'], in: [] };
    expect(rebaseTrendMonths({ out: ['2026-01', '2026-05', '2026-11'], in: ['2026-03', '2026-08'] }, before, after)).toEqual({ out: ['2026-04', '2026-05', '2026-11'], in: ['2026-08'] });
  });
  it('leaves in the state of the other device a month the reader did not touch', () => {
    expect(rebaseTrendMonths({ out: [], in: [] }, before, before)).toEqual({ out: [], in: [] });
  });
  it('is the choice itself when the account holds what the page read, and never repeats a month', () => {
    const after = { out: ['2026-05'], in: ['2026-01', '2026-03'] };
    expect(rebaseTrendMonths(before, before, after)).toEqual(after);
    expect(rebaseTrendMonths(after, before, after)).toEqual(after);
  });
});
