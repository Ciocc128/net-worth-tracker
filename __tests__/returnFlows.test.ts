import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * F08 step 1 (doc/rendimenti-misura/README.md § 7, «Passo 1»): which movements are flows.
 * B1 a distribution paid inside the base is return; B2 the return is gross of tax and net of trading
 * fees in both branches; B3 the running month counts the movements of its snapshot's copy, never the live ones (REN15b).
 * The figures are the dossier's hand values (invented, round: WORKFLOW.md rule 7).
 */

vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));
vi.mock('@/lib/services/expenseService', () => ({}));
vi.mock('@/lib/services/snapshotService', () => ({}));
vi.mock('@/lib/services/assetAllocationService', () => ({}));
vi.mock('@/lib/services/dividendReceiptsService', () => ({}));

import { calculatePerformanceForPeriod } from '@/lib/services/performanceService';
import { resolvePerformanceBase } from '@/lib/utils/performanceBase';
import { attributePeriodReturn, sumDividendsByAsset, type DividendReceipt } from '@/lib/utils/performanceAttribution';
import { buildReturnFlowAdjustments, type ReturnFlowContext } from '@/lib/utils/returnFlows';
import { measuredExpenses, measuredInputs, type RunningMonthCapture } from '@/lib/utils/runningMonth';
import { datedMonthRows } from '@/lib/utils/expenseDays';
import { buildExpenseYearWrite, missingExpenseYear } from '@/lib/server/expenseYearWrite';
import { fromPerformanceExpenseWire, toPerformanceExpenseWire } from '@/lib/utils/performanceExpenses';
import { unreachableCapture } from '@/lib/utils/runningMonth';
import { externalFlowOf } from '@/lib/utils/cashFlowMap';
import type { Asset, AssetAllocationSettings, MonthlySnapshot } from '@/types/assets';
import type { Expense } from '@/types/expenses';
import type { AssetTransaction } from '@/types/assetTransactions';
import type { PerformanceMetrics } from '@/types/performance';

type Position = { assetId: string; quantity: number; price: number };

const snapshot = (year: number, month: number, positions: Position[], createdAt = new Date(year, month - 1, 28, 19)): MonthlySnapshot =>
  ({
    userId: 'u',
    year,
    month,
    totalNetWorth: positions.reduce((sum, p) => sum + p.quantity * p.price, 0),
    liquidNetWorth: 0,
    illiquidNetWorth: 0,
    byAssetClass: {},
    assetAllocation: {},
    createdAt,
    byAsset: positions.map((p) => ({ assetId: p.assetId, ticker: p.assetId, name: p.assetId, quantity: p.quantity, price: p.price, totalValue: p.quantity * p.price })),
  }) as unknown as MonthlySnapshot;

/** A snapshot with no breakdown: a hand-typed net worth. */
const plain = (year: number, month: number, netWorth: number, createdAt = new Date(year, month - 1, 28, 19)): MonthlySnapshot =>
  ({ userId: 'u', year, month, totalNetWorth: netWorth, liquidNetWorth: netWorth, illiquidNetWorth: 0, createdAt }) as unknown as MonthlySnapshot;

const expense = (id: string, date: Date, type: string, amount: number, extra: Partial<Expense> = {}): Expense =>
  ({ id, userId: 'u', type, categoryId: 'c', categoryName: 'x', amount, currency: 'EUR', date, createdAt: date, updatedAt: date, ...extra }) as unknown as Expense;

const asset = (id: string, extra: Partial<Asset> = {}): Asset =>
  ({ id, userId: 'u', name: id, ticker: id, type: 'etf', assetClass: 'equity', currency: 'EUR', quantity: 1, currentPrice: 1, ...extra }) as unknown as Asset;

const ETF = asset('etf');
const CONTO = asset('conto', { type: 'cash', assetClass: 'cash' });
const CASA = asset('casa', { type: 'realestate', assetClass: 'realestate', allocationRole: 'excluded' } as Partial<Asset>);
const HOUSE: Position = { assetId: 'casa', quantity: 1, price: 200000 };
const DIV = 'div';

/** The page's own pipeline: the base, then the period with every flow channel. */
async function measure(input: {
  snapshots: MonthlySnapshot[];
  assets: Asset[];
  expenses: Expense[];
  trades?: AssetTransaction[];
  dividends?: DividendReceipt[];
  settings?: Partial<AssetAllocationSettings> | null;
}): Promise<PerformanceMetrics> {
  const trades = input.trades ?? [];
  const base = resolvePerformanceBase({
    snapshots: input.snapshots,
    assets: input.assets,
    contributions: [],
    settings: (input.settings ?? null) as AssetAllocationSettings | null,
    trades,
  });
  const context: ReturnFlowContext = { dividends: input.dividends ?? [], trades, boundary: base.boundary, excludedAssetIds: base.excludedAssetIds };
  return calculatePerformanceForPeriod('u', base.snapshots, 'ALL', 2, undefined, undefined, input.expenses, DIV, base.pensionFlows, base.portfolioFlows, context);
}

const flowOf = (metrics: PerformanceMetrics) => metrics.cashFlows.reduce((sum, cf) => sum + externalFlowOf(cf), 0);
const gainOf = (metrics: PerformanceMetrics) => metrics.endNetWorth - metrics.startNetWorth - flowOf(metrics);

beforeAll(() => {
  vi.useFakeTimers();
  // «Today» is 10 November 2026, noon in Italy.
  vi.setSystemTime(new Date('2026-11-10T11:00:00Z'));
});
afterAll(() => vi.useRealTimers());

describe('B1 — a distribution paid inside the base is return', () => {
  const t5Snapshots = (withHouse: boolean, cashAfter = 1100) => [
    snapshot(2026, 9, [{ assetId: 'etf', quantity: 100, price: 100 }, { assetId: 'conto', quantity: 1000, price: 1 }, ...(withHouse ? [HOUSE] : [])]),
    snapshot(2026, 10, [{ assetId: 'etf', quantity: 100, price: 100 }, { assetId: 'conto', quantity: cashAfter, price: 1 }, ...(withHouse ? [HOUSE] : [])]),
  ];
  const dividendRow = (amount: number, extra: Partial<Expense> = {}) => expense('d', new Date(2026, 9, 15, 12), 'income', amount, { categoryId: DIV, ...extra });

  it('T5 — a dividend row on an account inside a subset base: flow 0, ROI +0,909%', async () => {
    const metrics = await measure({ snapshots: t5Snapshots(true), assets: [ETF, CONTO, CASA], expenses: [dividendRow(100, { linkedCashAssetId: 'conto' })] });
    expect(metrics.flowSource).toBe('portfolio');
    expect(flowOf(metrics)).toBeCloseTo(0, 9);
    expect(metrics.roi).toBeCloseTo((100 / 11000) * 100, 9);
  });

  it('T5 — the same history on the whole net worth (cashflow branch) gives the same +0,909%', async () => {
    const metrics = await measure({ snapshots: t5Snapshots(false), assets: [ETF, CONTO], expenses: [dividendRow(100, { linkedCashAssetId: 'conto' })] });
    expect(metrics.flowSource).toBe('cashflow');
    expect(metrics.roi).toBeCloseTo((100 / 11000) * 100, 9);
  });

  it('T5b — cash out of the base: the dividend leaves as return, flow −100, ROI +1%', async () => {
    const metrics = await measure({
      snapshots: t5Snapshots(false),
      assets: [ETF, CONTO],
      expenses: [dividendRow(100)],
      settings: { performanceExcludesCash: true },
    });
    expect(metrics.startNetWorth).toBe(10000);
    expect(flowOf(metrics)).toBeCloseTo(-100, 9);
    expect(metrics.roi).toBeCloseTo(1, 9);
  });

  it('T5b — the same with a registry record and the row on the excluded account: still return', async () => {
    const metrics = await measure({
      snapshots: t5Snapshots(false),
      assets: [ETF, CONTO],
      expenses: [dividendRow(100, { linkedCashAssetId: 'conto' })],
      dividends: [{ assetId: 'etf', paymentDate: new Date(2026, 9, 15, 12), grossAmount: 100, taxAmount: 0, netAmount: 100, expenseId: 'd' }],
      settings: { performanceExcludesCash: true },
    });
    expect(flowOf(metrics)).toBeCloseTo(-100, 9);
    expect(metrics.roi).toBeCloseTo(1, 9);
  });

  it('T5c — gross 100, tax 26, net 74 credited: flow −26, gain 100, ROI +0,909% in both branches', async () => {
    const record: DividendReceipt = { assetId: 'etf', paymentDate: new Date(2026, 9, 15, 12), grossAmount: 100, taxAmount: 26, netAmount: 74, expenseId: 'd' };
    const row = dividendRow(74, { linkedCashAssetId: 'conto' });
    const subset = await measure({ snapshots: t5Snapshots(true, 1074), assets: [ETF, CONTO, CASA], expenses: [row], dividends: [record] });
    const whole = await measure({ snapshots: t5Snapshots(false, 1074), assets: [ETF, CONTO], expenses: [row], dividends: [record] });
    for (const metrics of [subset, whole]) {
      expect(flowOf(metrics)).toBeCloseTo(-26, 9);
      expect(gainOf(metrics)).toBeCloseTo(100, 9);
      expect(metrics.roi).toBeCloseTo((100 / 11000) * 100, 9);
    }
    expect(subset.flowSource).toBe('portfolio');
    expect(whole.flowSource).toBe('cashflow');
  });

  it('T5c — Attribuzione: the ETF row carries the gross 100 €, «Non attribuito» is 0', async () => {
    const record: DividendReceipt = { assetId: 'etf', paymentDate: new Date(2026, 9, 15, 12), grossAmount: 100, taxAmount: 26, netAmount: 74, expenseId: 'd' };
    const snapshots = t5Snapshots(true, 1074);
    const base = resolvePerformanceBase({ snapshots, assets: [ETF, CONTO, CASA], contributions: [], settings: null, trades: [] });
    const metrics = await measure({ snapshots, assets: [ETF, CONTO, CASA], expenses: [dividendRow(74, { linkedCashAssetId: 'conto' })], dividends: [record] });
    const attribution = attributePeriodReturn({
      snapshots: base.snapshots,
      cashFlows: metrics.cashFlows,
      excludedAssetIds: base.excludedAssetIds,
      pension: { fundIds: [], entryMonth: null, contributions: [] },
      assets: [ETF, CONTO, CASA],
      dividendsByAsset: sumDividendsByAsset([record], metrics.startDate, metrics.dividendEndDate),
    });
    expect(attribution.gain).toBeCloseTo(100, 9);
    expect(attribution.rows.find((row) => row.assetId === 'etf')?.total).toBeCloseTo(100, 9);
    expect(attribution.unattributed).toBeCloseTo(0, 9);
  });

  it('T5d — the payer is outside the base (the house): flow +100, ROI 0%', async () => {
    const metrics = await measure({
      snapshots: t5Snapshots(true),
      assets: [ETF, CONTO, CASA],
      expenses: [dividendRow(100, { linkedCashAssetId: 'conto' })],
      dividends: [{ assetId: 'casa', paymentDate: new Date(2026, 9, 15, 12), grossAmount: 100, taxAmount: 0, netAmount: 100, expenseId: 'd' }],
    });
    expect(flowOf(metrics)).toBeCloseTo(100, 9);
    expect(metrics.roi).toBeCloseTo(0, 9);
  });

  it('an income row outside the dividend category stays a deposit (declared limit)', async () => {
    const metrics = await measure({
      snapshots: t5Snapshots(true),
      assets: [ETF, CONTO, CASA],
      expenses: [expense('i', new Date(2026, 9, 15, 12), 'income', 100, { linkedCashAssetId: 'conto' })],
    });
    expect(flowOf(metrics)).toBeCloseTo(100, 9);
    expect(metrics.roi).toBeCloseTo(0, 9);
  });
});

describe('B2 — gross of tax, net of trading fees, in both branches', () => {
  // 15.000 € (ETF 100 × 100 €, account 5.000 €). September: buy 10 at 100 € + 5 € fee. October:
  // sell 50 at 100 € with 5 € fee and 260 € withheld tax. No price move: 15.000 → 14.995 → 14.730.
  const t6 = (withHouse: boolean) => {
    const house = withHouse ? [HOUSE] : [];
    const snapshots = [
      snapshot(2026, 8, [{ assetId: 'etf', quantity: 100, price: 100 }, { assetId: 'conto', quantity: 5000, price: 1 }, ...house]),
      snapshot(2026, 9, [{ assetId: 'etf', quantity: 110, price: 100 }, { assetId: 'conto', quantity: 3995, price: 1 }, ...house]),
      snapshot(2026, 10, [{ assetId: 'etf', quantity: 60, price: 100 }, { assetId: 'conto', quantity: 8730, price: 1 }, ...house]),
    ];
    const trade = (id: string, type: 'buy' | 'sell', date: Date, quantity: number, extra: Partial<AssetTransaction> = {}) =>
      ({ id, userId: 'u', assetId: 'etf', type, date, quantity, pricePerUnit: 100, priceEur: 100, fees: 5, linkedCashAssetId: 'conto', createdAt: date, updatedAt: date, ...extra }) as AssetTransaction;
    const trades = [
      trade('b0', 'buy', new Date(2026, 7, 1, 12), 100, { isBaseline: true, priceEur: 80, pricePerUnit: 80, fees: 0 }),
      trade('b1', 'buy', new Date(2026, 8, 10, 12), 10),
      trade('s1', 'sell', new Date(2026, 9, 10, 12), 50, { withheldTaxEur: 260 }),
    ];
    const expenses = [
      expense('f1', new Date(2026, 8, 10, 12), 'variable', -5, { feeOfTradeId: 'b1', linkedCashAssetId: 'conto' }),
      expense('f2', new Date(2026, 9, 10, 12), 'variable', -5, { feeOfTradeId: 's1', linkedCashAssetId: 'conto' }),
    ];
    return { snapshots, trades, expenses, assets: withHouse ? [ETF, CONTO, CASA] : [ETF, CONTO] };
  };

  it.each([
    ['whole net worth (cashflow)', false, 'cashflow'],
    ['subset (measured)', true, 'portfolio'],
  ])('T6 — %s: flows 0 and −260, gain −10, ROI −0,067%%', async (_label, withHouse, source) => {
    const metrics = await measure(t6(withHouse));
    expect(metrics.flowSource).toBe(source);
    const byMonth = metrics.cashFlows.map((cf) => externalFlowOf(cf));
    expect(byMonth[0]).toBeCloseTo(0, 9);
    expect(byMonth[1]).toBeCloseTo(-260, 9);
    expect(gainOf(metrics)).toBeCloseTo(-10, 9);
    expect(metrics.roi).toBeCloseTo((-10 / 15000) * 100, 9);
  });

  it('«Contributi netti» keeps the cashflow meaning: the fee rows are still spending there', async () => {
    const metrics = await measure(t6(false));
    expect(metrics.netCashFlow).toBe(-10);
  });

  it('a trade with no fee row has nothing to correct: the fee already weighs', () => {
    const { trades } = t6(false);
    const adjustments = buildReturnFlowAdjustments([], { dividends: [], trades: trades.filter((t) => t.type === 'buy'), excludedAssetIds: [] }, DIV, new Date(2026, 8, 1), new Date(2026, 9, 31, 23, 59));
    expect(adjustments.size).toBe(0);
  });
});

describe('B3 — the running month counts what its snapshot saw', () => {
  /** November read through its copy: the live rows of the month never count. */
  const running = async (netWorth: number, copied: Expense[], live: Expense[]) => {
    const capture: RunningMonthCapture = {
      year: 2026, month: 11, state: 'ready', captureKey: 'k', captureDay: '2026-11-10',
      snapshot: { userId: 'u', year: 2026, month: 11, totalNetWorth: netWorth, liquidNetWorth: netWorth, illiquidNetWorth: 0 },
      sources: { expenses: copied.map((e) => JSON.parse(JSON.stringify(e))), trades: [], dividends: [], contributions: [] },
    };
    const now = new Date();
    const { snapshots } = measuredInputs({ snapshots: [plain(2026, 10, 10000)], trades: [], dividends: [], contributions: [] }, capture, now);
    return measure({ snapshots, assets: [], expenses: measuredExpenses(live, capture, now) });
  };
  const salary = expense('s', new Date(2026, 10, 5, 12), 'income', 2000);

  it('T4 — a salary only in the calendar: ROI 0, TWR 0, contributions 0', async () => {
    const metrics = await running(10000, [], [salary]);
    expect(metrics.roi).toBeCloseTo(0, 9);
    expect(metrics.timeWeightedReturn).toBeCloseTo(0, 9);
    expect(metrics.netCashFlow).toBe(0);
  });

  it('T4 control — the same salary in the copy, snapshot at 12.000 €: flow +2.000, ROI 0, also once deleted live', async () => {
    for (const live of [[salary], []]) {
      const metrics = await running(12000, [salary], live);
      expect(flowOf(metrics)).toBe(2000);
      expect(metrics.roi).toBeCloseTo(0, 9);
    }
  });

  it('a closed month counts whole, whenever its snapshot was written', async () => {
    const snapshots = [plain(2026, 9, 10000), plain(2026, 10, 12000, new Date('2026-10-20T18:00:00Z'))];
    const metrics = await measure({ snapshots, assets: [], expenses: [expense('s', new Date(2026, 9, 27, 12), 'income', 2000)] });
    expect(metrics.netCashFlow).toBe(2000);
  });
});

describe('invariant — an account with none of these cases does not move', () => {
  it('no distribution, fee row, withheld tax or future row: same metrics with and without the corrections', async () => {
    const snapshots = [
      snapshot(2026, 7, [{ assetId: 'etf', quantity: 100, price: 100 }, { assetId: 'conto', quantity: 1000, price: 1 }, HOUSE]),
      snapshot(2026, 8, [{ assetId: 'etf', quantity: 100, price: 102 }, { assetId: 'conto', quantity: 1500, price: 1 }, HOUSE]),
      snapshot(2026, 9, [{ assetId: 'etf', quantity: 100, price: 99 }, { assetId: 'conto', quantity: 1400, price: 1 }, HOUSE]),
    ];
    const expenses = [expense('a', new Date(2026, 7, 5, 12), 'income', 600), expense('b', new Date(2026, 8, 5, 12), 'variable', -100)];
    const base = resolvePerformanceBase({ snapshots, assets: [ETF, CONTO, CASA], contributions: [], settings: null, trades: [] });
    const without = await calculatePerformanceForPeriod('u', base.snapshots, 'ALL', 2, undefined, undefined, expenses, DIV, base.pensionFlows, base.portfolioFlows);
    const withCorrections = await measure({ snapshots, assets: [ETF, CONTO, CASA], expenses });
    expect(withCorrections.roi).toBe(without.roi);
    expect(withCorrections.timeWeightedReturn).toBe(without.timeWeightedReturn);
    expect(withCorrections.moneyWeightedReturn).toBe(without.moneyWeightedReturn);
    expect(withCorrections.volatility).toBe(without.volatility);
  });
});

describe('REN1 — coverage is chosen before looking at savings', () => {
  const cash = (quantity: number) => ({ assetId: 'conto', quantity, price: 1 });
  const date = new Date(2026, 3, 10);
  const dividends = [{ assetId: 'etf', paymentDate: date, grossAmount: 50, netAmount: 37, taxAmount: 13, expenseId: 'credit' }];
  const credit = expense('credit', date, 'income', 37, { categoryId: DIV, linkedCashAssetId: 'conto' });

  it('K3 treats the credit before first observation as external', async () => {
    for (const assets of [[ETF, CONTO], [ETF, CONTO, CASA]]) {
      const result = await measure({ assets, snapshots: [snapshot(2026, 3, [cash(1000)]), snapshot(2026, 4, [cash(1037)])], dividends, expenses: [credit] });
      // No observed payer. The 37 deposit explains all of 1037 − 1000.
      expect(flowOf(result)).toBe(37);
    }
  });

  it('K10 keeps an unknown opening distinct from an observed absence', async () => {
    for (const assets of [[ETF, CONTO], [ETF, CONTO, CASA]]) {
      for (const close of [plain(2026, 4, 1037), snapshot(2026, 4, [cash(1037)])]) {
        const result = await measure({ assets, snapshots: [plain(2026, 3, 1000), close], dividends, expenses: [credit] });
        // Gross 50 less credited 37 gives a withdrawal of 13, so gain = 37 + 13.
        expect(flowOf(result)).toBe(-13);
        expect(result).toMatchObject({ estimatedMonths: assets.includes(CASA) ? 1 : 0 });
      }
    }
  });

  it('A03 marks all three legacy subset months even without a salary', async () => {
    for (const expenses of [[], [expense('salary', date, 'income', 200)]]) {
      const result = await measure({ assets: [ETF, CASA], snapshots: [plain(2026, 1, 1000), plain(2026, 4, 1200)], expenses });
      // January → April spans February, March and April regardless of income.
      expect(result).toMatchObject({ estimatedMonths: 3 });
    }
  });

  it('B08 blocks a window containing missing money without joining the surrounding gains', async () => {
    const points = [1000, 1100, 1200, 1320].map((value, i) => snapshot(2026, i + 1, [cash(value)]));
    points[2].byAsset[0].totalValue = NaN;
    // 100 new units × unknown unit makes F unavailable, even with usable neighbours.
    const result = await measure({ assets: [CONTO, CASA], snapshots: points, expenses: [] });
    expect(result).toMatchObject({ timeWeightedReturn: null, roi: null, missingMoney: true });
  });
});

describe('REN1 — full projection', () => {
  const account = (month: number, quantity: number) => snapshot(2026, month, [{ assetId: 'conto', quantity, price: 1 }]);
  const deposit = expense('deposit', new Date(2026, 1, 15), 'income', 200, { linkedCashAssetId: 'conto' });

  it('A01 chooses one source across a gap and resumes measurement only after two detailed endpoints', async () => {
    const result = await measure({ assets: [CONTO, CASA],
      snapshots: [account(1, 1000), account(4, 1200), plain(2026, 5, 1300), account(6, 1300), account(7, 1300)],
      expenses: [deposit, expense('salary', new Date(2026, 4, 10), 'income', 100)] });
    // 3 measured months + 2 estimated + 1 measured. F = 200 + 100 = 300. G = 1300 − 1000 − 300 = 0.
    expect(result).toMatchObject({ numberOfMonths: 6, estimatedMonths: 2, measuredFlowMonths: 4, timeWeightedReturn: 0 });
    expect(result.cashFlows.map(externalFlowOf)).toEqual([200, 0, 0, 100, 0, 0]);
  });

  it('X18 rounds savings per Italian day and account before summing', async () => {
    const rows = [deposit, { ...deposit, id: 'b' }].map(row => ({ ...row, amount: 0.004 }));
    const run = () => measure({ assets: [CONTO], snapshots: [account(1, 1000), account(2, 1000)], expenses: rows });
    // 0.004 + 0.004 on one day rounds to 0.01, separately each rounds to 0.
    expect(flowOf(await run())).toBe(0.01);
    rows[1].date = new Date(2026, 1, 16);
    expect(flowOf(await run())).toBe(0);
  });

  it('B08 blocks only the branch requiring a foreign amount', async () => {
    const run = (assets: Asset[]) => measure({ assets, snapshots: [account(1, 1000), account(2, 1200)],
      expenses: [{ ...deposit, currency: 'USD' }] });
    // No proven rate for C. M observes the 1200 − 1000 = 200 change as an account residual.
    expect(await run([CONTO])).toMatchObject({ missingMoney: true, timeWeightedReturn: null });
    expect(flowOf(await run([CONTO, CASA]))).toBe(200);
  });
});

describe('REN1 — clocks and identity', () => {
  const opening = snapshot(2026, 1, [{ assetId: 'conto', quantity: 1000, price: 1 }]);
  const end = snapshot(2026, 4, [{ assetId: 'conto', quantity: 1000, price: 1 }, { assetId: 'etf', quantity: 2, price: 100 }]);
  const trade = { userId: 'u', id: 'buy', type: 'buy', quantity: 2, assetId: 'etf', priceEur: 100,
    date: new Date('2026-02-10T12:00Z'), createdAt: new Date('2026-02-10T12:00Z') } as AssetTransaction;
  const input = { assets: [ETF, CONTO, CASA], snapshots: [opening, end], expenses: [], trades: [trade] };

  it('A02 and K3 admit only coupons following the entry purchase', async () => {
    const receipt = { id: 'coupon', assetId: 'etf', paymentDate: new Date('2026-02-10T16:00Z'), grossAmount: 50, netAmount: 37, taxAmount: 13 };
    // Same Italian day proves no order. F = 2 × 100 and G = 1200 − 1000 − 200 = 0.
    const sameDay = await measure({ ...input, dividends: [receipt] });
    expect(flowOf(sameDay)).toBe(200);
    expect(sameDay).toMatchObject({ uncertainTiming: true });
    receipt.paymentDate = new Date('2026-02-11T12:00Z');
    // A later coupon paid outside removes gross 50 once, even if the same ID occurs twice.
    const later = await measure({ ...input, dividends: [receipt, receipt] });
    expect(flowOf(later)).toBe(150);
    expect(later).toMatchObject({ uncertainTiming: false });
  });

  it('A11 counts settlement fees and sale withholding once', async () => {
    const before = snapshot(2026, 1, [{ assetId: 'conto', quantity: 800, price: 1 }, { assetId: 'etf', quantity: 2, price: 100 }]);
    const after = snapshot(2026, 4, [{ assetId: 'conto', quantity: 970, price: 1 }]);
    const sale = { ...trade, type: 'sell' as const, fees: 10, withheldTaxEur: 20, linkedCashAssetId: 'conto' };
    const result = await measure({ ...input, snapshots: [before, after], trades: [sale] });
    // S = −190, L = 170, residual = 0. F = −20 and G = 970 − 1000 + 20 = −10.
    expect(result.cashFlows.map(externalFlowOf)).toEqual([-20, 0, 0]);
    expect(gainOf(result)).toBe(-10);
  });
});

it('REN1 A07 validates a named pension transfer in a gap without adding a second fund credit', async () => {
  const contribution = {
    id: 'voluntary', userId: 'u', source: 'voluntary' as const, amount: 400, assetId: 'fund',
    date: new Date(2026, 1, 10), createdAt: new Date(2026, 1, 10), taxYear: 2026,
    deductible: true, sourceCashAssetId: 'conto', linkedExpenseId: 'move',
  };
  const assets = [CONTO, asset('fund', { type: 'pensionFund' })];
  const point = (month: number, cash: number, fund: number) => snapshot(2026, month, [
    { assetId: 'conto', quantity: cash, price: 1 }, { assetId: 'fund', quantity: fund, price: 1 },
  ]);
  const base = resolvePerformanceBase({
    snapshots: [point(1, 1000, 1000), point(4, 600, 1400)], assets, contributions: [contribution],
    settings: { performanceIncludesPensionFunds: true, pensionReturnStartMonth: '2026-01' } as AssetAllocationSettings,
  });
  const transfer = expense('move', contribution.date, 'transfer', 400, { linkedCashAssetId: 'conto', transferCashAssetId: 'fund' });
  const run = (identity: Expense) => calculatePerformanceForPeriod('u', base.snapshots, 'ALL', 2, undefined, undefined,
    [{ ...transfer, id: 'daily', aggregateCount: 1 }], DIV, base.pensionFlows, base.portfolioFlows, {
      boundary: base.boundary, contributionContext: base.contributionContext, contributions: [contribution],
      transfers: [identity], trades: [], dividends: [], excludedAssetIds: base.excludedAssetIds,
    });
  // Cash −400 plus fund +400 = 0. The named original establishes identity only.
  const metrics = await run(transfer);
  expect(flowOf(metrics)).toBe(0);
  expect(metrics.pensionFlow).toBe(400);
  expect(metrics.measuredFlowMonths).toBe(3);
  expect(metrics.pensionInternalFlow).toBe(400);
  expect((await run({ ...transfer, userId: 'other' })).missingMoney).toBe(true);
  expect((await run({ ...transfer, transferCashAssetId: 'other' })).missingMoney).toBe(true);
});

describe('REN1 §5.4 — December to March across the three reading formats', () => {
  it.each(['cells', 'originals', 'SDK'] as const)('A01–A03 with %s and a closed or open March', async format => {
    const date = new Date('2026-01-10T12:00Z');
    for (const open of [false, true]) {
      const now = new Date(open ? '2026-03-28T19:00Z' : '2026-04-10T12:00Z');
      for (const cash of [true, false]) {
        const assetId = cash ? 'conto' : 'etf';
        const position = (value: number) => ({ assetId, quantity: cash ? value : value / 100, price: cash ? 1 : 100 });
        const salary = expense('salary', date, 'income', 200, cash ? { linkedCashAssetId: 'conto' } : {});
        const trades = cash ? [] : [{ userId: 'u', id: 'buy', type: 'buy', quantity: 2, assetId, priceEur: 100,
          date, createdAt: date } as AssetTransaction];
        const { totals, days } = buildExpenseYearWrite('u', missingExpenseYear(2026), 'all', [salary], now);
        const january = { year: 2026, month: 1 };
        const cells = [...datedMonthRows('u', [totals], [days!], [january]).values()].flat();
        expect(cells).toHaveLength(1);
        const rows = format === 'SDK' ? [salary] : (format === 'cells' ? cells : [salary])
          .map(toPerformanceExpenseWire).map(fromPerformanceExpenseWire);
        for (const missing of ['neither', 'opening', 'closing']) {
          const start = missing === 'opening' ? plain(2025, 12, 1000) : snapshot(2025, 12, [position(1000)]);
          const end = missing === 'closing' ? plain(2026, 3, 1200) : snapshot(2026, 3, [position(1200)]);
          const capture: RunningMonthCapture = format === 'SDK' ? unreachableCapture(now) : open ? {
            year: 2026, month: 3, state: 'ready', captureKey: 'march', captureDay: '2026-03-28',
            snapshot: JSON.parse(JSON.stringify(end)), sources: { expenses: [], trades: [], dividends: [], contributions: [] },
          } : { year: 2026, month: 4, state: 'none', captureKey: 'april' };
          const inputs = measuredInputs({ snapshots: [start, end], trades, dividends: [], contributions: [] }, capture, now);
          if (open && format === 'SDK') {
            // December alone cannot give a return. Never replace a missing March copy with the live balance.
            expect(inputs.snapshots).toEqual([start]);
            continue;
          }
          const result = await measure({ ...inputs, assets: [cash ? CONTO : ETF, CASA], expenses: measuredExpenses(rows, capture, now) });
          // One deposit or two units at 100. Even with salary evidence F = 200, G = 1200 − 1000 − 200 = 0.
          expect(flowOf(result)).toBe(200);
          expect(gainOf(result)).toBe(0);
          expect(result).toMatchObject({ timeWeightedReturn: 0, estimatedMonths: missing === 'neither' ? 0 : 3 });
        }
      }
    }
  });
});

describe('REN1 review — replay and foreign receipts', () => {
  const values = [5, 6].map(m => snapshot(2026, m, [{ assetId: 'conto', quantity: 1000, price: 1 }]));
  const event = (id: string, type: AssetTransaction['type'], quantity: number, priceEur: number, day: string) =>
    ({ id, type, quantity, priceEur, userId: 'u', assetId: 'etf', date: new Date(day), createdAt: new Date(day) } as AssetTransaction);
  const old = event('old', 'buy', 10, 100, '2024-06-05');
  const buy = event('buy', 'buy', 5, 100, '2026-06-05');
  const sale = event('sale', 'sell', 5, 110, '2026-06-20');

  it.each([
    { trades: [old, buy, event('split', 'adjustment', 30, 0, '2026-06-10'), event('exit', 'sell', 30, 55, '2026-06-20')], capital: 0 },
    { trades: [old, buy, sale], capital: 0 },
    { trades: [buy, sale], capital: -50 },
    // D-REN100 keeps a trailing reset outside the admitted cycle even if it leaves zero unchanged.
    { trades: [buy, sale, event('reset', 'adjustment', 0, 0, '2026-06-25')], capital: 0 },
  ])('D1 checks opening units in unobserved cycle $trades', async ({ trades, capital }) => {
    const result = await measure({ assets: [ETF, CONTO, CASA], snapshots: values, trades, expenses: [] });
    // 10 + 5 + 15 − 30 and 10 + 5 − 5 both start at 10. Only 0 → 5 → 0 gives 500 − 550.
    expect(flowOf(result)).toBe(capital);
    expect(result.timeWeightedReturn).toBeCloseTo(((1 - capital / (1000 + capital / 2)) ** 12 - 1) * 100, 6);
  });

  it('D-REN100 counts only the documented purchase after an uncovered opening', async () => {
    const points = [5, 8].map((quantity, i) => snapshot(2026, 5 + i, [{ assetId: 'etf', quantity, price: 100 }]));
    const result = await measure({ snapshots: points, assets: [ETF, CASA], trades: [{ ...buy, quantity: 1 }], expenses: [] });
    // 1 × 100 = 100. No second purchase is inferred for the other 8 − 5 − 1 units.
    expect(flowOf(result)).toBe(100);
  });

  const date = new Date('2026-06-10T12:00Z');
  const receipt = { assetId: 'etf', paymentDate: date, currency: 'USD', grossAmountEur: 40, netAmountEur: 30,
    grossAmount: 52, netAmount: 39, taxAmount: 13, expenseId: 'income' };
  const snapshots = [5, 6].map(m => snapshot(2026, m, [{ assetId: 'etf', quantity: 10, price: 100 }]));
  const expenses = [expense('income', date, 'income', 39, { currency: 'USD', categoryId: DIV, linkedCashAssetId: 'casa' })];
  it.each(['etf', 'casa'])('D2 resolves the named USD credit from %s', async assetId => {
    const result = await measure({ snapshots, assets: [ETF, CASA], expenses, dividends: [{ ...receipt, assetId, taxAmountEur: 10 }] });
    // Inside: −40 external, gain 40 on 1000 − 20. Outside payer and account: no flow.
    expect(result.missingMoney).not.toBe(true);
    expect(result.timeWeightedReturn).toBeCloseTo(assetId === 'etf' ? 100 * ((1 + 40 / 980) ** 12 - 1) : 0, 6);
    expect(flowOf(result)).toBe(assetId === 'etf' ? -40 : 0);
  });

  it('D2 needs no conversion when both the payer and its destination are outside', async () => {
    const outside = { ...receipt, assetId: 'casa', grossAmountEur: undefined, netAmountEur: undefined };
    const result = await measure({ snapshots, assets: [ETF, CASA], expenses, dividends: [outside] });
    // 1000 → 1000 with no included payment or settlement. No euro amount is needed.
    expect(result.timeWeightedReturn).toBe(0);
  });

  it('D2 keeps B08 for an unnamed USD distribution', async () => {
    const result = await measure({ snapshots, assets: [ETF, CASA], expenses });
    // No registry amount and no conversion. 39 USD cannot stand for 39 EUR.
    expect(result.timeWeightedReturn).toBeNull();
  });

  it('D2 keeps B08 when the included USD payer has no gross in euros', async () => {
    const result = await measure({ snapshots, assets: [ETF, CASA], expenses, dividends: [{ ...receipt, grossAmountEur: undefined }] });
    // 30 EUR net alone cannot establish the gross. Never subtract 52 USD as 52 EUR.
    expect(result.missingMoney).toBe(true);
    expect(result.timeWeightedReturn).toBeNull();
  });

  it('D5 derives C withholding in euros when the foreign tax has no EUR field', async () => {
    const result = await measure({ snapshots, assets: [ETF], expenses: [], dividends: [receipt] });
    // 40 EUR gross − 30 EUR net = 10 EUR withheld, despite 13 USD on the source record.
    expect(flowOf(result)).toBe(-10);
  });
});

it('B2 excludes a skipped account debit from internal pension transfers', async () => {
  const contribution = { id: 'v', userId: 'u', source: 'voluntary' as const, amount: 400, assetId: 'fund',
    date: new Date(2026, 1, 10), taxYear: 2026, deductible: true, sourceCashAssetId: 'conto', linkedExpenseId: 'move' };
  const base = resolvePerformanceBase({
    snapshots: [1, 2].map(month => snapshot(2026, month, [
      { assetId: 'conto', quantity: 1000, price: 1 }, { assetId: 'fund', quantity: month === 1 ? 1000 : 1400, price: 1 },
    ])), assets: [CONTO, asset('fund', { type: 'pensionFund' })], contributions: [contribution],
    settings: { performanceIncludesPensionFunds: true, pensionReturnStartMonth: '2026-01' } as AssetAllocationSettings,
  });
  const transfer = expense('move', contribution.date, 'transfer', 400,
    { linkedCashAssetId: 'conto', transferCashAssetId: 'fund', settlementSkipped: ['conto'] });
  const result = await calculatePerformanceForPeriod('u', base.snapshots, 'ALL', 2, undefined, undefined,
    [transfer], DIV, base.pensionFlows, base.portfolioFlows, { boundary: base.boundary, contributionContext: base.contributionContext,
      contributions: [contribution], trades: [], dividends: [], excludedAssetIds: base.excludedAssetIds });
  // Cash unchanged. Fund grows by 400, all external, so the internal share is 400 − 400 = 0.
  expect(flowOf(result)).toBe(400);
  expect(result.pensionInternalFlow).toBe(0);
});
