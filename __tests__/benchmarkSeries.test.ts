/**
 * lib/utils/benchmarkSeries.ts — model portfolios rebalanced after each December close (REN9).
 *
 * The case names (REN9.1, B1…) are those of doc/rendimenti-review/ren9.md § 3. Every expected value
 * is worked out by hand in the comment above it, on a model worth 100 whose second leg is flat.
 */

import { describe, expect, it } from 'vitest';
import {
  benchmarkMonthKey,
  buildBenchmarkSeries,
  isBenchmarkCopyFresh,
  readComponentPrices,
  usableMonthsOfExpiredCopy,
  type BenchmarkComponentPrices,
  type MonthlyQuote,
} from '@/lib/utils/benchmarkSeries';
import { buildIndexedSeries } from '@/lib/utils/benchmarkPeriodReturn';
import { monthFromIndex, monthIndex } from '@/lib/utils/expenseTotals';

const NEW_YORK = 'America/New_York';

/** Prices from `year`-`month` on, one per month; `null` is a month without a price. */
function leg(weight: number, year: number, month: number, prices: Array<number | null>, lastQuoteDay?: string): BenchmarkComponentPrices {
  const first = monthIndex({ year, month });
  const last = monthFromIndex(first + prices.length - 1);
  return {
    weight,
    closes: new Map(prices.flatMap((price, i) => (price === null ? [] : [[first + i, price] as const]))),
    lastQuoteDay: lastQuoteDay ?? `${last.year}-${String(last.month).padStart(2, '0')}-20`,
  };
}

const flat = (months: number) => Array.from({ length: months }, () => 100);

function seriesOf(components: BenchmarkComponentPrices[]) {
  const result = buildBenchmarkSeries(components);
  if (!result.ok) throw new Error(result.reason);
  return result.monthlyReturns;
}

const from = { year: 2000, month: 1 };
const to = { year: 2100, month: 12 };
const indexAt = (components: BenchmarkComponentPrices[]) => buildIndexedSeries(seriesOf(components), from, to).map((p) => p.indexed);
const returnOf = (components: BenchmarkComponentPrices[], year: number, month: number) =>
  seriesOf(components).find((r) => r.year === year && r.month === month)?.return;

describe('buildBenchmarkSeries', () => {
  // May 100, June +20% = 120, July −10% = 108.
  const sameYear = [leg(0.5, 2025, 5, [100, 120, 108]), leg(0.5, 2025, 5, flat(3))];

  it('REN9.1 lets the weights drift within the year', () => {
    // First leg 50 → 60 → 54, second 50: 54 + 50 = 104. A monthly reset gives 110 × 0,95 = 104,5.
    const index = indexAt(sameYear);
    expect(index[0]).toBeCloseTo(110, 10);
    expect(index[1]).toBeCloseTo(104, 10);
  });

  it('REN9.2 returns to target after the December close', () => {
    // 60 + 50 = 110 in December, reset to 55 / 55; January 55 × 0,9 + 55 = 104,5. No reset gives 104.
    const prices = [100, 120, 120, 120, 120, 120, 120, 120, 108];
    const index = indexAt([leg(0.5, 2025, 5, prices), leg(0.5, 2025, 5, flat(9))]);
    expect(index[6]).toBeCloseTo(110, 10);
    expect(index[7]).toBeCloseTo(104.5, 10);
  });

  it('REN9.3 filters the finished series, without restarting the weights', () => {
    // July alone: 104 / 110 − 1 = −5,4545%. Weights restarted in July give −5%.
    const july = buildIndexedSeries(seriesOf(sameYear), { year: 2025, month: 7 }, { year: 2025, month: 7 });
    expect(july).toHaveLength(1);
    expect(july[0].indexed).toBeCloseTo((104 / 110) * 100, 10);
  });

  it('B1 resets a large drift', () => {
    // July 100 + 50 = 150, reset in December to 75 / 75; January 37,5 + 75 = 112,5 → −25%. No reset: 100 / 150 − 1 = −33,33%.
    const prices = [100, 200, 200, 200, 200, 200, 200, 100];
    expect(returnOf([leg(0.5, 2025, 6, prices), leg(0.5, 2025, 6, flat(8))], 2026, 1)).toBeCloseTo(-0.25, 12);
  });

  it('B2 measures December on the old weights and January on the new ones', () => {
    // December 60 + 50 = 110 → +10%; reset 55 / 55; January 49,5 + 55 = 104,5 → −5%.
    const model = [leg(0.5, 2025, 11, [100, 120, 108]), leg(0.5, 2025, 11, flat(3))];
    expect(returnOf(model, 2025, 12)).toBeCloseTo(0.1, 12);
    expect(returnOf(model, 2026, 1)).toBeCloseTo(-0.05, 12);
  });

  it('B12 resets unequal weights to each one’s own target', () => {
    // 60/40. November 90 + 40, December 72 + 40 = 112, reset 67,20 / 44,80; January 73,92 + 44,80 = 118,72 → +6%.
    const model = [leg(0.6, 2025, 10, [100, 150, 120, 132]), leg(0.4, 2025, 10, flat(4))];
    expect(indexAt(model)[1]).toBeCloseTo(112, 10);
    expect(indexAt(model)[2]).toBeCloseTo(118.72, 10);
    expect(returnOf(model, 2026, 1)).toBeCloseTo(0.06, 12);
  });

  it('B3 starts at target in the first month common to every component', () => {
    // The first leg doubled before May: it must not weigh. June 50 × 1,1 + 50 = 105.
    const model = [leg(0.5, 2025, 3, [100, 150, 200, 220]), leg(0.5, 2025, 5, flat(2))];
    expect(seriesOf(model).map((r) => [r.year, r.month])).toEqual([[2025, 6]]);
    expect(returnOf(model, 2025, 6)).toBeCloseTo(0.05, 12);
  });

  it('B4 gives no series when a component has a month without a price', () => {
    expect(buildBenchmarkSeries([leg(0.5, 2025, 6, [100, 110, 120, 130]), leg(0.5, 2025, 6, [100, 100, null, 100])])).toEqual({
      ok: false,
      reason: 'gap',
    });
  });

  it('B4 treats a missing last month as a gap too', () => {
    const second = leg(0.5, 2025, 6, [100, 100, null], '2025-08-20');
    expect(buildBenchmarkSeries([leg(0.5, 2025, 6, [100, 110, 120]), second])).toEqual({ ok: false, reason: 'gap' });
  });

  it('B9 leaves a single component as its own monthly changes, resets included', () => {
    const prices = [100, 110, 99, 120, 90];
    const model = seriesOf([leg(1, 2025, 10, prices)]);
    expect(model).toHaveLength(4);
    model.forEach((r, i) => expect(r.return).toBeCloseTo((prices[i + 1] - prices[i]) / prices[i], 12));
  });

  it('B11 omits the running month when the latest prices are of different days', () => {
    // The second leg says 100 on the 10th, and 80 is its price on the 20th: 50 + 40 = 90 → −10%.
    const first = leg(0.5, 2025, 5, [100, 100, 100], '2025-07-20');
    const misaligned = buildBenchmarkSeries([first, leg(0.5, 2025, 5, [100, 100, 100], '2025-07-10')]);
    expect(misaligned).toMatchObject({ ok: true, aligned: false });
    expect(misaligned.ok && misaligned.monthlyReturns.map((r) => r.month)).toEqual([6]);

    const aligned = buildBenchmarkSeries([first, leg(0.5, 2025, 5, [100, 100, 80], '2025-07-20')]);
    expect(aligned).toMatchObject({ ok: true, aligned: true });
    expect(aligned.ok && aligned.monthlyReturns[1].return).toBeCloseTo(-0.1, 12);
  });

  it('refuses weights that are not positive or do not sum to 1', () => {
    const reasonOf = (a: number, b: number) => buildBenchmarkSeries([leg(a, 2025, 5, flat(3)), leg(b, 2025, 5, flat(3))]);
    expect(reasonOf(0.5, 0.45)).toEqual({ ok: false, reason: 'invalidWeights' });
    expect(reasonOf(1.2, -0.2)).toEqual({ ok: false, reason: 'invalidWeights' });
  });

  it('has no series without two common months', () => {
    expect(buildBenchmarkSeries([leg(0.5, 2025, 5, flat(3)), leg(0.5, 2025, 7, flat(1))])).toEqual({ ok: false, reason: 'tooShort' });
    expect(buildBenchmarkSeries([leg(0.5, 2025, 5, flat(2)), leg(0.5, 2025, 5, [null, null], '2025-06-20')])).toEqual({ ok: false, reason: 'tooShort' });
  });
});

describe('readComponentPrices', () => {
  const quotedAt = new Date('2025-07-18T20:00:00Z');
  const now = new Date('2025-07-19T12:00:00Z');
  const pricesOf = (quotes: MonthlyQuote[], at = quotedAt) =>
    Object.fromEntries([...readComponentPrices(1, { quotes, quotedAt: at, timeZone: NEW_YORK }, now).closes].map(([i, price]) => [`${monthFromIndex(i).year}-${monthFromIndex(i).month}`, price]));

  it('B8 reads the month on the exchange calendar, whatever the host', () => {
    // 1 July 00:00 in New York is still 30 June in Los Angeles; 30 June 20:00 in New York is already 1 July in UTC.
    expect(pricesOf([{ date: new Date('2025-07-01T04:00:00Z'), close: 90, adjclose: 80 }])).toEqual({ '2025-7': 80 });
    expect(pricesOf([{ date: new Date('2025-07-01T00:00:00Z'), close: 90, adjclose: 80 }])).toEqual({ '2025-6': 80 });
  });

  it('keeps the latest quote of a month, whatever the order', () => {
    const bar = { date: new Date('2025-07-01T04:00:00Z'), close: 100, adjclose: 100 };
    const live = { date: quotedAt, close: 104, adjclose: 104 };
    expect(pricesOf([bar, live])).toEqual({ '2025-7': 104 });
    expect(pricesOf([live, bar])).toEqual({ '2025-7': 104 });
  });

  it('accepts a raw close only for the live quote of the running month', () => {
    const past = { date: new Date('2025-05-01T04:00:00Z'), close: 100, adjclose: null };
    const bar = { date: new Date('2025-07-01T04:00:00Z'), close: 102, adjclose: null };
    const live = { date: quotedAt, close: 104, adjclose: null };
    expect(pricesOf([past])).toEqual({});
    expect(pricesOf([bar])).toEqual({});
    expect(pricesOf([bar, live])).toEqual({ '2025-7': 104 });
    // A live quote left behind in June, read in July, belongs to a closed month.
    const june = new Date('2025-06-27T20:00:00Z');
    expect(pricesOf([{ date: june, close: 104, adjclose: null }], june)).toEqual({});
  });

  it('ignores a price that is not one', () => {
    expect(pricesOf([{ date: new Date('2025-05-01T04:00:00Z'), close: 0, adjclose: 0 }, { date: new Date('2025-06-01T04:00:00Z'), close: null }])).toEqual({});
  });

  it('dates the latest price on the exchange day', () => {
    // 01:00 UTC on the 19th is 21:00 of the 18th in New York.
    expect(readComponentPrices(1, { quotes: [], quotedAt: new Date('2025-07-19T01:00:00Z'), timeZone: NEW_YORK }, now).lastQuoteDay).toBe('2025-07-18');
  });
});

describe('the cached copy', () => {
  const day = (iso: string) => new Date(`${iso}T15:00:00Z`);
  const months = [{ year: 2025, month: 11, return: 0.01 }, { year: 2025, month: 12, return: 0.1 }];

  it('lasts seven days within the month', () => {
    expect(isBenchmarkCopyFresh(day('2025-12-10'), day('2025-12-16'))).toBe(true);
    expect(isBenchmarkCopyFresh(day('2025-12-10'), day('2025-12-17'))).toBe(false);
  });

  it('B10 never outlives the month, on the exchange clock', () => {
    expect(isBenchmarkCopyFresh(day('2025-12-28'), day('2026-01-02'))).toBe(false);
    // 1 January 04:59 UTC is still 31 December in New York; one minute later the year is closed.
    expect(benchmarkMonthKey(new Date('2026-01-01T04:59:00Z'))).toBe('2025-12');
    expect(benchmarkMonthKey(new Date('2026-01-01T05:00:00Z'))).toBe('2026-01');
  });

  it('B10b keeps only the months closed when it was made', () => {
    expect(usableMonthsOfExpiredCopy(months, day('2025-12-28'), day('2026-01-02'))).toEqual([months[0]]);
    expect(usableMonthsOfExpiredCopy(months, day('2026-01-05'), day('2026-02-02'))).toEqual(months);
    expect(usableMonthsOfExpiredCopy(months, day('2025-12-01'), day('2025-12-28'))).toEqual(months);
  });
});
