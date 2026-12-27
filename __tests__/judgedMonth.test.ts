/**
 * «Il mese giudicato senza Fuori dal budget» (doc/impegni-da-pagare/README.md §§ 9.3, 10.5, IM5): the approved
 * reference cases, on lib/utils/judgedMonth.ts and on the two readers that compare spending (spendingTrend.ts,
 * the change in tracciamentoSummary.ts). Figures invented and round (WORKFLOW.md § 1 rule 7).
 */

import { describe, expect, it } from 'vitest';
import type { Expense } from '@/types/expenses';
import { isLeftOutOfJudgement, isNamedAmount, splitJudgedRows } from '@/lib/utils/judgedMonth';
import { buildSpendingTrend, readSpendingTrend, type TrendMonthPeriod } from '@/lib/utils/spendingTrend';
import { computeJudgedDelta, filterExpensesByPeriod, summarizePeriodCashflow, summarizeScheduled } from '@/lib/utils/tracciamentoSummary';
import {
  buildCashflowVerdict,
  describeLeftOut,
  describeMonthsComparison,
  describeSpendingTrend,
} from '@/lib/utils/cashflowNarrative';
import { narrativeToText as rawText, type Narrative } from '@/lib/utils/narrative';

const text = (narrative: Narrative) => rawText(narrative).replace(/[\u00a0\u202f]/g, ' ');
const plain = (value: string | null) => value?.replace(/[\u00a0\u202f]/g, ' ') ?? null;

const at = (year: number, month: number, day: number) => new Date(year, month - 1, day, 12);

let nextId = 0;
function row(amount: number, date: Date, overrides: Partial<Expense> = {}): Expense {
  return {
    id: `r${nextId++}`,
    userId: 'u1',
    type: amount > 0 ? 'income' : 'variable',
    categoryId: 'c',
    categoryName: 'Spesa',
    currency: 'EUR',
    amount,
    date,
    createdAt: date,
    updatedAt: date,
    ...overrides,
  } as Expense;
}
const out = (amount: number, date: Date) => row(amount, date, { excludeFromBudget: true });

const APRIL: TrendMonthPeriod = { kind: 'month', year: 2027, month: 4 };
const MAY: TrendMonthPeriod = { kind: 'month', year: 2027, month: 5 };

/** April 2026 → February 2027: ten months of 1500 and August 2026 of 2700, 1200 of them out; March 2027: 1500. */
const HISTORY: Expense[] = [
  ...[4, 5, 6, 7, 9, 10, 11, 12].map((month) => row(-1500, at(2026, month, 10))),
  row(-1500, at(2027, 1, 10)),
  row(-1500, at(2027, 2, 10)),
  row(-1500, at(2026, 8, 10)),
  out(-1200, at(2026, 8, 12)),
  row(-1500, at(2027, 3, 10)),
];
const APRIL_ROWS = [row(2000, at(2027, 4, 1)), row(-1500, at(2027, 4, 5)), out(-300, at(2027, 4, 12))];

describe('judgedMonth', () => {
  it('should leave out only the spending marked «Fuori dal budget»', () => {
    expect(isLeftOutOfJudgement(out(-10, at(2027, 4, 1)))).toBe(true);
    expect(isLeftOutOfJudgement(row(-10, at(2027, 4, 1)))).toBe(false);
    // A category moved to income keeps the flag on the row: income never passes through here.
    expect(isLeftOutOfJudgement(row(10, at(2027, 4, 1), { excludeFromBudget: true }))).toBe(false);
  });

  it('should return the judged rows and the euros left out', () => {
    const split = splitJudgedRows(APRIL_ROWS);
    expect(split.judged).toHaveLength(2);
    expect(split.leftOut).toBe(300);
  });

  it('should not name an amount that prints as zero euro', () => {
    expect(isNamedAmount(0.4)).toBe(false);
    expect(isNamedAmount(0.5)).toBe(true);
  });
});

describe('§ 10.5 — the mean of «Andamento del mese»', () => {
  it('should bring the month with the exceptional spending back into twelve normal months (case 1)', () => {
    const trend = buildSpendingTrend([...HISTORY, ...APRIL_ROWS], APRIL, at(2027, 5, 15));
    const average = trend.comparisons[0];
    expect(average.months).toBe(12);
    expect(average.total).toBe(1500);
    expect(trend.months.some((m) => m.outOfScale)).toBe(false);
  });

  it('should read a closed April as a normal month (case 2)', () => {
    const trend = buildSpendingTrend([...HISTORY, ...APRIL_ROWS], APRIL, at(2027, 5, 15));
    const reading = readSpendingTrend(trend, trend.comparisons[0]);
    // 1500 + 300 = 1800 spent; judged 1500 − mean 1500 = 0.
    expect(reading.spent).toBe(1800);
    expect(reading.comparison?.delta).toBe(0);
    expect(text(describeSpendingTrend(reading))).toBe("Ad aprile hai speso 1.800 €, di cui 300 € fuori dal budget. Senza, sei come un mese normale sull'intero mese.");
    // The dotted line ends on the money, the area on the judgement.
    expect(trend.actualCurve?.[29]).toBe(1800);
    expect(trend.spent[29]).toBe(1500);
  });

  it('should say a running month up to today, with and without a gap', () => {
    const level = buildSpendingTrend([...HISTORY, ...APRIL_ROWS], APRIL, at(2027, 4, 25));
    expect(text(describeSpendingTrend(readSpendingTrend(level, level.comparisons[0])))).toBe(
      'Al 25 aprile hai speso 1.800 €, di cui 300 € fuori dal budget. Senza, sei come un mese normale agli stessi giorni. Un mese normale chiude a 1.500 €.',
    );
    // 1500 + 120 = 1620 judged, against 1500.
    const above = buildSpendingTrend([...HISTORY, ...APRIL_ROWS, row(-120, at(2027, 4, 20))], APRIL, at(2027, 4, 25));
    expect(text(describeSpendingTrend(readSpendingTrend(above, above.comparisons[0])))).toBe(
      'Al 25 aprile hai speso 1.920 €, di cui 300 € fuori dal budget. Senza, sono 120 € in più di un mese normale agli stessi giorni. Un mese normale chiude a 1.500 €.',
    );
  });

  it('should set April beside months judged the same way («Mesi a confronto»)', () => {
    const trend = buildSpendingTrend([...HISTORY, ...APRIL_ROWS], APRIL, at(2027, 4, 25));
    const comparison = trend.monthsComparison!;
    expect(comparison.current).toMatchObject({ value: 1500, leftOut: 300 });
    expect(comparison.high.value).toBe(1500);
    expect(text(describeMonthsComparison(comparison))).toContain('Al 25 aprile hai speso 1.500 € senza i 300 € fuori dal budget, come la media.');
  });

  it('should keep a row still in the calendar out of the named amount and on the dotted line', () => {
    const rows = [...HISTORY, row(-1500, at(2027, 4, 5)), out(-300, at(2027, 4, 28))];
    const trend = buildSpendingTrend(rows, APRIL, at(2027, 4, 25));
    expect(trend.leftOut).toEqual({ spent: 0, scheduled: 300 });
    expect(trend.scheduledTotal).toBe(0);
    expect(trend.actualCurve?.[29]).toBe(1800);
    expect(text(describeSpendingTrend(readSpendingTrend(trend, trend.comparisons[0])))).not.toContain('fuori dal budget');
  });

  it('should name the calendar of a future month whole, with the part left out', () => {
    const trend = buildSpendingTrend([...HISTORY, out(-300, at(2027, 5, 3))], MAY, at(2027, 4, 25));
    expect(text(describeSpendingTrend(readSpendingTrend(trend, trend.comparisons[0])))).toContain('A maggio ci sono già 300 € di spese in calendario, di cui 300 € fuori dal budget.');
  });

  it('should draw no dotted line without a row left out (case 7)', () => {
    const trend = buildSpendingTrend([...HISTORY.filter((r) => !r.excludeFromBudget)], APRIL, at(2027, 4, 25));
    expect(trend.actualCurve).toBeNull();
    expect(trend.leftOut).toEqual({ spent: 0, scheduled: 0 });
  });
});

describe('§ 10.5 — the change in spending', () => {
  const rows = [...HISTORY, ...APRIL_ROWS, row(-1500, at(2027, 5, 10))];
  const of = (month: number) => filterExpensesByPeriod(rows, { kind: 'month', year: 2027, month });

  it('should read April against March without the 300 € (case 3: 0% instead of +20%)', () => {
    const delta = computeJudgedDelta(of(4), of(3));
    expect(delta.expenses).toBe(0);
    const words = describeLeftOut(splitJudgedRows(of(4)).leftOut, delta);
    expect([plain(words.ofWhich), words.without]).toEqual(['di cui 300 € fuori dal budget', 'senza quelli']);
  });

  it('should read May against April without them (case 4: 0% instead of −16,7%)', () => {
    const delta = computeJudgedDelta(of(5), of(4));
    expect(delta.expenses).toBe(0);
    // Only the comparison side had one: no amount, the figure is not about it.
    expect(describeLeftOut(splitJudgedRows(of(5)).leftOut, delta)).toEqual({ ofWhich: null, without: 'senza le spese fuori dal budget' });
  });

  it('should say nothing when neither side had one (case 7)', () => {
    const delta = computeJudgedDelta(of(3), of(2));
    expect(describeLeftOut(0, delta)).toEqual({ ofWhich: null, without: null });
    // The sentence is the one written before IM5, word for word.
    const verdict = buildCashflowVerdict({
      period: { kind: 'month', year: 2027, month: 3 },
      now: at(2027, 5, 15),
      totals: summarizePeriodCashflow(of(3)),
      delta,
      scheduled: summarizeScheduled(of(3), at(2027, 5, 15)),
      leftOut: { period: 0, lived: 0 },
    });
    expect(text(verdict.sentence)).toBe('A marzo nessuna entrata: spese 1.500 €, invariate su febbraio.');
    const trend = buildSpendingTrend(HISTORY, { kind: 'month', year: 2027, month: 3 }, at(2027, 5, 15));
    expect(text(describeSpendingTrend(readSpendingTrend(trend, trend.comparisons[1])))).toBe("A marzo hai speso 1.500 €, come febbraio sull'intero mese.");
  });

  it('should print no percentage against a month made only of rows left out (case 8)', () => {
    const march = [out(-300, at(2027, 3, 5))];
    const april = [row(-1500, at(2027, 4, 5))];
    const delta = computeJudgedDelta(april, march);
    expect(delta.expenses).toBeNull();
    // March keeps its money and is still a month of the trend.
    expect(summarizePeriodCashflow(march).expenses).toBe(300);
    const trend = buildSpendingTrend([...march, ...april], APRIL, at(2027, 4, 25));
    expect(trend.comparisons[1]).toMatchObject({ id: 'precedente', available: true, total: 0 });
  });

  it('should carry the note into the verdict, on the real totals', () => {
    const period = { kind: 'month', year: 2027, month: 4 } as const;
    const verdict = buildCashflowVerdict({
      period,
      now: at(2027, 5, 15),
      totals: summarizePeriodCashflow(of(4)),
      delta: computeJudgedDelta(of(4), of(3)),
      scheduled: { count: 0, expenses: 0, income: 0, throughMonth: null },
      leftOut: { period: 300, lived: 300 },
    });
    expect(text(verdict.sentence)).toContain('spese 1.800 € (di cui 300 € fuori dal budget); senza quelli, invariate su marzo.');
  });
});

// Codex's diff review of IM5, blocker 1: the change reads only the days lived, so it cannot open with «senza quelli»
// after a «di cui» that also names rows still ahead. Today 15/04: March 1–15 1.000; April to date 900 + 100 out;
// 300 out on the 28th and 200 on the 29th. Change (900 − 1.000) / 1.000 = −10%, with 100 left out, «di cui» 400.
describe('the change when rows left out are still ahead', () => {
  const april = { kind: 'month', year: 2027, month: 4 } as const;
  const now = at(2027, 4, 15);
  const march = [row(-1000, at(2027, 3, 5))];
  const lived = [row(-900, at(2027, 4, 5)), out(-100, at(2027, 4, 10))];
  const ahead = [out(-300, at(2027, 4, 28)), row(-200, at(2027, 4, 29))];
  const delta = computeJudgedDelta(lived, march);

  it('should name the period amount and open the change with the generic words', () => {
    expect(delta.expenses).toBeCloseTo(-10, 5);
    const words = describeLeftOut(splitJudgedRows([...lived, ...ahead]).leftOut, delta);
    expect([plain(words.ofWhich), words.without]).toEqual(['di cui 400 € fuori dal budget', 'senza le spese fuori dal budget']);
  });

  it('should say nothing before the change when every row left out is still ahead', () => {
    const none = computeJudgedDelta([lived[0]], march);
    const words = describeLeftOut(splitJudgedRows([lived[0], ...ahead]).leftOut, none);
    expect([plain(words.ofWhich), words.without]).toEqual(['di cui 300 € fuori dal budget', null]);
  });

  it('should keep «senza quelli» in the verdict, whose figure is the lived part', () => {
    const rows = [...lived, ...ahead];
    const verdict = buildCashflowVerdict({
      period: april,
      now,
      totals: summarizePeriodCashflow(rows),
      delta,
      scheduled: summarizeScheduled(rows, now),
      leftOut: { period: 400, lived: 100 },
    });
    expect(text(verdict.sentence)).toContain('(di cui 100 € fuori dal budget); senza quelli, in calo del 10,0%');
  });

  // A running year compares to the END of today's month: the window holds more than the lived part named.
  it('should not say «senza quelli» in a running year whose window reaches past today', () => {
    const year = { kind: 'year', year: 2027 } as const;
    const current = [...lived, ...ahead];
    const rows = [...current, row(-500, at(2027, 8, 1))];
    const verdict = buildCashflowVerdict({
      period: year,
      now,
      totals: summarizePeriodCashflow(rows),
      delta: computeJudgedDelta(current, march),
      scheduled: summarizeScheduled(rows, now),
      leftOut: { period: 400, lived: 100 },
    });
    expect(text(verdict.sentence)).toContain('(di cui 100 € fuori dal budget); senza le spese fuori dal budget, ');
  });
});

describe('the future month and the small amounts', () => {
  // Ordinary 1.000 + 200 judged, 300 + 100 left out: all in a month not yet started.
  it('should hold the identities of a month ahead', () => {
    const rows = [row(-1000, at(2027, 5, 5)), out(-300, at(2027, 5, 6)), row(-200, at(2027, 5, 20)), out(-100, at(2027, 5, 21))];
    const trend = buildSpendingTrend([...HISTORY, ...rows], MAY, at(2027, 4, 25));
    const reading = readSpendingTrend(trend, trend.comparisons[0]);
    expect(trend.spent).toEqual([]);
    expect(trend.scheduledTotal).toBe(1200);
    expect(trend.leftOut).toEqual({ spent: 0, scheduled: 400 });
    expect(trend.actualCurve?.[30]).toBe(1600);
    expect(reading).toMatchObject({ spent: 0, scheduled: 1600, leftOut: 400 });
  });

  it('should draw the dotted line for an amount too small to be named', () => {
    const trend = buildSpendingTrend([...HISTORY, row(-100, at(2027, 4, 5)), out(-0.4, at(2027, 4, 6))], APRIL, at(2027, 4, 25));
    expect(trend.actualCurve?.[29]).toBeCloseTo(100.4, 5);
  });
});

describe('§ 10.5 — the savings stay money (D-IM26)', () => {
  it('should keep 200 € and 10% with the 300 € inside the spending (case 5, D-IM35)', () => {
    const totals = summarizePeriodCashflow(APRIL_ROWS);
    expect(totals.net).toBe(200);
    expect(totals.savingsRate).toBeCloseTo(10, 5);
    expect(plain(describeLeftOut(splitJudgedRows(APRIL_ROWS).leftOut, null).ofWhich)).toBe('di cui 300 € fuori dal budget');
    // With a 300 € refund the income holds it: 500 of 2300 = 21,7%.
    const refunded = [...APRIL_ROWS, row(300, at(2027, 4, 20))];
    expect(summarizePeriodCashflow(refunded).net).toBe(500);
    expect(summarizePeriodCashflow(refunded).savingsRate).toBeCloseTo(21.739, 2);
    expect(splitJudgedRows(refunded).leftOut).toBe(300);
  });

  it('should leave a month that spent more than it earned in deficit (case 6)', () => {
    const rows = [row(2000, at(2027, 4, 1)), row(-1500, at(2027, 4, 5)), out(-800, at(2027, 4, 12))];
    expect(summarizePeriodCashflow(rows).net).toBe(-300);
    const verdict = buildCashflowVerdict({
      period: { kind: 'month', year: 2027, month: 4 },
      now: at(2027, 5, 15),
      totals: summarizePeriodCashflow(rows),
      delta: null,
      scheduled: summarizeScheduled(rows, at(2027, 5, 15)),
      leftOut: { period: 800, lived: 800 },
    });
    expect([verdict.headline, verdict.tone]).toEqual(['Ad aprile hai speso più di quanto è entrato.', 'negative']);
  });
});
