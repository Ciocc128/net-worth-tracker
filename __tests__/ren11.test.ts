import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));
vi.mock('@/lib/services/expenseService', () => ({}));
vi.mock('@/lib/services/snapshotService', () => ({}));
vi.mock('@/lib/services/assetAllocationService', () => ({}));

import { buildCacheKey, calculatePerformanceForPeriod, calculateRollingPeriods, calculateIRR, getCashFlowsFromExpenses, getSnapshotsForPeriod, prepareMonthlyReturnsHeatmap } from '@/lib/services/performanceService';
import { buildCashFlowMap, mergePortfolioFlows, monthKeyOf } from '@/lib/utils/cashFlowMap';
import { italyMonthStart, italyMonthEnd } from '@/lib/utils/expenseTotals';
import { buildIndexedSeries } from '@/lib/utils/benchmarkPeriodReturn';
import { resolvePerformanceBase } from '@/lib/utils/performanceBase';
import { indexLedger, buildPortfolioBoundaryFlows } from '@/lib/utils/portfolioFlows';
import { pensionPaidInBetween } from '@/lib/utils/marketEffect';
import { summarizeLedger } from '@/lib/utils/pensionSummary';
import { returnFlowTokens } from '@/lib/utils/returnFlows';
import { resolvePensionReturnStart, valueEffectMonth } from '@/lib/utils/pensionReturn';
import type { Asset, AssetAllocationSettings, MonthlySnapshot } from '@/types/assets';
import type { AssetTransaction } from '@/types/assetTransactions';
import type { Expense } from '@/types/expenses';
import type { PensionContribution } from '@/types/pension';

const snapshot = (year: number, month: number, totalNetWorth: number) => ({ year, month, totalNetWorth } as MonthlySnapshot);
const income = (id: string, instant: string, amount: number) => ({ id, date: new Date(instant), type: 'income', amount } as Expense);
const snapshots = [snapshot(2025, 1, 1000), snapshot(2025, 2, 1000), snapshot(2025, 3, 1050)];
const receipt = income('salary', '2025-02-28T23:30:00Z', 50);

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2025-12-15T12:00:00Z')); });
afterEach(() => vi.useRealTimers());

describe('REN11 Italian measurement calendar', () => {
  it('REN11.1 measures March income in the full and narrowed window, with a nonzero control', async () => {
    const broad = await calculatePerformanceForPeriod('owner', snapshots, 'ALL', 0, undefined, undefined, [receipt]);
    const narrow = await calculatePerformanceForPeriod('owner', snapshots, 'CUSTOM', 0, { year: 2025, month: 3 }, { year: 2025, month: 3 }, [receipt]);
    // February 1000 − 1000 = 0; March 1050 − 1000 − 50 = 0.
    expect(broad.totalIncome).toBe(50);
    expect(narrow.totalIncome).toBe(50);
    expect(narrow.numberOfMonths).toBe(1);
    expect(narrow.roi).toBe(0);
    expect(narrow.timeWeightedReturn).toBeCloseTo(0);
    expect(buildCashFlowMap(broad.cashFlows)).toEqual(new Map([['2025-03', 50]]));
    const heatmap = prepareMonthlyReturnsHeatmap(snapshots, broad.cashFlows);
    expect(heatmap[0].months.find(m => m.month === 2)?.return).toBeCloseTo(0);
    expect(heatmap[0].months.find(m => m.month === 3)?.return).toBeCloseTo(0);
    const control = await calculatePerformanceForPeriod('owner', snapshots.slice(1), 'ALL', 0, undefined, undefined, []);
    // (1050 − 1000) / 1000 = 5%.
    expect(control.roi).toBe(5);
  });

  it('R15 opens January at Italian midnight, including the income and annualizing one month', async () => {
    vi.setSystemTime(new Date('2025-01-31T12:00:00Z'));
    const metrics = await calculatePerformanceForPeriod('owner', [snapshot(2024, 12, 1000), snapshot(2025, 1, 1100)], 'YTD', 0, undefined, undefined, [income('salary', '2024-12-31T23:30:00Z', 100)]);
    // 1100 − 1000 − 100 = 0; omitting 100 yields +10%, annualized (1.1^12 − 1) × 100 = 213.84%.
    expect(metrics.numberOfMonths).toBe(1);
    expect(metrics.totalIncome).toBe(100);
    expect(metrics.roi).toBe(0);
    expect(metrics.timeWeightedReturn).toBeCloseTo(0);
    expect(metrics.startDate.toISOString()).toBe('2024-12-31T23:00:00.000Z');
  });

  it('REN11.2 / C2 indexes the first August trade and a trade in an existing holding', () => {
    const buy = { assetId: 'etf', type: 'buy', quantity: 2, priceEur: 100, date: new Date('2025-07-31T22:00:00Z') } as AssetTransaction;
    const first = indexLedger([buy]);
    // 2 × 100 = 200 deposited in August, not July.
    expect(first.coveredFrom.get('etf')).toBe('2025-08');
    expect(first.events).toMatchObject([{ month: '2025-08', day: '2025-08-01', before: 0, after: 2 }]);
    const existing = indexLedger([{ ...buy, isBaseline: true, date: new Date('2025-06-15T12:00:00Z') }, buy]);
    expect(existing.coveredFrom.get('etf')).toBe('2025-06');
    expect(existing.events[1]).toMatchObject({ month: '2025-08', day: '2025-08-01', before: 2, after: 4 });
    const holding = (month: number, quantity: number) => ({
      ...snapshot(2025, month, quantity * 100),
      byAsset: [{ assetId: 'etf', name: 'ETF', ticker: 'ETF', quantity, price: 100, totalValue: quantity * 100 }],
    });
    const positions = [holding(6, 10), holding(7, 10), holding(8, 12)];
    const boundary = buildPortfolioBoundaryFlows(positions, [], [buy]);
    expect(boundary).toEqual([
      { month: '2025-07', amount: 0, source: 'quantities' },
      { month: '2025-08', amount: 200, source: 'ledger' },
    ]);
    const baselineTrade = { ...buy, isBaseline: true, date: new Date('2025-06-15T12:00:00Z') };
    const existingBoundary = buildPortfolioBoundaryFlows(positions, [], [baselineTrade, buy]);
    expect(existingBoundary).toEqual([
      { month: '2025-07', amount: 0, source: 'ledger' },
      { month: '2025-08', amount: 200, source: 'ledger' },
    ]);
    const flows = mergePortfolioFlows([], existingBoundary, italyMonthStart({ year: 2025, month: 7 }), italyMonthEnd({ year: 2025, month: 8 }));
    // July 1000 − 1000 = 0; August 1200 − 1000 − 200 = 0.
    const heatmap = prepareMonthlyReturnsHeatmap(positions, flows);
    expect(heatmap[0].months.find(m => m.month === 7)?.return).toBeCloseTo(0);
    expect(heatmap[0].months.find(m => m.month === 8)?.return).toBeCloseTo(0);

  });

  it('assigns boundaries, repeated autumn hour and leap month (C7)', () => {
    const march = { year: 2025, month: 3 };
    const april = { year: 2025, month: 4 };
    const rows = [income('last', '2025-03-31T21:59:59.999Z', 50), income('first', '2025-03-31T22:00:00Z', 50)];
    // 31 × 24 − 1 = 743 elapsed hours; each adjacent instant belongs to exactly one window.
    expect((italyMonthStart(april).getTime() - italyMonthStart(march).getTime()) / 3600000).toBe(743);
    expect(getCashFlowsFromExpenses(rows, italyMonthStart(march), italyMonthEnd(march))[0].income).toBe(50);
    expect(getCashFlowsFromExpenses(rows, italyMonthStart(april), italyMonthEnd(april))[0].income).toBe(50);
    const october = { year: 2025, month: 10 };
    const november = { year: 2025, month: 11 };
    const repeated = [income('a', '2025-10-26T00:30:00Z', 50), income('b', '2025-10-26T01:30:00Z', 50)];
    // 31 × 24 + 1 = 745 hours; 50 + 50 = 100 despite the duplicated wall-clock hour.
    expect((italyMonthStart(november).getTime() - italyMonthStart(october).getTime()) / 3600000).toBe(745);
    expect(getCashFlowsFromExpenses(repeated, italyMonthStart(october), italyMonthEnd(october))[0].income).toBe(100);
    expect(monthKeyOf(new Date('2025-10-31T22:59:59.999Z'))).toBe('2025-10');
    expect(monthKeyOf(new Date('2025-10-31T23:00:00Z'))).toBe('2025-11');
    expect(monthKeyOf(new Date('2025-12-31T23:00:00Z'))).toBe('2026-01');
    expect((italyMonthStart({ year: 2028, month: 3 }).getTime() - italyMonthStart({ year: 2028, month: 2 }).getTime()) / 3600000).toBe(696);
  });

  it('uses the creation month for pension effects and the accounting month for entry (C5/C6)', () => {
    const contribution = { assetId: 'fund', date: new Date('2025-07-31T00:00:00Z'), createdAt: new Date('2025-07-31T22:00:00Z'), amount: 100 } as PensionContribution;
    expect(valueEffectMonth(contribution)).toBe('2025-08');
    expect(valueEffectMonth({ ...contribution, createdAt: undefined })).toBe('2025-07');
    expect(resolvePensionReturnStart([{ ...contribution, date: new Date('2025-07-31T22:00:00Z') }])).toBe('2025-08');
    // The Panoramica/Storico market digest subtracts 100 from August's value change only.
    expect(pensionPaidInBetween([contribution], 'fund', '2025-06', '2025-07')).toBe(0);
    expect(pensionPaidInBetween([contribution], 'fund', '2025-07', '2025-08')).toBe(100);
    const january = { ...contribution, date: new Date('2025-12-31T23:00:00Z'), createdAt: new Date('2026-01-02T12:00:00Z'), taxYear: 2025 };
    // The date belongs to January 2026 while the record remains filed in tax year 2025.
    expect(summarizeLedger([january], [], [], 2025).rows[0]).toMatchObject({ taxYear: 2025, isStraddling: true, recordedInLaterMonth: false });
    expect(summarizeLedger([january], [], [], 2026).count).toBe(0);
  });

  it('C5 enters a pension fund at its full August closing value exactly once', async () => {
    const fund = { id: 'fund', type: 'pensionFund' } as Asset;
    const fundSnap = (month: number, value: number) => ({
      ...snapshot(2025, month, 1000 + value),
      byAsset: [{ assetId: 'other', name: 'ETF', ticker: 'ETF', quantity: 10, price: 100, totalValue: 1000 },
        { assetId: 'fund', name: 'Fund', ticker: '', quantity: value, price: 1, totalValue: value }],
    });
    const contribution = { assetId: 'fund', source: 'tfr', amount: 100, date: new Date('2025-07-31T22:00:00Z'), createdAt: new Date('2025-08-20T10:00:00Z') } as PensionContribution;
    const base = resolvePerformanceBase({ snapshots: [fundSnap(6, 2000), fundSnap(7, 2000), fundSnap(8, 2130)], assets: [fund], contributions: [contribution], settings: { performanceIncludesPensionFunds: true } as AssetAllocationSettings });
    expect(base.pensionEntryMonth).toBe('2025-08');
    expect(base.pensionFlows).toEqual([{ month: '2025-08', amount: 2130, kind: 'entry' }]);
    // August gain 3130 − 1000 − 2130 = 0. July also flat with the fund outside the base.
    const measured = await calculatePerformanceForPeriod('owner', base.snapshots, 'ALL', 0, undefined, undefined, [], undefined, base.pensionFlows, base.portfolioFlows);
    expect(measured.roi).toBeCloseTo(0);
    expect(measured.timeWeightedReturn).toBeCloseTo(0);
    expect(measured.pensionEntryFlow).toBe(2130);
  });

  it.each([true, false])('places a contribution to an existing fund in its effective month (createdAt=%s)', async (hasCreation) => {
    const fund = { id: 'fund', type: 'pensionFund' } as Asset;
    const contribution = { assetId: 'fund', source: 'tfr', amount: 100, date: new Date('2025-07-31T00:00:00Z'), ...(hasCreation ? { createdAt: new Date('2025-07-31T22:00:00Z') } : {}) } as PensionContribution;
    const fundSnap = (month: number, value: number) => ({ ...snapshot(2025, month, value), byAsset: [{ assetId: 'fund', name: 'Fund', ticker: '', quantity: value, price: 1, totalValue: value }] });
    const base = resolvePerformanceBase({ snapshots: [fundSnap(6, 1000), fundSnap(7, hasCreation ? 1000 : 1100), fundSnap(8, 1100)], assets: [fund], contributions: [contribution], settings: { performanceIncludesPensionFunds: true, pensionReturnStartMonth: '2025-06' } as AssetAllocationSettings });
    const expectedMonth = hasCreation ? '2025-08' : '2025-07';
    expect(base.pensionFlows).toContainEqual({ month: expectedMonth, amount: 100, kind: 'contribution' });
    const measured = await calculatePerformanceForPeriod('owner', base.snapshots, 'ALL', 0, undefined, undefined, [], undefined, base.pensionFlows, base.portfolioFlows);
    // 1100 − 1000 − 100 = 0 in the affected month; the remaining month is flat.
    expect(measured.timeWeightedReturn).toBeCloseTo(0);
  });

  it('C1 selects only the preceding baseline and measured month', async () => {
    const history = [snapshot(2025, 1, 1000), snapshot(2025, 2, 1100), snapshot(2025, 3, 1100), snapshot(2025, 4, 2200)];
    const selected = getSnapshotsForPeriod(history, 'CUSTOM', { year: 2025, month: 3 }, { year: 2025, month: 3 });
    expect(selected.map(s => s.month)).toEqual([2, 3]);
    const measured = await calculatePerformanceForPeriod('owner', history, 'CUSTOM', 0, { year: 2025, month: 3 }, { year: 2025, month: 3 }, []);
    // February's 100 gain is already inside the opening 1100. March 1100 − 1100 = 0.
    expect(measured).toMatchObject({ startNetWorth: 1100, endNetWorth: 1100, startMonth: { year: 2025, month: 3 }, endMonth: { year: 2025, month: 3 }, numberOfMonths: 1, roi: 0 });
    const benchmark = buildIndexedSeries([{ year: 2025, month: 2, return: 0.1 }, { year: 2025, month: 3, return: 0 }], { year: 2025, month: 3 }, { year: 2025, month: 3 });
    // March starts at 100 and gains 0; February's 10% is outside its measured window.
    expect(benchmark).toEqual([{ year: 2025, month: 3, indexed: 100 }]);
  });

  it('C4 / C9 retains the August flow and midpoint IRR even with a restored host-independent anchor', () => {
    const start = italyMonthStart({ year: 2025, month: 8 });
    const end = italyMonthEnd({ year: 2025, month: 8 });
    const flows = mergePortfolioFlows([], [{ month: '2025-08', amount: 200, source: 'ledger' }], start, end);
    expect(flows).toHaveLength(1);
    expect(flows[0].month).toBe('2025-08');
    // 1200 − 1000 − 200 = 0; the August row must be found on every host.
    expect(buildCashFlowMap(flows)).toEqual(new Map([['2025-08', 200]]));
    expect(calculateIRR(1000, 1200, flows, 1, { year: 2025, month: 8 })).toBeCloseTo(0);
    const y = (200 + Math.sqrt(5240000)) / 2600;
    // 1300 y² − 200 y − 1000 = 0, annual rate y^(-24) − 1.
    const annual = calculateIRR(1000, 1300, flows, 1, { year: 2025, month: 8 })!;
    expect(annual).toBeCloseTo((Math.pow(y, -24) - 1) * 100, 4);
    expect((Math.pow(1 + annual / 100, 1 / 12) - 1) * 100).toBeCloseTo(9.1089537155, 6);
    const heatmap = prepareMonthlyReturnsHeatmap([snapshot(2025, 7, 1000), snapshot(2025, 8, 1200)], flows);
    expect(heatmap[0].months.find(m => m.month === 8)?.return).toBeCloseTo(0);
  });

  it('annualizes rolling readings over measured calendar months when snapshots have a gap', async () => {
    const history = [snapshot(2025, 1, 1000), snapshot(2025, 3, 1100)];
    const [window] = await calculateRollingPeriods('owner', history, 1, 0, undefined, []);
    // Two calendar months pass from January's closing valuation to March's: (1.1^6 − 1) × 100.
    expect(window.periodStartMonth).toEqual({ year: 2025, month: 2 });
    expect(window.periodEndMonth).toEqual({ year: 2025, month: 3 });
    expect(window.cagr).toBeCloseTo((1.1 ** 6 - 1) * 100);
  });

  it('fingerprints dividend and sale-tax events in their Italian months', () => {
    const date = new Date('2025-03-31T22:00:00Z');
    const tokens = returnFlowTokens({
      dividends: [{ assetId: 'etf', paymentDate: date, netAmount: 50 }],
      trades: [{ assetId: 'etf', type: 'sell', date, withheldTaxEur: 50 } as AssetTransaction],
      excludedAssetIds: [],
    });
    expect(tokens.some(token => token.startsWith('d2025-04:'))).toBe(true);
    expect(tokens.some(token => token.startsWith('t2025-04:'))).toBe(true);
  });

  it('C8 changes the cache and YTD window at the Italian year rollover with unchanged history', () => {
    const history = [snapshot(2025, 10, 1000), snapshot(2025, 11, 1000)];
    const base = { options: { includePensionFunds: false, includeExcludedAssets: false, excludeCash: false }, pensionEntryMonth: null, pensionFlows: [], portfolioFlows: [] };
    vi.setSystemTime(new Date('2025-12-31T22:59:59.999Z'));
    const before = buildCacheKey({ snapshots: history, base, riskFreeRate: 0, expenseFingerprint: null, captureKey: 'k1' });
    const emptyBefore = buildCacheKey({ snapshots: [], base, riskFreeRate: 0, expenseFingerprint: null, captureKey: 'k1' });
    expect(getSnapshotsForPeriod(history, 'YTD')).toHaveLength(2);
    vi.setSystemTime(new Date('2025-12-31T23:00:00Z'));
    expect(buildCacheKey({ snapshots: history, base, riskFreeRate: 0, expenseFingerprint: null, captureKey: 'k1' })).not.toBe(before);
    expect(buildCacheKey({ snapshots: [], base, riskFreeRate: 0, expenseFingerprint: null, captureKey: 'k1' })).not.toBe(emptyBefore);
    expect(getSnapshotsForPeriod(history, 'YTD')).toHaveLength(0);
  });
});
