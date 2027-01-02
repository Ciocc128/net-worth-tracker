import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * REN1, stage 2 (doc/rendimenti-review/ren1.md § 3.3, cases A05, K6, K7, K9): a payment of the registry and the income
 * typed by hand for it. Figures are invented and round; each expected value is worked out in the comment.
 */

vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));
vi.mock('@/lib/services/expenseService', () => ({}));
vi.mock('@/lib/services/snapshotService', () => ({}));
vi.mock('@/lib/services/assetAllocationService', () => ({}));
vi.mock('@/lib/services/dividendReceiptsService', () => ({}));

import { calculatePerformanceForPeriod } from '@/lib/services/performanceService';
import { resolvePerformanceBase } from '@/lib/utils/performanceBase';
import { externalFlowOf } from '@/lib/utils/cashFlowMap';
import { returnFlowTokens, sumDistributions, type ReturnFlowContext } from '@/lib/utils/returnFlows';
import { measuredExpenses, measuredInputs, type CapturedRow, type RunningMonthCapture, type WaitingRow } from '@/lib/utils/runningMonth';
import { findIncomeReviewCases, incomeVersion, matchDifferenceCents, receiptVersion, type MatchableReceipt } from '@/lib/utils/incomeMatching';
import type { Asset, MonthlySnapshot } from '@/types/assets';
import type { Expense } from '@/types/expenses';
import type { PeriodMonth } from '@/types/performance';

const DIV = 'div';
const NOW = new Date('2026-05-05T10:00:00Z');
const at = (day: string) => new Date(`${day}T10:00:00Z`);
const month = (m: number, cash: number, withDetail = true): MonthlySnapshot => ({
  userId: 'u', year: 2026, month: m, totalNetWorth: cash, liquidNetWorth: cash, illiquidNetWorth: 0, byAssetClass: {}, assetAllocation: {},
  createdAt: at(`2026-0${m}-28`),
  // The bond is worth nothing in these cases: it is there because a payer must have been observed.
  ...(withDetail ? { byAsset: [
    { assetId: 'conto', ticker: 'conto', name: 'conto', quantity: cash - 100, price: 1, totalValue: cash - 100 },
    { assetId: 'btp', ticker: 'btp', name: 'btp', quantity: 1, price: 100, totalValue: 100 },
  ] } : {}),
}) as unknown as MonthlySnapshot;
const asset = (id: string, extra: object) => ({ id, userId: 'u', name: id, ticker: id, currency: 'EUR', quantity: 1, currentPrice: 1, ...extra }) as unknown as Asset;
// The house keeps the base a subset, so that detailed months are measured (M) and the others estimated (C).
const ASSETS = [asset('conto', { type: 'cash', assetClass: 'cash' }), asset('btp', { type: 'bond', assetClass: 'bonds' }),
  asset('casa', { type: 'realestate', assetClass: 'realestate', allocationRole: 'excluded' })];
const receipt = (id: string, day: string, extra: Partial<MatchableReceipt> = {}): MatchableReceipt =>
  ({ id, assetId: 'btp', assetName: 'BTP Ghiandaia', dividendType: 'coupon', paymentDate: at(day), currency: 'EUR', grossAmount: 50, taxAmount: 13, netAmount: 37, ...extra });
const income = (id: string, day: string, amount: number, extra: Partial<Expense> = {}): Expense =>
  ({ id, userId: 'u', type: 'income', categoryId: DIV, categoryName: 'Dividendi', amount, currency: 'EUR', date: at(day), createdAt: at(day), updatedAt: at(day), linkedCashAssetId: 'conto', ...extra }) as Expense;

interface Case { snapshots: MonthlySnapshot[]; dividends: MatchableReceipt[]; expenses: Expense[]; capture?: RunningMonthCapture; only?: number }

async function measure({ snapshots, dividends, expenses, capture, only }: Case) {
  const lists = { snapshots, trades: [], dividends, contributions: [] };
  const inputs = capture ? measuredInputs(lists, capture, NOW) : { ...lists, waitingDividends: [] };
  const rows = capture ? measuredExpenses(expenses, capture, NOW) : expenses;
  const base = resolvePerformanceBase({ snapshots: inputs.snapshots, assets: ASSETS, contributions: [], settings: null, trades: [] });
  const context: ReturnFlowContext = { dividends: inputs.dividends, waitingDividends: inputs.waitingDividends, trades: [], boundary: base.boundary, excludedAssetIds: base.excludedAssetIds };
  const edge: PeriodMonth | undefined = only ? { year: 2026, month: only } : undefined;
  const metrics = await calculatePerformanceForPeriod('u', base.snapshots, edge ? 'CUSTOM' : 'ALL', 0, edge, edge, rows, DIV, base.pensionFlows, base.portfolioFlows, context, NOW, capture?.captureDay ?? null);
  const flow = metrics.cashFlows.reduce((sum, row) => sum + externalFlowOf(row), 0);
  const gain = metrics.endNetWorth - metrics.startNetWorth - flow;
  return {
    metrics, flow, gain,
    // One interval: the gain over the opening value and half of what came in.
    rate: (100 * gain) / (metrics.startNetWorth + flow / 2),
    printed: sumDistributions(rows, context, DIV, metrics.startDate, metrics.endDate),
  };
}

const wire = (row: object) => JSON.parse(JSON.stringify(row)) as CapturedRow;
const waits = (row: object): WaitingRow => ({ source: 'dividends', reason: 'not-paid', row: wire(row) });
function april(cash: number, sources: { expenses?: object[]; dividends?: object[] }, extra: Partial<RunningMonthCapture> = {}): RunningMonthCapture {
  return { year: 2026, month: 4, state: 'ready', captureKey: 'k', captureDay: '2026-04-20', snapshot: wire(month(4, cash)),
    sources: { expenses: (sources.expenses ?? []).map(wire), dividends: (sources.dividends ?? []).map(wire), trades: [], contributions: [] }, waiting: [], ...extra };
}

beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); });
afterAll(() => vi.useRealTimers());

describe('A05 — one coupon, one income typed by hand', () => {
  const snapshots = [month(2, 1000), month(3, 1037)];
  const coupon = receipt('coupon', '2026-03-10');
  const manual = income('manual', '2026-03-10', 37);

  it('closed, before the confirmation: both count, with a review', async () => {
    const result = await measure({ snapshots, dividends: [coupon], expenses: [manual] });
    // F = 37 − (50 + 37) = −50. G = 37 + 50 = 87. 87 / 975 = 8.92%.
    expect(result.flow).toBe(-50);
    expect(result.rate).toBeCloseTo(8.923, 3);
    expect(result.metrics.incomeReviews).toMatchObject({ incomeIds: ['manual'], first: { kind: 'candidate', name: 'BTP Ghiandaia', dividendType: 'coupon', day: '2026-03-10' } });
  });

  it('closed, once confirmed: one credit, gross 50, net 37, 5.03%', async () => {
    const result = await measure({ snapshots, dividends: [{ ...coupon, matchedExpenseId: 'manual' }], expenses: [manual] });
    // F = 37 − 50 = −13. G = 1037 − 1000 + 13 = 50. 50 / 993.50 = 5.03%.
    expect(result.flow).toBe(-13);
    expect(result.gain).toBe(50);
    expect(result.rate).toBeCloseTo(5.033, 3);
    expect(result.printed).toEqual({ gross: 50, net: 37 });
    expect(result.metrics.incomeReviews).toBeUndefined();
  });

  it('on the Cashflow estimate the category leaves savings at 0 and only the tax moves', async () => {
    const result = await measure({ snapshots: [month(2, 1000, false), month(3, 1037)], dividends: [{ ...coupon, matchedExpenseId: 'manual' }], expenses: [manual] });
    // C: F = 0 − (50 − 37) = −13.
    expect(result.flow).toBe(-13);
    expect(result.printed).toEqual({ gross: 50, net: 37 });
  });

  it('two equal income rows are two questions, never a choice', () => {
    const cases = findIncomeReviewCases({ receipts: [coupon], incomes: [manual, income('twin', '2026-03-10', 37)], dividendCategoryId: DIV });
    expect(cases.map((c) => [c.incomeId, c.receipts.map((r) => r.id)])).toEqual([['manual', ['coupon']], ['twin', ['coupon']]]);
  });

  describe('running month', () => {
    const run = (live: Partial<MatchableReceipt>, capture: RunningMonthCapture) =>
      measure({ snapshots: [month(3, 1000)], dividends: [receipt('coupon', '2026-04-10', live)], expenses: [], capture });
    const row = income('manual', '2026-04-10', 37);
    // The clock stands in April for these: the copy is of the month that runs.
    const inApril = async <T,>(work: () => Promise<T>) => { NOW.setTime(at('2026-04-21').getTime()); try { return await work(); } finally { NOW.setTime(at('2026-05-05').getTime()); } };

    it('the unpaid coupon waits and the income counts: 3.70%, with a review', () => inApril(async () => {
      const result = await run({}, april(1037, { expenses: [row] }, { waiting: [waits(receipt('coupon', '2026-04-10'))] }));
      // F = 37 − 37 = 0. G = 37. 37 / 1000 = 3.70%.
      expect(result.rate).toBeCloseTo(3.7, 9);
      expect(result.metrics.incomeReviews?.incomeIds).toEqual(['manual']);
    }));

    it('a live confirmation leaves the copy as it is, and says the answer is saved', () => inApril(async () => {
      const result = await run({ matchedExpenseId: 'manual' }, april(1037, { expenses: [row] }, { waiting: [waits(receipt('coupon', '2026-04-10'))] }));
      expect(result.rate).toBeCloseTo(3.7, 9);
      expect(result.metrics.incomeReviews).toEqual({ incomeIds: [], isAwaitingSnapshot: true });
    }));

    it('the next copy holds the link: 5.03%', () => inApril(async () => {
      const linked = receipt('coupon', '2026-04-10', { matchedExpenseId: 'manual' });
      const result = await run({ matchedExpenseId: 'manual' }, april(1037, { expenses: [row], dividends: [linked] }));
      expect(result.flow).toBe(-13);
      expect(result.rate).toBeCloseTo(5.033, 3);
      expect(result.metrics.incomeReviews).toBeUndefined();
    }));

    it('a link of the copy undone since leaves the figures, and says that the answer waits', () => inApril(async () => {
      const linked = receipt('coupon', '2026-04-10', { matchedExpenseId: 'manual' });
      const result = await run({}, april(1037, { expenses: [row], dividends: [linked] }));
      expect(result.rate).toBeCloseTo(5.033, 3);
      expect(result.metrics.incomeReviews).toEqual({ incomeIds: [], isAwaitingSnapshot: true });
    }));

    it('«two payments» clears the warning at once and moves no figure', () => inApril(async () => {
      const coupon4 = receipt('coupon', '2026-04-10');
      const review = { receiptVersion: receiptVersion(coupon4), incomeVersion: incomeVersion(row) };
      const result = await run({ distinctIncomeReviews: { manual: review } }, april(1037, { expenses: [row] }, { waiting: [waits(coupon4)] }));
      expect(result.rate).toBeCloseTo(3.7, 9);
      expect(result.metrics.incomeReviews).toBeUndefined();
    }));
  });
});

describe('K6 — paid on 31 March, credited on 2 April', () => {
  const snapshots = [month(2, 1000), month(3, 1000), month(4, 1037)];
  const coupon = receipt('coupon', '2026-03-31', { matchedExpenseId: 'manual' });
  const manual = income('manual', '2026-04-02', 37);

  it('each month alone and the two together', async () => {
    const march = await measure({ snapshots, dividends: [coupon], expenses: [manual], only: 3 });
    // March: F = −50, G = 50, 50 / 975 = 5.13%.
    expect([march.flow, march.gain]).toEqual([-50, 50]);
    expect(march.rate).toBeCloseTo(5.128, 3);
    const aprilAlone = await measure({ snapshots, dividends: [coupon], expenses: [manual], only: 4 });
    // April: F = 37, G = 37 − 37 = 0.
    expect([aprilAlone.flow, aprilAlone.gain]).toEqual([37, 0]);
    expect((await measure({ snapshots, dividends: [coupon], expenses: [manual] })).gain).toBe(50);
  });

  it('before the confirmation April alone shows 3.70% with a review, March is not affected', async () => {
    const open = { ...coupon, matchedExpenseId: undefined };
    const aprilAlone = await measure({ snapshots, dividends: [open], expenses: [manual], only: 4 });
    // The row reads as 37 of interest: F = 37 − 37 = 0, G = 37, 37 / 1000.
    expect(aprilAlone.rate).toBeCloseTo(3.7, 9);
    expect(aprilAlone.metrics.incomeReviews?.incomeIds).toEqual(['manual']);
    expect((await measure({ snapshots, dividends: [open], expenses: [manual], only: 3 })).metrics.incomeReviews).toBeUndefined();
  });

  describe('with April still running', () => {
    const run = (capture: RunningMonthCapture, live = coupon) => measure({ snapshots: [month(2, 1000), month(3, 1000)], dividends: [live], expenses: [], capture });
    beforeAll(() => { NOW.setTime(at('2026-04-21').getTime()); });
    afterAll(() => { NOW.setTime(at('2026-05-05').getTime()); });

    it('the link written in the copy takes the income out of the interest', async () => {
      // March 50, April 0: total gain 50.
      expect((await run(april(1037, { expenses: [manual] }, { incomeLinks: [{ dividendId: 'coupon', incomeId: 'manual' }] }))).gain).toBe(50);
    });

    it('a copy without the link, old or taken before it, keeps its calculation until the next one', async () => {
      for (const capture of [april(1037, { expenses: [manual] }), april(1037, { expenses: [manual] }, { incomeLinks: [] })]) {
        const result = await run(capture);
        // March 50 and April 37 of interest.
        expect(result.gain).toBe(87);
        expect(result.metrics.incomeReviews).toEqual({ incomeIds: [], isAwaitingSnapshot: true });
      }
    });

    it('a link undone after the copy still holds in it', async () => {
      const result = await run(april(1037, { expenses: [manual] }, { incomeLinks: [{ dividendId: 'coupon', incomeId: 'manual' }] }), { ...coupon, matchedExpenseId: undefined });
      expect(result.gain).toBe(50);
      expect(result.metrics.incomeReviews).toEqual({ incomeIds: [], isAwaitingSnapshot: true });
    });

    it('a link moved after the copy keeps its old income out of the interest, and the new one in, until the next', async () => {
      const capture = april(1037, { expenses: [manual, income('second', '2026-04-03', 37)] }, { incomeLinks: [{ dividendId: 'coupon', incomeId: 'manual' }] });
      // March 50, April the second income's 37 of interest: 87, before and after the move. 124 if the old link were lost.
      expect((await run(capture)).gain).toBe(87);
      const moved = await run(capture, { ...coupon, matchedExpenseId: 'second' });
      expect(moved.gain).toBe(87);
      expect(moved.metrics.incomeReviews).toEqual({ incomeIds: [], isAwaitingSnapshot: true });
    });

    it('moved to an income of a closed month: that month is read live, the running one stays as copied', async () => {
      const closed = income('closed', '2026-03-31', 37);
      const capture = april(1037, { expenses: [manual] }, { incomeLinks: [{ dividendId: 'coupon', incomeId: 'manual' }] });
      const result = await measure({ snapshots: [month(2, 1000), month(3, 1000)], dividends: [{ ...coupon, matchedExpenseId: 'closed' }], expenses: [closed], capture });
      // March 50, its income named by the coupon. April 0, its income still named in the copy.
      expect(result.gain).toBe(50);
      expect(result.metrics.incomeReviews).toEqual({ incomeIds: [], isAwaitingSnapshot: true });
    });
  });
});

describe('K7 — two coupons, one income', () => {
  const group = [receipt('a', '2026-03-10', { matchedExpenseId: 'manual' }), receipt('b', '2026-03-11', { matchedExpenseId: 'manual' })];

  it('one credit, gross 100, net 74, 10.13%', async () => {
    const result = await measure({ snapshots: [month(2, 1000), month(3, 1074)], dividends: group, expenses: [income('manual', '2026-03-12', 74)] });
    // F = 74 − 2 × 50 = −26. G = 1074 − 1000 + 26 = 100. 100 / 987 = 10.13%.
    expect(result.flow).toBe(-26);
    expect(result.rate).toBeCloseTo(10.132, 3);
    expect(result.printed).toEqual({ gross: 100, net: 74 });
  });

  it('with one payer outside the base only its share of the credit is outside money', async () => {
    const mixed = [group[0], { ...group[1], assetId: 'casa' }];
    const estimated = [month(2, 1000, false), month(3, 1074)];
    const result = await measure({ snapshots: estimated, dividends: mixed, expenses: [income('manual', '2026-03-12', 74)] });
    // C: savings 0, tax of the inside coupon −13, the other coupon's net +37. F = 24, G = 74 − 24 = 50.
    expect(result.flow).toBe(24);
    expect(result.gain).toBe(50);
  });

  it('a foreign row takes the euro nets of the whole group, not of the last one', async () => {
    const usd = group.map((r) => ({ ...r, currency: 'USD', grossAmount: 60, taxAmount: 15, netAmount: 45, grossAmountEur: 50, taxAmountEur: 13, netAmountEur: 37, assetId: 'casa' }));
    const estimated = [month(2, 1000, false), month(3, 1074)];
    const result = await measure({ snapshots: estimated, dividends: usd, expenses: [income('manual', '2026-03-12', 90, { currency: 'USD' })] });
    // Both payers outside: 37 + 37 = 74 of outside money, gain 0.
    expect(result.flow).toBe(74);
    expect(result.metrics.totalDividendIncome).toBe(74);
  });
});

describe('K9 — a coupon and the interest of the account', () => {
  const snapshots = [month(2, 1000), month(3, 1039)];
  const coupon = receipt('coupon', '2026-03-10');
  const interest = income('interest', '2026-03-31', 2);

  it('5.23% with a review; «two payments» clears only the review, and an edit asks again', async () => {
    const before = await measure({ snapshots, dividends: [coupon], expenses: [interest] });
    // D = 50 + 2 = 52, F = 39 − 52 = −13, G = 39 + 13 = 52, 52 / 993.50 = 5.23%. The balance rose by 39.
    expect(before.flow).toBe(-13);
    expect(before.rate).toBeCloseTo(5.234, 3);
    expect(before.metrics.incomeReviews?.incomeIds).toEqual(['interest']);

    const answered = { ...coupon, distinctIncomeReviews: { interest: { receiptVersion: receiptVersion(coupon), incomeVersion: incomeVersion(interest) } } };
    const after = await measure({ snapshots, dividends: [answered], expenses: [interest] });
    expect(after.rate).toBe(before.rate);
    expect(after.metrics.incomeReviews).toBeUndefined();

    const edited = await measure({ snapshots, dividends: [answered], expenses: [{ ...interest, amount: 3 }] });
    expect(edited.metrics.incomeReviews?.incomeIds).toEqual(['interest']);
  });
});

describe('the rule that proposes a pair', () => {
  const coupon = receipt('coupon', '2026-03-31');
  const ids = (incomes: Expense[], receipts = [coupon], until?: string) =>
    findIncomeReviewCases({ receipts, incomes, dividendCategoryId: DIV, until, incomesAreComplete: true }).map((c) => `${c.kind}:${c.incomeId}`);

  it('looks one Italian month around the payment, and no further', () => {
    expect(ids([income('feb', '2026-02-01', 5), income('apr', '2026-04-30', 5), income('may', '2026-05-01', 5), income('jan', '2026-01-31', 5)])).toEqual(['candidate:apr', 'candidate:feb']);
    // 30 April 22:30 UTC is 1 May in Italy.
    expect(ids([income('late', '2026-04-30', 5, { date: new Date('2026-04-30T22:30:00Z') })])).toEqual([]);
  });

  it('skips other categories, claimed rows, rows that moved nothing yet, announced payments', () => {
    expect(ids([income('salary', '2026-03-31', 37, { categoryId: 'pay' })])).toEqual([]);
    expect(ids([income('paid', '2026-03-31', 37)], [coupon, receipt('other', '2026-03-31', { expenseId: 'paid' })])).toEqual([]);
    expect(ids([income('pending', '2026-03-31', 37, { balancePending: true })])).toEqual([]);
    expect(ids([income('now', '2026-03-20', 37)], [coupon], '2026-03-30')).toEqual([]);
  });

  it('asks again when a linked income changes, goes away or is claimed by another payment', () => {
    const linked = receipt('coupon', '2026-03-31', { matchedExpenseId: 'manual' });
    expect(ids([income('manual', '2026-03-31', 37)], [linked])).toEqual([]);
    expect(ids([income('manual', '2026-03-31', 40)], [linked])).toEqual(['changed:manual']);
    expect(ids([], [linked])).toEqual(['changed:manual']);
    expect(ids([income('manual', '2026-03-31', 37)], [linked, receipt('other', '2026-03-31', { expenseId: 'manual' })])).toEqual(['changed:manual']);
    // No dividend category in the settings: an income that did not change did not leave it.
    const without = (amount: number) => findIncomeReviewCases({ receipts: [linked], incomes: [income('manual', '2026-03-31', amount)], dividendCategoryId: undefined }).length;
    expect([without(37), without(40)]).toEqual([0, 1]);
    // A window of rows does not hold the income: nothing can be said.
    expect(findIncomeReviewCases({ receipts: [linked], incomes: [], dividendCategoryId: DIV })).toEqual([]);
  });

  it('compares in cents and only in a currency both sides have', () => {
    expect(matchDifferenceCents([receipt('a', '2026-03-10', { netAmount: 36.996 })], { amount: 37 })).toBe(0);
    expect(matchDifferenceCents([coupon, coupon], { amount: 84 })).toBe(-1000);
    expect(matchDifferenceCents([coupon], { amount: 37, currency: 'USD' })).toBeNull();
    expect(matchDifferenceCents([receipt('u', '2026-03-10', { currency: 'USD', netAmount: 45 })], { amount: 37 })).toBeNull();
  });
});

it('the cache key changes with a link, an answer and a waiting payment', () => {
  const coupon = receipt('coupon', '2026-03-10');
  const key = (dividends: MatchableReceipt[], waitingDividends: MatchableReceipt[] = []) => returnFlowTokens({ dividends, waitingDividends, trades: [], excludedAssetIds: [] }).join('|');
  const keys = [
    key([coupon]),
    key([{ ...coupon, matchedExpenseId: 'manual' }]),
    key([{ ...coupon, savedMatchId: 'manual' }]),
    key([{ ...coupon, releasedMatchId: 'manual' }]),
    key([{ ...coupon, distinctIncomeReviews: { manual: { receiptVersion: 'r', incomeVersion: 'i' } } }]),
    key([], [coupon]),
  ];
  expect(new Set(keys).size).toBe(keys.length);
});
