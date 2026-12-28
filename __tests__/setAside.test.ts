/**
 * The set-aside (doc/impegni-da-pagare/README.md §§ 9.1, 9.4, IM6) on the approved cases of § 10.6: one set of rows read
 * by every place that judges a month. The numbers in the titles are the cases'. Figures invented and round.
 */

import { describe, expect, it } from 'vitest';
import type { Expense } from '@/types/expenses';
import type { BudgetItem } from '@/types/budget';
import { isSetAside, judgedMonthOf, mergeRowsById, monthsOfRange, monthRangeOf, rowsJudgedInYear, setAsideBeyond, splitJudgedRows, withSetAsideOf } from '@/lib/utils/judgedMonth';
import { estimatedSavings, resolveTrackingBudget, type TrackingBudgetReading } from '@/lib/utils/trackingBudget';
import { buildAnnualMosaic, buildBudgetMosaic, collectMosaicSpending } from '@/lib/utils/budgetMosaic';
import { describeCeilingParts, describeElsewhereLine } from '@/lib/utils/budgetMosaicNarrative';
import { buildAnnualQuota } from '@/lib/utils/annualQuota';
import { buildVoiceForecast, coveredMonths, forecastAmount, outsideBudget, type BudgetVoice } from '@/lib/utils/budgetPlan';
import { describeVoiceNote } from '@/lib/utils/budgetPlanNarrative';
import { buildSpendingTrend, readSpendingTrend, type TrendMonthPeriod } from '@/lib/utils/spendingTrend';
import { computeComparisonDelta, filterExpensesByPeriod, splitSpendingAtDate, summarizePeriodCashflow } from '@/lib/utils/tracciamentoSummary';
import { projectMonthEnd } from '@/lib/utils/spendingProjection';
import { evaluateBudgetAlerts } from '@/lib/utils/budgetUtils';
import { summarizeCeiling } from '@/lib/utils/budgetSummary';
import { buildTrendData } from '@/components/cashflow/tiles/AndamentoChart';
import { buildTrackingBudgetVerdict, describeLeftOut, describeMonthsComparison, describeSetAsideNotes, describeSpendingTrend } from '@/lib/utils/cashflowNarrative';
import { narrativeToText, type Narrative } from '@/lib/utils/narrative';

const plain = (value: string) => value.replace(/[\u00a0\u202f]/g, ' ');
const text = (narrative: Narrative) => plain(narrativeToText(narrative));
const at = (year: number, month: number, day: number) => new Date(year, month - 1, day, 12);

let nextId = 0;
function row(amount: number, date: Date, extra: Partial<Expense> = {}): Expense {
  return {
    id: `s${nextId++}`, userId: 'u1', type: amount > 0 ? 'income' : 'variable', categoryId: 'spesa', categoryName: 'Spesa',
    currency: 'EUR', amount, date, createdAt: date, updatedAt: date, ...extra,
  } as Expense;
}
const REGALI = { categoryId: 'regali', categoryName: 'Regali' };
const aside = (amount: number, date: Date, spendingMonth: string, extra: Partial<Expense> = {}) => row(amount, date, { ...REGALI, spendingMonth, ...extra });

const DEC: TrendMonthPeriod = { kind: 'month', year: 2026, month: 12 };
const APR: TrendMonthPeriod = { kind: 'month', year: 2027, month: 4 };
const DEC_31 = at(2026, 12, 31);
const APR_30 = at(2027, 4, 30);

const DECEMBER = [row(3500, at(2026, 12, 1)), row(-1100, at(2026, 12, 10), { type: 'fixed' })];
const APRIL = [row(2000, at(2027, 4, 1)), row(-1500, at(2027, 4, 5), { type: 'fixed' })];
const GIFT = aside(-100, at(2027, 1, 15), '2026-12', { notes: 'Regalo' });
const weekend = (extra: Partial<Expense> = {}, amount = -300) => aside(amount, at(2027, 4, 15), '2026-12', { notes: 'Weekend alle terme', ...extra });
const WEEKEND = weekend();
const ALL = [...DECEMBER, ...APRIL, GIFT, WEEKEND];

/** What the page hands the ceiling: the month's rows plus the ones set aside in it. */
function monthRows(rows: Expense[], period: TrendMonthPeriod): Expense[] {
  return withSetAsideOf(filterExpensesByPeriod(rows, period), rows, monthRangeOf(period).from);
}
function ceilingOf(rows: Expense[], period: TrendMonthPeriod, now: Date, ceiling = 1700): TrackingBudgetReading {
  const state = resolveTrackingBudget({ period, rows: monthRows(rows, period), now, ceiling, configKnown: true });
  if (state.kind !== 'budget') throw new Error(state.kind);
  return state.reading;
}
const totalsOf = (rows: Expense[], period: TrendMonthPeriod) => summarizePeriodCashflow(filterExpensesByPeriod(rows, period));

const REGALI_ITEM: BudgetItem = { id: 'b', kind: 'expense', scope: 'category', period: 'monthly', amount: 100, order: 0, ...REGALI };

describe('which row is set aside', () => {
  it('should hold only for a single fixed or variable row dated after the month it names', () => {
    expect(isSetAside(WEEKEND)).toBe(true);
    expect(judgedMonthOf(WEEKEND)).toBe('2026-12');
    expect(isSetAside(weekend({ type: 'debt' }))).toBe(false);
    expect(isSetAside(weekend({ isRecurring: true, recurringParentId: 'x' }))).toBe(false);
    expect(isSetAside(weekend({ spendingMonth: '2027-04' }))).toBe(false);
    expect(isSetAside(weekend({ spendingMonth: 'dicembre' }))).toBe(false);
    // The two fields never stand together: were they to, «Fuori dal budget» wins and the row has no month.
    expect(isSetAside(weekend({ excludeFromBudget: true }))).toBe(false);
    expect(judgedMonthOf(weekend({ excludeFromBudget: true }))).toBeNull();
  });

  it('should merge the two reads by id, each row once', () => {
    expect(mergeRowsById([WEEKEND, GIFT], [GIFT, DECEMBER[1]]).map((r) => r.id)).toEqual([WEEKEND.id, GIFT.id, DECEMBER[1].id]);
  });

  it('should list the months of a range across the year', () => {
    expect(monthsOfRange({ from: '2026-11', to: '2027-02' })).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
  });
});

describe('§ 10.6 — the ceiling', () => {
  it('1 — should leave 200 € in December and name the 400 in both sentences', () => {
    const reading = ceilingOf(ALL, DEC, DEC_31);
    expect(reading.remaining).toBe(200);
    expect(totalsOf(ALL, DEC)).toMatchObject({ expenses: 1100, net: 2400 });
    expect(estimatedSavings(reading)).toBe(2400);
    const verdict = buildTrackingBudgetVerdict(reading, 12);
    expect(plain(verdict.headline)).toBe('A dicembre puoi spendere ancora 200 €.');
    expect(text(verdict.sentence)).toContain('Sul tetto di 1.700 € hai speso 1.100 € e ne hai accantonati 400: restano 200 €');
    expect(text(verdict.sentence)).toContain('un risparmio di circa 2.400 €, di cui 400 € accantonati.');
  });

  it('2 — should leave 200 € in April, without the 300 € decided in December', () => {
    const reading = ceilingOf(ALL, APR, APR_30);
    expect(reading).toMatchObject({ remaining: 200, elsewhere: 300, elsewhereMonths: ['2026-12'] });
    expect(totalsOf(ALL, APR)).toMatchObject({ expenses: 1800, net: 200 });
    expect(text(buildTrackingBudgetVerdict(reading, 4).sentence)).toContain('I 300 € accantonati a dicembre non contano.');
  });

  it('3 — should say the ceiling is all taken, 50 € over, with no day', () => {
    const reading = ceilingOf(ALL, DEC, DEC_31, 1450);
    expect(reading).toMatchObject({ remaining: -50, calendarCrossingDay: null });
    const verdict = buildTrackingBudgetVerdict(reading, 12);
    expect(verdict.headline).toBe('A dicembre il tetto è già tutto impegnato.');
    expect(text(verdict.sentence)).toContain('hai speso 1.100 € e ne hai accantonati 400: sono 50 € oltre il tetto.');
  });

  it('7 — should charge the 30 € more to December and leave April as it is', () => {
    const rows = [...DECEMBER, ...APRIL, GIFT, weekend({}, -330)];
    expect(ceilingOf(rows, DEC, DEC_31)).toMatchObject({ setAside: 430, remaining: 170 });
    expect(ceilingOf(rows, APR, APR_30).remaining).toBe(200);
    expect(totalsOf(rows, APR)).toMatchObject({ expenses: 1830, net: 170 });
  });

  it('8 — should read a row brought back to December as December spending', () => {
    const rows = [...DECEMBER, ...APRIL, GIFT, row(-300, at(2026, 12, 30), { ...REGALI, type: 'fixed' })];
    expect(ceilingOf(rows, DEC, DEC_31)).toMatchObject({ spentToDate: 1400, setAside: 100, remaining: 200 });
  });

  it('9 — should leave 500 € once the Weekend is «Fuori dal budget»', () => {
    const rows = [...DECEMBER, ...APRIL, GIFT, weekend({ spendingMonth: undefined, excludeFromBudget: true })];
    expect(ceilingOf(rows, DEC, DEC_31).remaining).toBe(500);
    expect(ceilingOf(rows, APR, APR_30).remaining).toBe(200);
  });

  it('12 — should keep December as it is when a paid row goes back to May–September', () => {
    const back = weekend({ date: at(2027, 9, 30) });
    const rows = [...DECEMBER, ...APRIL, GIFT, back];
    expect(ceilingOf(rows, DEC, DEC_31)).toMatchObject({ setAside: 400, remaining: 200 });
    expect(totalsOf(rows, APR)).toMatchObject({ expenses: 1500, net: 500 });
    expect(ceilingOf(rows, APR, APR_30).remaining).toBe(200);
    const september: TrendMonthPeriod = { kind: 'month', year: 2027, month: 9 };
    expect(totalsOf(rows, september).expenses).toBe(300);
    expect(ceilingOf(rows, september, at(2027, 9, 30))).toMatchObject({ spentToDate: 0, remaining: 1700 });
  });

  it('14 — should take the calendar and the set-aside once each, in the verdict and in the mosaic', () => {
    const now = at(2026, 12, 15);
    const rows = [...DECEMBER, row(-100, at(2026, 12, 28), { type: 'fixed' }), WEEKEND];
    const reading = ceilingOf(rows, DEC, now);
    expect(reading).toMatchObject({ spentToDate: 1100, scheduled: 100, setAside: 300, remaining: 200 });
    expect(text(buildTrackingBudgetVerdict(reading, 12).sentence)).toContain('hai speso 1.100 €, ne hai 100 € in calendario e 300 accantonati: restano 200 €');
    const spending = collectMosaicSpending(monthRows(rows, DEC), now, { kind: 'month', month: '2026-12' });
    const mosaic = buildBudgetMosaic({ spending, items: [], ceiling: 1700, budgetsOn: true, scope: { kind: 'all' } });
    expect(1700 - mosaic.cells.reduce((sum, c) => sum + c.used, 0)).toBe(200);
    expect(plain(describeCeilingParts(mosaic))).toBe('di cui 100 € in calendario e 300 € accantonati');
  });

  it('15 — should estimate April at 1.500 € on the ceiling and at 200 € of savings', () => {
    const reading = ceilingOf(ALL, APR, APR_30);
    expect(reading.estimate).toBe(1500);
    expect(estimatedSavings(reading)).toBe(200);
  });

  it('should search the crossing day on what the set-aside leaves of the ceiling', () => {
    // 1.700 − 400 = 1.300: the 1.100 spent and the 250 of the 20th pass it, on the 20th.
    const rows = [...DECEMBER, row(-250, at(2026, 12, 20), { type: 'fixed' }), GIFT, WEEKEND];
    const reading = ceilingOf(rows, DEC, at(2026, 12, 15));
    expect(reading).toMatchObject({ remaining: -50, calendarCrossingDay: 20 });
  });

  it('should land once, without a ceiling, what an earlier month set aside', () => {
    // 15 April: 300 variable set aside and paid, 150 variable. 150/15×30 + 300 = 600, against 900 at the plain pace.
    const rows = [row(-150, at(2027, 4, 3)), WEEKEND];
    expect(projectMonthEnd(splitSpendingAtDate(rows, at(2027, 4, 15), { setAsideOnce: true }), 15, 30)).toBe(600);
    expect(projectMonthEnd(splitSpendingAtDate(rows, at(2027, 4, 15)), 15, 30)).toBe(900);
  });
});

describe('§ 10.6 — the mosaic and the annual budgets', () => {
  const december = (items: BudgetItem[], over: Partial<Parameters<typeof buildBudgetMosaic>[0]> = {}) =>
    buildBudgetMosaic({
      spending: collectMosaicSpending(monthRows(ALL, DEC), DEC_31, { kind: 'month', month: '2026-12' }),
      items, ceiling: 1700, budgetsOn: true, scope: { kind: 'all' }, ...over,
    });

  it('4 — should keep Regali out of the red and hold the 400 € in a cell of its own', () => {
    const mosaic = december([REGALI_ITEM]);
    expect(mosaic.cells.find((c) => c.categoryId === 'regali')).toMatchObject({ used: 0, over: 0 });
    expect(mosaic.cells.find((c) => c.kind === 'setAside')).toMatchObject({ label: 'Accantonati', used: 400, setAside: 400, drillable: false });
  });

  it('should have no such cell without a ceiling, in a type or inside a category', () => {
    const has = (mosaic: ReturnType<typeof december>) => mosaic.cells.some((c) => c.kind === 'setAside');
    expect(has(december([], { ceiling: null }))).toBe(false);
    expect(has(december([], { scope: { kind: 'type', type: 'fixed' } }))).toBe(false);
    expect(has(december([], { scope: { kind: 'category', categoryId: 'spesa' } }))).toBe(false);
  });

  it('should list under April what December set aside, without a cell', () => {
    const spending = collectMosaicSpending(monthRows(ALL, APR), APR_30, { kind: 'month', month: '2027-04' });
    expect(spending.categories.map((c) => c.id)).toEqual(['spesa']);
    expect(plain(describeElsewhereLine(spending.elsewhere, '2027-04') ?? '')).toBe('Weekend alle terme 300 €: accantonati a dicembre.');
  });

  it('4 — should use an annual Regali for 400 € in 2026 and for nothing in 2027', () => {
    const annual: BudgetItem = { ...REGALI_ITEM, period: 'annual', amount: 400 };
    const cell = (year: number, now: Date) => buildAnnualMosaic(collectMosaicSpending(rowsJudgedInYear(ALL, year), now, { kind: 'year' }), [annual])[0];
    expect(cell(2026, DEC_31)).toMatchObject({ used: 400, spent: 0, setAside: 400, over: 0 });
    expect(cell(2027, APR_30)).toMatchObject({ used: 0, setAside: 0 });
    const quota = buildAnnualQuota(ALL, [annual], 2026, 12, DEC_31, { lit: true });
    expect(quota?.months[11]).toMatchObject({ spent: 0, setAside: 400, used: 400 });
    // Read from April 2027, once both are paid, December 2026 has spent them.
    expect(buildAnnualQuota(ALL, [annual], 2026, 12, APR_30, { lit: true })?.months[11]).toMatchObject({ spent: 400, setAside: 0 });
  });
});

describe('§ 10.6 — the budget plan', () => {
  const VOICE: BudgetVoice = { kind: 'expense', scope: 'category', categoryId: 'regali' };
  const forecast = (rows: Expense[], now: Date) => buildVoiceForecast(VOICE, { rows, now });

  it('5 — should stay out of the 2027 plan and raise the ordinary spending from January by a twelfth', () => {
    const history = Array.from({ length: 12 }, (_, i) => row(-1000, at(2026, i + 1, 10)));
    const rows = [...history, GIFT, WEEKEND];
    const inDecember = forecast(rows, at(2026, 12, 20));
    expect(inDecember).toMatchObject({ singlesAhead: 0, promised: 0, forecast: 0 });
    expect(describeVoiceNote(inDecember, 12, null)?.text ?? '').not.toContain('promess');
    const inJanuary = forecast(rows, at(2027, 1, 10));
    expect(inJanuary).toMatchObject({ singlesAhead: 0, promised: 0 });
    expect(inJanuary.ordinaryMonthly).toBeCloseTo(33.33, 2);
  });

  it('13 — should carry November 2027 whole in the plan of 2027 and leave 2028 empty', () => {
    const rows = [aside(-600, at(2028, 2, 10), '2027-11')];
    const inNovember = forecast(rows, at(2027, 11, 15));
    expect(inNovember).toMatchObject({ spentInClosedMonths: 0, singlesAhead: 600, promised: 600, forecast: 600, spentToDate: 600 });
    expect(forecastAmount(inNovember, 'monthly', 2)).toBe(300);
    expect(forecast(rows, at(2027, 12, 15))).toMatchObject({ singlesAhead: 0, promised: 0 });
    // Paid early: the field is gone and October holds it.
    expect(forecast([row(-600, at(2027, 10, 10), REGALI)], at(2027, 11, 15)).spentInClosedMonths).toBe(600);
  });

  it('should call a closed month «Già spesi o accantonati» while a part is unpaid', () => {
    const closed = forecast([aside(-600, at(2028, 2, 10), '2027-10'), row(-50, at(2027, 9, 10), REGALI)], at(2027, 11, 15));
    expect(closed).toMatchObject({ spentInClosedMonths: 650, setAsideInClosedMonths: 600 });
    expect(describeVoiceNote(closed, 2, null, { amount: 500, period: 'annual' })?.text).toContain('Già spesi o accantonati');
  });

  it('17 — should count December as a month of history for the only row it set aside', () => {
    const only = [WEEKEND];
    expect(forecast(only, at(2027, 1, 10))).toMatchObject({ months: 1, ordinaryMonthly: 300 });
    // The income proposal keeps counting the dates.
    expect(coveredMonths(only, at(2027, 1, 10))).toBe(0);
  });

  it('18 — should leave what is «Fuori dal budget» on its date', () => {
    expect(outsideBudget({ rows: [row(-900, at(2027, 3, 10), { excludeFromBudget: true })], now: at(2026, 12, 20) })).toBe(900);
  });
});

describe('§ 10.6 — Andamento and the change', () => {
  /** Eleven closed months of 1.120 € before December 2026. */
  const NORMAL = Array.from({ length: 11 }, (_, i) => row(-1120, at(2026, i + 1, 5)));
  const AFTER = at(2027, 5, 15);

  it('6 — should judge a closed December at 1.500 €, 380 € over a normal month', () => {
    const trend = buildSpendingTrend([...NORMAL, ...ALL], DEC, at(2027, 1, 10));
    const reading = readSpendingTrend(trend, trend.comparisons[0]);
    expect(reading).toMatchObject({ spent: 1100, setAside: 400 });
    expect(text(describeSpendingTrend(reading))).toBe("A dicembre hai speso 1.100 € e ne hai accantonati 400: 380 € in più di un mese normale sull'intero mese.");
    expect(trend.spent[29]).toBe(1100);
    expect(trend.spent[30]).toBe(1500);
    expect(text(describeMonthsComparison(trend.monthsComparison!))).toContain('A dicembre hai speso 1.100 € e ne hai accantonati 400, 380 € in più della media.');
  });

  it('6 — should judge April at 1.500 €, naming the 300 € of December', () => {
    const trend = buildSpendingTrend(ALL, APR, AFTER);
    const reading = readSpendingTrend(trend, trend.comparisons[0]);
    expect(trend.spent[29]).toBe(1500);
    expect(trend.actualCurve?.[29]).toBe(1800);
    expect(text(describeSpendingTrend(reading))).toContain('Ad aprile hai speso 1.800 €, di cui 300 € accantonati a dicembre. Senza, ');
  });

  // Codex on PR #410: the six findings on Andamento, one test each.
  it('17 — should count as history a month known only for what it set aside', () => {
    const rows = [aside(-300, at(2027, 4, 15), '2026-12'), row(-500, at(2027, 1, 10))];
    const previous = buildSpendingTrend(rows, { kind: 'month', year: 2027, month: 1 }, at(2027, 1, 20)).comparisons[1];
    expect(previous).toMatchObject({ available: true, total: 300 });
  });

  it('should end the dotted line on the real spending, without what the month set aside', () => {
    const rows = [...ALL, row(-200, at(2026, 12, 20), { excludeFromBudget: true })];
    const trend = buildSpendingTrend(rows, DEC, AFTER);
    expect(trend.spent[30]).toBe(1500);
    expect(trend.actualCurve?.[30]).toBe(1300);
    expect(readSpendingTrend(trend, null).spent).toBe(1300);
    // Beside the rows an earlier month set aside, too: 1.500 of its own and the 300 of December.
    const april = buildSpendingTrend([...ALL, aside(-50, at(2027, 6, 10), '2027-04')], APR, AFTER);
    expect([april.spent[29], april.actualCurve?.[29]]).toEqual([1550, 1800]);
    // With nothing left out the area is the real spending already: no second line.
    expect(buildSpendingTrend(ALL, DEC, AFTER).actualCurve).toBeNull();
  });

  it('should draw the set-aside of the last day as a step, and keep it apart from the spending', () => {
    const running = buildTrendData(buildSpendingTrend(ALL, DEC, DEC_31), null);
    expect(running.map((d) => d.calendar).filter((v) => v !== null)).toEqual([1100, 1500]);
    expect(running[30]).toMatchObject({ spent: 1100, aside: 0 });
    expect(buildTrendData(buildSpendingTrend(ALL, DEC, AFTER), null)[30]).toMatchObject({ spent: 1500, aside: 400 });
  });

  it('should give to today’s figure only the reasons of the rows already paid', () => {
    const rows = [...ALL, row(-100, at(2027, 4, 5), { excludeFromBudget: true })];
    const trend = buildSpendingTrend(rows, APR, at(2027, 4, 10));
    expect(text(describeSpendingTrend(readSpendingTrend(trend, trend.comparisons[0])))).toContain('di cui 100 € fuori dal budget. ');
    expect(trend.leftOutReason).toEqual({ excluded: true, setAsideIn: ['2026-12'] });
  });

  it('should name both reasons together', () => {
    const rows = [...ALL, row(-200, at(2027, 4, 20), { excludeFromBudget: true })];
    const trend = buildSpendingTrend(rows, APR, AFTER);
    expect(text(describeSpendingTrend(readSpendingTrend(trend, trend.comparisons[0])))).toContain('di cui 500 € fuori dal budget o accantonati in altri mesi');
  });

  it('16 — should keep the set-aside out of the comparison on 31 December and in it from 1 January', () => {
    const rows = [row(-1500, at(2026, 11, 10)), ...DECEMBER, GIFT, WEEKEND];
    const read = (now: Date) => {
      const trend = buildSpendingTrend(rows, DEC, now);
      return { trend, reading: readSpendingTrend(trend, trend.comparisons[1]) };
    };
    const last = read(DEC_31);
    expect(last.reading.comparison?.delta).toBe(-400);
    // «Già in calendario» until the month closes.
    expect(last.trend.scheduledTotal).toBe(400);
    expect(read(at(2027, 1, 1)).reading.comparison?.delta).toBe(0);
    expect(computeComparisonDelta(rows, DEC, DEC_31)?.expenses).toBeCloseTo((-400 / 1500) * 100, 5);
    const closed = computeComparisonDelta(rows, DEC, at(2027, 1, 1));
    expect(closed?.expenses).toBe(0);
    expect(describeLeftOut(0, closed).without).toBe('contando gli accantonati');
  });

  it('should leave the set-aside of a shorter month out of both sides while March runs', () => {
    // February sets 400 € aside, on its 28th day: from 28 March on they must not weigh on one side alone.
    const rows = [row(-1000, at(2027, 2, 5)), aside(-400, at(2027, 6, 10), '2027-02'), row(-1000, at(2027, 3, 5)), row(-1000, at(2027, 1, 5))];
    const trend = buildSpendingTrend(rows, { kind: 'month', year: 2027, month: 3 }, at(2027, 3, 30));
    for (const comparison of trend.comparisons.slice(0, 2)) {
      expect(readSpendingTrend(trend, comparison).comparison?.delta).toBe(0);
    }
    // On the axis they stand on the last day, the 31st, not on February's own.
    expect(trend.comparisons[1].series?.slice(27)).toEqual([1000, 1000, 1000, 1400]);
    expect(trend.monthsComparison).toMatchObject({ average: 1000, current: { value: 1000, setAside: 0 } });
  });

  it('should count a row inside the year that both set it aside and paid it', () => {
    const rows = [row(-1000, at(2026, 2, 5)), aside(-300, at(2027, 6, 10), '2027-02'), row(-700, at(2027, 2, 5))];
    const delta = computeComparisonDelta(rows, { kind: 'year', year: 2027 }, at(2028, 1, 10));
    expect(delta).toMatchObject({ expenses: 0, leftOut: { current: 0 }, setAside: { current: 0 } });
  });

  it('20 — should say the real spending with no comparison while the read is missing', () => {
    const rows = [...NORMAL, ...DECEMBER, ...APRIL, WEEKEND];
    const trend = buildSpendingTrend(rows, APR, AFTER, undefined, false);
    expect(trend.comparisons.every((c) => !c.available)).toBe(true);
    expect(trend).toMatchObject({ monthsComparison: null, months: [], actualCurve: null, leftOut: { spent: 0, scheduled: 0 } });
    expect(text(describeSpendingTrend(readSpendingTrend(trend, null)))).toBe('Ad aprile hai speso 1.800 €. Il confronto con gli altri mesi ora non è disponibile.');
    // 1.800 € are over the 1.700 € only for the 300 € of December: with no judgement there is no ceiling to pass.
    const running = (complete: boolean) => readSpendingTrend(buildSpendingTrend(rows, APR, APR_30, undefined, complete), null, 1700).cap;
    expect([running(true), running(false)]).toEqual([1700, null]);
    const delta = computeComparisonDelta(rows, APR, AFTER, false);
    expect(delta?.expenses).toBeNull();
    expect(delta?.leftOut).toBeUndefined();
  });
});

describe('§ 10.6 — the notes and what does not change', () => {
  const plainNotes = (input: Parameters<typeof describeSetAsideNotes>[0]) => {
    const notes = describeSetAsideNotes(input);
    return [notes.expenses && plain(notes.expenses), notes.savings && plain(notes.savings)];
  };

  it('should follow the table of the notes', () => {
    expect(plainNotes({ setAside: 400, paid: 0, elsewhere: 0, savings: 2400 })).toEqual(['più 400 € accantonati', 'di cui 400 € accantonati']);
    expect(plainNotes({ setAside: 400, paid: 0, elsewhere: 0, savings: 200 })).toEqual(['più 400 € accantonati', '400 € accantonati']);
    expect(plainNotes({ setAside: 400, paid: 100, elsewhere: 0, savings: 2400 })[1]).toBe('di cui 400 € accantonati, 100 già spesi');
    expect(plainNotes({ setAside: 400, paid: 400, elsewhere: 0, savings: 2400 })[1]).toBe('di cui 400 € accantonati, poi spesi');
    expect(plainNotes({ setAside: 0, paid: 0, elsewhere: 300, savings: 200 })).toEqual([null, '300 € erano già accantonati']);
    expect(plainNotes({ setAside: 0, paid: 0, elsewhere: 0, savings: 200 })).toEqual([null, null]);
  });

  it('should read those amounts from the rows of December and of April', () => {
    expect(setAsideBeyond(ALL, monthRangeOf(DEC)).map((r) => r.id)).toEqual([GIFT.id, WEEKEND.id]);
    expect(splitJudgedRows(filterExpensesByPeriod(ALL, APR), monthRangeOf(APR))).toMatchObject({ leftOut: 300, elsewhere: 300 });
  });

  it('10, 19 — should leave the totals and the shared alerts on the money', () => {
    const without = ALL.map((r) => ({ ...r, spendingMonth: undefined }));
    for (const period of [DEC, APR]) expect(totalsOf(ALL, period)).toEqual(totalsOf(without, period));
    // The periodic emails read these: April is still 100 € over its ceiling.
    const alerts = evaluateBudgetAlerts([], 1700, ALL, [80], APR_30);
    expect(alerts[0]).toMatchObject({ level: 'exceeded', spent: 1800 });
    expect(alerts).toEqual(evaluateBudgetAlerts([], 1700, without, [80], APR_30));
    // «Centri di costo» reads the ceiling through this one.
    expect(summarizeCeiling(1700, filterExpensesByPeriod(ALL, APR), APR_30)).toMatchObject({ spent: 1800, overBy: 100 });
    expect(collectMosaicSpending(ALL, APR_30)).toEqual(collectMosaicSpending(without, APR_30));
  });
});
