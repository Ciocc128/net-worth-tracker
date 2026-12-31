/**
 * The Rendimenti section of the PDF measures the page's year (REN3a, doc/rendimenti-review/ren3a.md § 4).
 * Every case goes through `fetchPDFData` with the year's slice the dialog hands over and the complete series the
 * service reads, and looks at the figures the section prints. Reference values worked out by hand.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';

const io = vi.hoisted(() => ({
  rows: [] as unknown[],
  snapshots: [] as unknown[],
  settings: {} as Record<string, unknown>,
  dividends: [] as unknown[],
  contributions: [] as unknown[],
  trades: [] as unknown[],
  capture: null as unknown,
}));
vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));
vi.mock('@/lib/services/performanceReadingClient', () => ({
  readPerformanceFlows: vi.fn(async () => ({ fingerprint: 'v1', rows: io.rows, capture: io.capture })),
}));
vi.mock('@/lib/services/assetAllocationService', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getSettings: async () => io.settings,
}));
vi.mock('@/lib/services/pensionContributionService', () => ({ getPensionContributions: async () => io.contributions }));
vi.mock('@/lib/services/assetTransactionService', () => ({ getAssetTransactions: async () => io.trades }));
vi.mock('@/lib/services/snapshotService', () => ({ getUserSnapshots: async () => io.snapshots }));
vi.mock('@/lib/services/dividendReceiptsService', () => ({ getDividendReceipts: async () => io.dividends }));
vi.mock('@/lib/services/marketAnchorsReadService', () => ({ readMarketAnchors: async () => undefined }));
vi.mock('@/lib/services/performanceYieldsService', () => ({ fetchPerformanceYields: async () => ({}) }));

import { PerformanceSection } from '@/components/pdf/sections/PerformanceSection';
import { fetchPDFData } from '@/lib/services/pdfDataService';
import { calculatePerformanceForPeriod, resolvePerformanceSetup, selectSnapshotsForMetrics, type PerformanceInputs } from '@/lib/services/performanceService';
import { externalFlowOf } from '@/lib/utils/cashFlowMap';
import { resolveDrawdownStory, summarizeCapitalEntered } from '@/lib/utils/performanceSummary';
import { filterSnapshotsByTime } from '@/lib/utils/pdfTimeFilters';
import { buildReturnFlowAdjustments, sumDistributions } from '@/lib/utils/returnFlows';
import type { Asset, MonthlySnapshot } from '@/types/assets';
import type { Expense } from '@/types/expenses';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import type { RunningMonthCapture } from '@/lib/utils/runningMonth';
import type { PDFDataContext, PerformanceData, SectionSelection } from '@/types/pdf';

const DIV = 'dividendi';
const none: SectionSelection = { portfolio: false, allocation: false, history: false, cashflow: false, performance: false, fire: false, summary: false };

/** `[assetId, value]` positions at price 1; a plain number is a total typed by hand. */
const snap = (year: number, month: number, content: number | Array<[string, number]>, day = 28): MonthlySnapshot => {
  const positions = typeof content === 'number' ? null : content;
  const total = positions ? positions.reduce((sum, [, value]) => sum + value, 0) : (content as number);
  return {
    userId: 'u', year, month, totalNetWorth: total, liquidNetWorth: total, illiquidNetWorth: 0, byAssetClass: {}, assetAllocation: {},
    createdAt: new Date(Date.UTC(year, month - 1, day, 18)),
    ...(positions ? { byAsset: positions.map(([assetId, value]) => ({ assetId, ticker: assetId, name: assetId, quantity: value, price: 1, totalValue: value })) } : {}),
  } as unknown as MonthlySnapshot;
};
const asset = (id: string, extra: Record<string, unknown> = {}): Asset =>
  ({ id, userId: 'u', name: id, ticker: id, type: 'etf', assetClass: 'equity', currency: 'EUR', quantity: 1, currentPrice: 1, ...extra }) as unknown as Asset;
const row = (id: string, date: Date, type: string, amount: number, extra: Partial<Expense> = {}): Expense =>
  ({ id, userId: 'u', type, categoryId: 'altro', categoryName: 'altro', amount, currency: 'EUR', date, createdAt: date, updatedAt: date, ...extra }) as unknown as Expense;
const noon = (year: number, month: number, day: number) => new Date(Date.UTC(year, month - 1, day, 11));

const ETF = asset('etf');
const CONTO = asset('conto', { type: 'cash', assetClass: 'cash' });
const CASA = asset('casa', { type: 'realestate', assetClass: 'realestate', allocationRole: 'excluded' });
const FONDO = asset('fondo', { type: 'pensionFund' });

/** The context as the dialog builds it: the year's slice. The complete series is what the database holds. */
const contextFor = (series: MonthlySnapshot[], assets: Asset[], year?: number): PDFDataContext => {
  io.snapshots = series;
  return {
    userId: 'u', userName: 'x', generatedAt: new Date(), assets, allocationTargets: {},
    snapshots: year === undefined ? series : filterSnapshotsByTime(series, 'yearly', year),
  } as PDFDataContext;
};

/** What the server answers for November 2026: its snapshot, with the movements dated by the snapshot's day. */
function captureOf(series: MonthlySnapshot[]): RunningMonthCapture {
  const month = { year: 2026, month: 11 };
  const snapshot = series.find((s) => s.year === 2026 && s.month === 11);
  if (!snapshot) return { ...month, state: 'none', captureKey: 'none' };
  const day = getItalyDateIso(snapshot.createdAt);
  const seen = (list: unknown[], field: string) => list
    .filter((item) => { const at = getItalyDateIso((item as Record<string, Date>)[field]); return at.slice(0, 7) === '2026-11' && at <= day; })
    .map((item, index) => ({ id: `${field}-${index}`, ...JSON.parse(JSON.stringify(item)) }));
  const sources = { expenses: seen(io.rows, 'date'), trades: seen(io.trades, 'date'), dividends: seen(io.dividends, 'paymentDate'), contributions: seen(io.contributions, 'date') };
  return { ...month, state: 'ready', captureKey: 'k', captureDay: day, snapshot: JSON.parse(JSON.stringify(snapshot)), sources };
}

async function exportYear(series: MonthlySnapshot[], year: number | undefined, assets: Asset[] = []): Promise<PerformanceData> {
  io.capture = captureOf(series);
  const data = await fetchPDFData('u', contextFor(series, assets, year), { ...none, performance: true }, year === undefined ? 'total' : 'yearly', year);
  expect(data.performance).toBeDefined();
  return data.performance!;
}

/** The figures of the section as printed: label → «value | note». */
function printed(data: PerformanceData): Record<string, string> {
  const out: Record<string, string> = {};
  const visit = (node: ReactNode): void => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== 'object' || !('props' in node)) return;
    const props = node.props as { items?: Array<{ label: string; value: string; note?: string }>; children?: ReactNode };
    props.items?.forEach((item) => { out[item.label] = `${item.value} | ${item.note ?? ''}`.replace(/\u00a0/g, ' '); });
    visit(props.children);
  };
  visit(PerformanceSection({ data, reportScope: 'prova' }));
  return out;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(noon(2026, 11, 20));
  Object.assign(io, { rows: [], settings: { dividendIncomeCategoryId: DIV }, dividends: [], contributions: [], trades: [] });
});
afterEach(() => vi.useRealTimers());

const flatYear = (year: number, value: number, from = 2) => Array.from({ length: 13 - from }, (_, i) => snap(year, from + i, value));

describe('the year is opened by the December before it (R03)', () => {
  it('REN3.1 — Dec 2000, Jan 2200, flat: 2200 / 2000 − 1 = +10% in 12 months', async () => {
    const data = await exportYear([snap(2024, 12, 2000), snap(2025, 1, 2200), ...flatYear(2025, 2200), snap(2026, 1, 3000)], 2025);
    expect(data.metrics.timeWeightedReturn).toBeCloseTo(10, 9);
    expect(data.metrics.numberOfMonths).toBe(12);
    expect(data.periodLabel).toBe('Anno 2025');
    expect(printed(data)['Durata del periodo']).toBe('1 anno | finestra analizzata, fino al 31 dicembre');
  });

  it('P2 — no December: Jan 2200, Dec 2420 is +10% in 11 months, not reaching back to November', async () => {
    const data = await exportYear([snap(2024, 11, 1000), snap(2025, 1, 2200), snap(2025, 12, 2420)], 2025);
    expect(data.metrics.numberOfMonths).toBe(11);
    // 2420 / 2200 − 1
    expect(data.metrics.roi).toBeCloseTo(10, 9);
  });

  it('P1 — a pension fund that entered in October of the year before: 150 / 1500 = +10%, no entry flow in the year', async () => {
    io.settings = { dividendIncomeCategoryId: DIV, performanceIncludesPensionFunds: true, pensionReturnStartMonth: '2024-10' };
    const series = [
      snap(2024, 9, [['etf', 1000], ['fondo', 500]]),
      snap(2024, 10, [['etf', 1000], ['fondo', 500]]),
      snap(2024, 12, [['etf', 1000], ['fondo', 500]]),
      snap(2025, 12, [['etf', 1000], ['fondo', 650]]),
    ];
    const data = await exportYear(series, 2025, [ETF, FONDO]);
    expect(data.metrics.startNetWorth).toBe(1500);
    expect(data.metrics.pensionEntryFlow).toBe(0);
    expect(data.metrics.roi).toBeCloseTo(10, 9);
  });

  it('the total still reads the whole history', async () => {
    const data = await exportYear([snap(2024, 12, 2000), snap(2025, 6, 2100), snap(2026, 10, 2200)], undefined);
    expect(data.metrics.numberOfMonths).toBe(22);
    expect(data.metrics.roi).toBeCloseTo(10, 9);
  });
});

describe('the drawdown in calendar months (R13)', () => {
  it('REN3.2 — Dec 1000, Feb 800, May 1000: −20%, 5 months from the peak, 3 from the trough', async () => {
    const data = await exportYear([snap(2024, 12, 1000), snap(2025, 2, 800), snap(2025, 5, 1000)], 2025);
    const figures = printed(data);
    expect(figures['Massimo drawdown']).toBe('-20,00% | minimo a 02/25');
    expect(figures['Durata del drawdown']).toBe('5 mesi | 12/24 - 05/25');
    expect(figures['Tempo di recupero']).toBe('3 mesi | 02/25 - 05/25');
  });

  it('P3 — Dec 1000, Mar 800, Dec 900: 12 months, recovery N/D; the open end is the window\'s, not today', async () => {
    const year = [snap(2024, 12, 1000), snap(2025, 3, 800), snap(2025, 12, 900)];
    const closed = printed(await exportYear([...year, snap(2026, 1, 1000)], 2025));
    expect(closed['Durata del drawdown']).toBe('1 anno | 12/24 - 12/25, fine periodo');
    expect(closed['Tempo di recupero']).toBe('N/D | non ancora');
    const latest = printed(await exportYear(year, 2025));
    expect(latest['Durata del drawdown']).toBe('1 anno | 12/24 - 12/25, fine periodo');
  });

  it('no fall prints N/D three times', async () => {
    const figures = printed(await exportYear([snap(2024, 12, 1000), snap(2025, 12, 1100)], 2025));
    expect([figures['Massimo drawdown'], figures['Durata del drawdown'], figures['Tempo di recupero']]).toEqual(['N/D | ', 'N/D | ', 'N/D | ']);
  });
});

describe('dividends gross and net (T04), capital with its corrections (R14)', () => {
  const HOUSE: [string, number] = ['casa', 5000];
  // The base is a subset (the house is out), so the months are measured on the account's own balance.
  const paid = (credited: number) => [
    snap(2024, 12, [['etf', 1000], ['conto', 1000], HOUSE]),
    snap(2025, 1, [['etf', 1000], ['conto', 1000 + credited], HOUSE]),
    snap(2025, 2, [['etf', 1000], ['conto', 1000 + credited], HOUSE]),
  ];
  const receipt = (extra: Record<string, unknown> = {}) => ({ assetId: 'etf', paymentDate: noon(2025, 1, 15), grossAmount: 50, taxAmount: 13, netAmount: 37, expenseId: 'd', ...extra });
  const creditRow = row('d', noon(2025, 1, 15), 'income', 37, { categoryId: DIV, linkedCashAssetId: 'conto' });
  const interestRow = row('i', noon(2025, 1, 20), 'income', 10, { categoryId: DIV, linkedCashAssetId: 'conto' });
  const all = [ETF, CONTO, CASA];

  it('REN3.3 — gross 50, tax 13, account +37: F = 37 − 50 = −13, gross 50, net 37', async () => {
    Object.assign(io, { rows: [creditRow], dividends: [receipt()] });
    const data = await exportYear(paid(37), 2025, all);
    expect(data.metrics.cashFlows.reduce((sum, cf) => sum + externalFlowOf(cf), 0)).toBeCloseTo(-13, 9);
    const figures = printed(data);
    expect(figures['Dividendi incassati']).toBe('50 € | lordi, nel periodo · netti 37 €');
    expect(figures['Capitale entrato nella base']).toMatch(/^-13 € \|/);
  });

  it('P4 — the same paid by an instrument outside the base counts in neither', async () => {
    Object.assign(io, { rows: [creditRow], dividends: [receipt({ assetId: 'casa' })] });
    expect((await exportYear(paid(37), 2025, all)).distributions).toEqual({ gross: 0, net: 0 });
  });

  it('P5 — a receipt without a gross: 37 and 37, the tax not taken off twice (never 24)', async () => {
    Object.assign(io, { rows: [creditRow], dividends: [receipt({ grossAmount: undefined })] });
    expect((await exportYear(paid(37), 2025, all)).distributions).toEqual({ gross: 37, net: 37 });
  });

  it('P6 — an interest row of 10 no receipt names: gross 50 + 10, net 37 + 10', async () => {
    Object.assign(io, { rows: [creditRow, interestRow], dividends: [receipt()] });
    expect((await exportYear(paid(47), 2025, all)).distributions).toEqual({ gross: 60, net: 47 });
  });

  it('P6b — measured 1000, gross dividend 50, pension 200: capital 950, pension 200, together the page\'s 1150', async () => {
    io.settings = { dividendIncomeCategoryId: DIV, performanceIncludesPensionFunds: true, pensionReturnStartMonth: '2024-11' };
    io.dividends = [receipt({ expenseId: undefined, grossAmount: 50, taxAmount: 0, netAmount: 50 })];
    io.contributions = [{ id: 'c', userId: 'u', assetId: 'fondo', amount: 200, date: noon(2025, 1, 10), source: 'tfr', valueEffectMonth: '2025-01' }];
    const series = [
      snap(2024, 11, [['etf', 1000], ['conto', 1000], ['fondo', 500], HOUSE]),
      snap(2024, 12, [['etf', 1000], ['conto', 1000], ['fondo', 500], HOUSE]),
      snap(2025, 1, [['etf', 1000], ['conto', 2000], ['fondo', 700], HOUSE]),
      snap(2025, 2, [['etf', 1000], ['conto', 2000], ['fondo', 700], HOUSE]),
    ];
    const data = await exportYear(series, 2025, [...all, FONDO]);
    const figures = printed(data);
    expect(figures['Capitale entrato nella base']).toMatch(/^950 € \|/);
    expect(figures['Flussi dei fondi pensione']).toMatch(/^200 € \|/);
    expect(data.capitalEntered.total).toBe(1150);
  });

  it('P6c — channels of 100,40, 100,40 and 50,40 print 200 and 50: each is rounded before the sum', async () => {
    Object.assign(io, { rows: [], dividends: [] });
    const data = await exportYear(paid(0), 2025, all);
    const month = (key: string, extra: object) => ({ month: key, date: noon(2025, 1, 1), income: 0, expenses: 0, dividendIncome: 0, netCashFlow: 0, ...extra });
    const capitalEntered = summarizeCapitalEntered([month('2025-01', { portfolioFlow: 100.4, pensionFlow: 50.4 }), month('2025-02', { netCashFlow: 100.4 })], 2);
    const figures = printed({ ...data, capitalEntered });
    expect(figures['Capitale entrato nella base']).toMatch(/^200 € \|/);
    expect(figures['Flussi dei fondi pensione']).toMatch(/^50 € \|/);
    expect(capitalEntered.total).toBe(250);
  });

  it('P6d — December\'s income is already in its snapshot: 0%, capital 200, never 300', async () => {
    io.rows = [row('a', noon(2024, 12, 10), 'income', 100), row('b', noon(2025, 1, 10), 'income', 200)];
    const data = await exportYear([snap(2024, 12, 1000), snap(2025, 1, 1200), snap(2025, 12, 1200)], 2025);
    expect(data.metrics.roi).toBeCloseTo(0, 9);
    expect(data.metrics.timeWeightedReturn).toBeCloseTo(0, 9);
    expect(data.capitalEntered.total).toBe(200);
  });

  it('P7 — the running month\'s snapshot is of the 10th: a coupon of the 20th is not counted, one of the 5th is', async () => {
    const series = [snap(2025, 12, [['etf', 1000], ['conto', 0], HOUSE]), snap(2026, 11, [['etf', 1000], ['conto', 0], HOUSE], 10)];
    io.dividends = [receipt({ paymentDate: noon(2026, 11, 20), expenseId: undefined })];
    expect((await exportYear(series, 2026, all)).distributions).toEqual({ gross: 0, net: 0 });
    io.dividends = [receipt({ paymentDate: noon(2026, 11, 5), expenseId: undefined })];
    const data = await exportYear(series, 2026, all);
    expect(data.distributions).toEqual({ gross: 50, net: 37 });
    // B7: the report says the day, never «Presente».
    expect(data.endDay).toBe('2026-11-10');
    expect(printed(data)['Durata del periodo']).toMatch(/finestra analizzata, fino al 10 novembre$/);
  });

  it('C7 — an expense of 100 and a purchase of 300 after the snapshot: Cashflow prints the first, Rendimenti neither', async () => {
    const series = [snap(2026, 10, [['etf', 1000], ['conto', 500], HOUSE]), snap(2026, 11, [['etf', 1100], ['conto', 500], HOUSE], 10)];
    const context = contextFor(series, all);
    const sections = { ...none, performance: true, cashflow: true };
    io.rows = [row('rent', noon(2026, 11, 5), 'variable', -50)];
    io.capture = captureOf(series);
    const before = await fetchPDFData('u', context, sections, 'total');
    io.rows = [...io.rows, row('new', noon(2026, 11, 15), 'variable', -100)];
    io.trades = [{ id: 't', userId: 'u', assetId: 'etf', type: 'buy', date: noon(2026, 11, 15), quantity: 3, pricePerUnit: 100, priceEur: 100, linkedCashAssetId: 'conto', createdAt: noon(2026, 11, 15) }];
    const after = await fetchPDFData('u', context, sections, 'total');
    expect([before.cashflow!.totalExpenses, after.cashflow!.totalExpenses].map(Math.abs)).toEqual([50, 150]);
    expect(after.performance).toEqual(before.performance);
    // 1500 → 1600 in the base, the house out: the 100 of the rise, and nothing of the purchase.
    expect(after.performance!.metrics).toMatchObject({ startNetWorth: 1500, endNetWorth: 1600 });
  });

  it('B3 — with November left out and no fall, the report still says the day it stops at: 31 October', async () => {
    const context = contextFor([snap(2026, 9, 1000), snap(2026, 10, 1100), snap(2026, 11, 5000)], []);
    io.capture = { year: 2026, month: 11, state: 'withheld', reason: 'no-copy', captureKey: 'k' };
    const { performance } = await fetchPDFData('u', context, { ...none, performance: true }, 'total');
    expect(performance).toMatchObject({ drawdown: null, endDay: null });
    expect(printed(performance!)['Durata del periodo']).toBe('1 mese | finestra analizzata, fino al 31 ottobre');
  });

  it('a page left open since October hands over 1010 for it, the database holds 1500: +50%, never +1%', async () => {
    vi.setSystemTime(noon(2026, 11, 1));
    const context = contextFor([snap(2026, 9, 1000), snap(2026, 10, 1500)], []);
    io.capture = { year: 2026, month: 11, state: 'none', captureKey: 'k' };
    const open = { ...context, snapshots: [snap(2026, 9, 1000), snap(2026, 10, 1010)] };
    expect((await fetchPDFData('u', open, { ...none, performance: true }, 'total')).performance!.metrics.roi).toBeCloseTo(50, 6);
  });
});

describe('one account, the PDF beside the page', () => {
  const series = [
    snap(2024, 11, [['etf', 1000], ['conto', 500], ['fondo', 300], ['casa', 5000]]),
    snap(2024, 12, [['etf', 1000], ['conto', 500], ['fondo', 300], ['casa', 5000]]),
    snap(2025, 2, [['etf', 900], ['conto', 600], ['fondo', 350], ['casa', 5000]]),
    snap(2025, 7, [['etf', 1100], ['conto', 637], ['fondo', 380], ['casa', 5500]]),
    snap(2025, 12, [['etf', 1050], ['conto', 700], ['fondo', 420], ['casa', 5500]]),
    snap(2026, 3, [['etf', 1250], ['conto', 650], ['fondo', 460], ['casa', 5500]]),
    snap(2026, 11, [['etf', 1200], ['conto', 710], ['fondo', 500], ['casa', 5500]], 10),
  ];
  const assets = [ETF, CONTO, CASA, FONDO];

  beforeEach(() => {
    io.settings = { dividendIncomeCategoryId: DIV, performanceIncludesPensionFunds: true, pensionReturnStartMonth: '2024-12', riskFreeRate: 2 };
    io.dividends = [
      { assetId: 'etf', paymentDate: noon(2025, 7, 15), grossAmount: 50, taxAmount: 13, netAmount: 37, expenseId: 'd' },
      { assetId: 'etf', paymentDate: noon(2026, 3, 15), grossAmount: 20, taxAmount: 5, netAmount: 15 },
      { assetId: 'etf', paymentDate: noon(2026, 11, 18), grossAmount: 90, taxAmount: 0, netAmount: 90 },
    ];
    io.contributions = [{ id: 'c', userId: 'u', assetId: 'fondo', amount: 40, date: noon(2025, 2, 10), source: 'tfr', valueEffectMonth: '2025-02' }];
    io.rows = [
      row('d', noon(2025, 7, 15), 'income', 37, { categoryId: DIV, linkedCashAssetId: 'conto' }),
      row('i', noon(2025, 12, 31), 'income', 3, { categoryId: DIV, linkedCashAssetId: 'conto' }),
      row('s', noon(2026, 3, 10), 'income', 500),
      row('v', noon(2026, 3, 12), 'variable', -200),
    ];
  });

  it.each([
    ['the current year, as YTD', 2026, 'YTD', undefined, undefined],
    ['a past year, as January to December', 2025, 'CUSTOM', { year: 2025, month: 1 }, { year: 2025, month: 12 }],
  ] as const)('%s', async (_, year, period, start, end) => {
    const now = new Date();
    const setup = resolvePerformanceSetup(
      { snapshots: series, settings: io.settings, assets, contributions: io.contributions, trades: [], dividends: io.dividends } as unknown as PerformanceInputs,
      captureOf(series),
      now
    );
    const { base } = setup;
    const page = await calculatePerformanceForPeriod(
      'u', base.snapshots, period, setup.riskFreeRate, start, end, io.rows as Expense[], setup.dividendCategoryId,
      base.pensionFlows, base.portfolioFlows, setup.returnFlows, now, setup.captureDay
    );
    const pdf = await exportYear(series, year, assets);

    expect(page.hasInsufficientData).toBe(false);
    expect(pdf.metrics).toEqual(page);
    expect(pdf.drawdown).toEqual(resolveDrawdownStory(selectSnapshotsForMetrics(base.snapshots, page), page.cashFlows));
    expect(pdf.capitalEntered).toEqual(summarizeCapitalEntered(page.cashFlows, page.numberOfMonths));
    // The gross printed is the one the returns count.
    const counted = page.cashFlows.reduce((sum, cf) => sum - (cf.measuredAdjustment ?? 0), 0);
    expect(pdf.distributions.gross).toBeCloseTo(counted, 9);
    // 2025: 50 + 3 gross, 37 + 3 net. 2026: 20 and 15, the coupon of the 18th is after the snapshot.
    expect(pdf.distributions).toEqual(year === 2025 ? { gross: 53, net: 40 } : { gross: 20, net: 15 });
  });

  it('P8 — the other sections read the year\'s slice, whatever the complete series holds', async () => {
    const sections: SectionSelection = { portfolio: true, allocation: true, history: true, cashflow: true, performance: false, fire: true, summary: true };
    const context = contextFor(series, assets, 2025);
    const withSeries = await fetchPDFData('u', context, sections, 'yearly', 2025);
    io.snapshots = context.snapshots;
    const sliceOnly = await fetchPDFData('u', context, sections, 'yearly', 2025);
    expect(withSeries).toEqual(sliceOnly);
    expect(withSeries.history!.netWorthEvolution).toHaveLength(3);
    expect(withSeries.summary!.dataCompleteness.snapshotCount).toBe(3);
  });
});

describe('sumDistributions', () => {
  it('reads the window of the corrections and names a row whose record is paid outside it', () => {
    const rows = [row('d', noon(2025, 1, 2), 'income', 37, { categoryId: DIV })];
    const context = { dividends: [{ assetId: 'etf', paymentDate: noon(2024, 12, 31), grossAmount: 50, taxAmount: 13, netAmount: 37, expenseId: 'd' }], trades: [], excludedAssetIds: [] };
    const window = [noon(2025, 1, 1), noon(2025, 12, 31)] as const;
    expect(sumDistributions(rows, context, DIV, ...window)).toEqual({ gross: 0, net: 0 });
    expect(buildReturnFlowAdjustments(rows, context, DIV, ...window).size).toBe(0);
  });
});

it('REN1 — the annual PDF and closed email use the same gap and estimate label', async () => {
  const { readPerformanceFlows } = await import('@/lib/services/performanceReadingClient');
  vi.mocked(readPerformanceFlows).mockClear();
  const { resolveEmailPeriodReturn } = await import('@/lib/utils/emailPortfolio');
  io.rows = [row('income', noon(2025, 1, 10), 'income', 200, { linkedCashAssetId: 'conto' })];
  const close = snap(2025, 3, [['conto', 1200]]);
  const assets = [CONTO, CASA];
  const detailed = await exportYear([snap(2024, 12, [['conto', 1000]]), close], 2025, assets);
  // One deposit of 200 explains all of 1200 − 1000. Three measured months, one link at 0%.
  expect(readPerformanceFlows).toHaveBeenCalledTimes(1);
  expect(detailed.metrics).toMatchObject({ measuredFlowMonths: 3, estimatedMonths: 0, timeWeightedReturn: 0 });
  expect(resolveEmailPeriodReturn(detailed.metrics, 'Base')).toMatchObject({ value: 0 });
  const legacy = await exportYear([snap(2024, 12, 1000), close], 2025, assets);
  expect(readPerformanceFlows).toHaveBeenCalledTimes(2);
  // Removing December detail switches all three months to the same 200 of savings.
  const text = 'Tutto il periodo è una stima dal Cashflow: manca il dettaglio per strumento.';
  expect(printed(legacy)['Time-weighted return']).toContain(text);
  expect(resolveEmailPeriodReturn(legacy.metrics, 'Base')).toMatchObject({ value: 0, estimate: text });
});
