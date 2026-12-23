import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { RulesTestContext, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { Timestamp } from 'firebase-admin/firestore';
import type { MonthlySnapshot, AssetAllocationSettings } from '@/types/assets';

// The normal Vitest run has no emulator; this suite is also run explicitly by an emulator CI step.
const enabled = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const OWNER = 'ren11-owner';
const OTHER = 'ren11-other';
const { client } = vi.hoisted(() => ({ client: { db: undefined as ReturnType<RulesTestContext['firestore']> | undefined } }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase/config', () => ({ get db() { return client.db; }, auth: { currentUser: null } }));

const time = (iso: string) => Timestamp.fromDate(new Date(iso));
let env: RulesTestEnvironment;
let admin: typeof import('@/lib/firebase/admin').adminDb;
const refs: FirebaseFirestore.DocumentReference[] = [];

async function put(collection: string, id: string, fields: Record<string, unknown>, userId = OWNER) {
  const ref = admin.collection(collection).doc(id);
  if (!refs.some(existing => existing.path === ref.path)) refs.push(ref);
  await ref.set({ userId, ...fields });
}

const expense = (date: Timestamp, amount: number, type = 'fixed', categoryId = 'c') => ({
  date, amount, type, categoryId, categoryName: 'Test', currency: 'EUR', createdAt: date, updatedAt: date,
});
const dividend = (paymentDate: Timestamp, expenseId?: string) => ({
  assetId: 'ren11-etf', paymentDate, grossAmount: 50, netAmount: 50, ...(expenseId ? { expenseId } : {}),
});
const snap = (year: number, month: number, totalNetWorth = 1000, byAsset?: MonthlySnapshot['byAsset']) => ({
  year, month, totalNetWorth, liquidNetWorth: totalNetWorth, illiquidNetWorth: 0, byAssetClass: {},
  ...(byAsset ? { byAsset } : {}), isDummy: false, createdAt: time(`${year}-${String(month).padStart(2, '0')}-15T12:00:00Z`),
});

describe.skipIf(!enabled)('REN11 real Firestore windows, isolation and cache', () => {
  beforeAll(async () => {
    const { initializeTestEnvironment } = await import('@firebase/rules-unit-testing');
    const projectId = process.env.GCLOUD_PROJECT || 'demo-net-worth';
    env = await initializeTestEnvironment({ projectId });
    client.db = env.authenticatedContext(OWNER).firestore();
    admin = (await import('@/lib/firebase/admin')).adminDb;
    await put('allowed-users', OWNER, { allowedAt: Timestamp.now() });
    await put('allowed-users', OTHER, { allowedAt: Timestamp.now() }, OTHER);
  });
  afterAll(async () => {
    if (!admin) return;
    await Promise.all(refs.map(ref => ref.delete()));
    await env.cleanup();
    await admin.terminate();
  });

  it('C3 and boundary pair: period reports, comparisons and prompt context use half-open Admin windows', async () => {
    const { buildPeriodEmailData } = await import('@/lib/server/monthlyEmailService');
    const { buildPeriodComparison } = await import('@/lib/server/emailPeriodComparison');
    const { buildAssistantPeriodRangeContext } = await import('@/lib/services/assistantMonthContextService');
    const { getExpensesByDateRange } = await import('@/lib/services/expenseService');
    const { italyMonthStart, italyMonthEnd } = await import('@/lib/utils/expenseTotals');
    for (const [year, month] of [[2024, 3], [2024, 12], [2025, 1], [2025, 2], [2025, 3], [2025, 4], [2025, 6], [2025, 12]]) {
      await put('monthly-snapshots', `ren11-${year}-${month}`, snap(year, month));
    }
    await put('expenses', 'ren11-feb', expense(time('2025-02-28T12:00:00Z'), -50));
    await put('expenses', 'ren11-mar', expense(time('2025-02-28T23:30:00Z'), -50));
    await put('expenses', 'ren11-prior', expense(time('2024-02-29T23:30:00Z'), -50));
    await put('expenses', 'ren11-foreign', expense(time('2025-02-28T23:30:00Z'), -1000), OTHER);
    // February and March each spend 50. YoY also 50; both changes are zero.
    const march = await buildPeriodEmailData(OWNER, 2025, 3);
    expect(march?.totalExpenses).toBe(50);
    const comparison = await buildPeriodComparison(OWNER, march!);
    expect(comparison.vsPrevious.expenses).toMatchObject({ previous: 50, pctChange: 0 });
    expect(comparison.vsYoy.expenses).toMatchObject({ previous: 50, pctChange: 0 });
    const context = await buildAssistantPeriodRangeContext(OWNER, { year: 2025, startMonth: 3, endMonth: 3, label: 'Marzo' });
    expect(context.cashflow.totalExpenses).toBe(-50);
    // An event 500 μs before April starts, plus the final JS millisecond and the first April instant.
    const april = time('2025-03-31T22:00:00Z');
    const subMillisecond = new Timestamp(april.seconds - 1, 999_500_000);
    await put('expenses', 'ren11-last', expense(time('2025-03-31T21:59:59.999Z'), -50));
    await put('expenses', 'ren11-subms', expense(subMillisecond, -50));
    await put('expenses', 'ren11-april', expense(april, -50));
    await put('dividends', 'ren11-last', dividend(time('2025-03-31T21:59:59.999Z')));
    await put('dividends', 'ren11-subms', dividend(subMillisecond));
    await put('dividends', 'ren11-april', dividend(april));
    const closedMarch = await buildPeriodEmailData(OWNER, 2025, 3);
    const openedApril = await buildPeriodEmailData(OWNER, 2025, 4);
    // March expenses 3 × 50, dividends 2 × 50. April has just the boundary pair's 50.
    expect(closedMarch).toMatchObject({ totalExpenses: 150, dividendTotal: 100, dividendCount: 2 });
    expect(openedApril).toMatchObject({ totalExpenses: 50, dividendTotal: 50, dividendCount: 1 });
    const inclusive = await getExpensesByDateRange(OWNER, italyMonthStart({ year: 2025, month: 3 }), italyMonthEnd({ year: 2025, month: 3 }));
    expect(inclusive.map(row => row.id).sort()).toEqual(['ren11-last', 'ren11-mar']);
    // January rollover and every report kind must share the same month partition.
    await put('expenses', 'ren11-jan', expense(time('2024-12-31T23:00:00Z'), -50));
    await put('expenses', 'ren11-dec', expense(time('2024-12-31T22:59:59.999Z'), -50));
    const january = await buildPeriodEmailData(OWNER, 2025, 1);
    expect(january?.totalExpenses).toBe(50);
    expect((await buildPeriodComparison(OWNER, january!)).vsPrevious.expenses).toMatchObject({ previous: 50, pctChange: 0 });
    const quarter = await buildPeriodEmailData(OWNER, 2025, 3, 'quarterly');
    const half = await buildPeriodEmailData(OWNER, 2025, 6, 'semiannual');
    const annual = await buildPeriodEmailData(OWNER, 2025, 12, 'yearly');
    expect(quarter?.totalExpenses).toBe(250);
    expect(half?.totalExpenses).toBe(300);
    expect(annual?.totalExpenses).toBe(300);
    // Q1 vs Q4: (250 - 50) / 50 = 400%; H1 vs H2: (300 - 50) / 50 = 500%.
    // 2025 vs 2024 (50 in March and 50 in December): (300 - 100) / 100 = 200%.
    expect((await buildPeriodComparison(OWNER, quarter!)).vsPrevious.expenses).toMatchObject({ previous: 50, pctChange: 400 });
    expect((await buildPeriodComparison(OWNER, half!)).vsPrevious.expenses).toMatchObject({ previous: 50, pctChange: 500 });
    expect((await buildPeriodComparison(OWNER, annual!)).vsPrevious.expenses).toMatchObject({ previous: 100, pctChange: 200 });
    // Both autumn receipts have the same Italian wall time, but their IDs and instants differ.
    await put('monthly-snapshots', 'ren11-2025-10', snap(2025, 10));
    await put('monthly-snapshots', 'ren11-2025-11', snap(2025, 11));
    for (const [id, instant] of [['early', '2025-10-26T00:30:00Z'], ['late', '2025-10-26T01:30:00Z'], ['october-end', '2025-10-31T22:59:59.999Z'], ['november-start', '2025-10-31T23:00:00Z']]) {
      await put('dividends', `ren11-${id}`, dividend(time(instant)));
    }
    // October has 3 × 50, November has the first 50 only.
    expect(await buildPeriodEmailData(OWNER, 2025, 10)).toMatchObject({ dividendTotal: 150, dividendCount: 3 });
    expect(await buildPeriodEmailData(OWNER, 2025, 11)).toMatchObject({ dividendTotal: 50, dividendCount: 1 });

  }, 30_000);

  it('R9 classifies a linked payment outside July without importing it into July report totals', async () => {
    const { buildPeriodEmailData } = await import('@/lib/server/monthlyEmailService');
    const { getUserSnapshotsAdmin } = await import('@/lib/server/assetAdminRepository');
    const { getDividendReceipts } = await import('@/lib/services/dividendReceiptsService');
    const { getExpensesByDateRange } = await import('@/lib/services/expenseService');
    const { calculatePerformanceForPeriod } = await import('@/lib/services/performanceService');
    const { italyMonthStart, italyMonthEnd } = await import('@/lib/utils/expenseTotals');
    const { resolvePerformanceBase } = await import('@/lib/utils/performanceBase');
    const { getUserAssetsAdmin } = await import('@/lib/server/assetAdminRepository');
    const byAsset = [{ assetId: 'ren11-etf', name: 'ETF', ticker: 'ETF', quantity: 10, price: 100, totalValue: 1000 }];
    await put('monthly-snapshots', 'ren11-2025-6', snap(2025, 6, 1000, byAsset));
    await put('monthly-snapshots', 'ren11-2025-7', snap(2025, 7, 1000, byAsset));
    await put('assets', 'ren11-etf', { name: 'ETF', ticker: 'ETF', type: 'etf', quantity: 10, averagePrice: 100, currentPrice: 100, currency: 'EUR' });
    await put('assets', 'ren11-cash', { name: 'Cash', ticker: 'Cash', type: 'cash', quantity: 0, currentPrice: 1, currency: 'EUR' });
    const settings = { performanceExcludesCash: true, dividendIncomeCategoryId: 'dividend' } as AssetAllocationSettings;
    await put('assetAllocationTargets', OWNER, settings as unknown as Record<string, unknown>);
    const rowDate = time('2025-06-30T22:30:00Z');
    await put('expenses', 'ren11-interest', { ...expense(rowDate, 100, 'income', 'dividend'), linkedCashAssetId: 'ren11-etf' });
    const paymentDate = time('2025-06-30T21:30:00Z');
    await put('dividends', 'ren11-link', { ...dividend(paymentDate, 'ren11-interest'), grossAmount: 100, netAmount: 100 });
    // A foreign user's link must never change this owner's classification.
    await put('dividends', 'ren11-foreign-link', dividend(paymentDate, 'ren11-interest'), OTHER);
    const from = { year: 2025, month: 7 };
    const assets = await getUserAssetsAdmin(OWNER);
    const snapshots = await getUserSnapshotsAdmin(OWNER);
    const base = resolvePerformanceBase({ assets, snapshots, contributions: [], settings });
    const rows = await getExpensesByDateRange(OWNER, italyMonthStart(from), italyMonthEnd(from));
    const pageReturn = async () => calculatePerformanceForPeriod(OWNER, base.snapshots, 'CUSTOM', 0, from, from, rows, 'dividend', [], base.portfolioFlows, { dividends: await getDividendReceipts(OWNER), trades: [], excludedAssetIds: base.excludedAssetIds });
    const report = await buildPeriodEmailData(OWNER, 2025, 7);
    // June paid 100; July has zero measured portfolio flow and zero payment. No interest adjustment.
    expect(report?.dividendTotal).toBe(0);
    expect(report?.periodReturn?.value).toBeCloseTo(0);
    const linked = await pageReturn();
    expect(linked.cashFlows[0]).toMatchObject({ month: '2025-07', portfolioFlow: 0 });
    expect(linked.timeWeightedReturn).toBeCloseTo(0);
    await admin.collection('dividends').doc('ren11-link').delete();
    // Now genuine interest: 100 / (1000 − 50) = 10.5263% for both readers.
    const unlinked = await pageReturn();
    expect(unlinked.cashFlows[0].measuredAdjustment).toBe(-100);
    expect(unlinked.timeWeightedReturn).toBeCloseTo((Math.pow(1 + 100 / 950, 12) - 1) * 100);
    expect((await buildPeriodEmailData(OWNER, 2025, 7))?.periodReturn?.value).toBeCloseTo(100 / 950 * 100);
  }, 30_000);

  it('C6 preserves an absent createdAt through both readers', async () => {
    const { getPensionContributions } = await import('@/lib/services/pensionContributionService');
    const { getPensionContributionsAdmin } = await import('@/lib/server/assetAdminRepository');
    const { valueEffectMonth } = await import('@/lib/utils/pensionReturn');
    await put('pensionContributions', 'ren11-pension', { assetId: 'fund', source: 'tfr', amount: 100, date: time('2025-07-31T00:00:00Z'), taxYear: 2025, deductible: false });
    for (const rows of [await getPensionContributions(OWNER), await getPensionContributionsAdmin(OWNER)]) {
      expect(rows).toHaveLength(1);
      expect(rows[0].createdAt).toBeUndefined();
      expect(valueEffectMonth(rows[0])).toBe('2025-07');
    }
  });
});
