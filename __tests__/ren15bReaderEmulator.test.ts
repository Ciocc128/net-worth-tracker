/**
 * REN15b's reader on a real Firestore (doc/rendimenti-review/ren15b.md §§ 4.2–4.3): what the in-memory fake cannot say — the creation
 * times Firestore assigns, the paged query of the changed rows, one instant for the pair and the rows — and the page's
 * caches when a new snapshot lands between two calls (C6, C12, C21). Skipped without the emulator
 * (`scripts/checkRen11Emulator.sh`).
 *
 * Everything but the browser is the app's: writer, route in process, client reader, `performance-cache` under the rules,
 * query options and keys. The month is the real one: the emulator's clock cannot be set. Last month closes at 1000.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RulesTestContext, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { Timestamp } from 'firebase-admin/firestore';
import { QueryClient } from '@tanstack/react-query';
import { externalFlowOf } from '@/lib/utils/cashFlowMap';
import { attributePeriodReturn } from '@/lib/utils/performanceAttribution';
import { italyMonthEnd, italyMonthLabel, italyMonthOf, monthFromIndex, monthIndex } from '@/lib/utils/expenseTotals';
import type { PerformanceInputs } from '@/lib/services/performanceService';
import type { MonthlySnapshot } from '@/types/assets';
import type { PerformanceData } from '@/types/performance';

const enabled = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const UID = 'ren15b-reader';
const OWNED = ['assets', 'expenses', 'assetTransactions', 'dividends', 'pensionContributions', 'monthly-snapshots'];

const { client, route } = vi.hoisted(() => ({
  client: { db: undefined as ReturnType<RulesTestContext['firestore']> | undefined },
  route: { fails: false, flows: 0, beforeFlows: null as null | (() => Promise<unknown>) },
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase/config', () => ({ get db() { return client.db; }, auth: { currentUser: null } }));
vi.mock('@/lib/helpers/priceUpdater', () => ({ updateUserAssetPrices: async () => ({ updated: 0, failed: [], message: 'ok', failures: [], anomalies: [] }) }));
vi.mock('@/lib/server/apiAuth', () => ({ requireFirebaseAuth: async () => ({ uid: UID }), assertCanAccessAccount: async () => undefined, getApiAuthErrorResponse: () => null }));
vi.mock('@/lib/services/performanceYieldsService', () => ({ fetchPerformanceYields: async () => ({}) }));
vi.mock('@/lib/utils/authFetch', () => ({
  authenticatedFetch: async (url: string, init: { body: string }) => {
    if (route.fails) return new Response('{}', { status: 500 });
    if (init.body.includes('"flows"')) {
      route.flows += 1;
      const before = route.beforeFlows;
      route.beforeFlows = null;
      await before?.();
    }
    return (await import('./helpers/performanceExpensesRoute')).answerPerformanceExpenses(url, init);
  },
}));

const month = italyMonthOf(new Date());
const previous = monthFromIndex(monthIndex(month) - 1);
const lastMonth = Timestamp.fromDate(new Date(italyMonthEnd(previous).getTime() - 5 * 86_400_000));

describe.skipIf(!enabled)('REN15b — the running month read back', () => {
  let env: RulesTestEnvironment;
  let db: typeof import('@/lib/firebase/admin').adminDb;
  let app: typeof import('@/lib/query/performanceQueries') & typeof import('@/lib/services/performanceService');
  let writer: typeof import('@/lib/server/portfolioSnapshot').createPortfolioSnapshot;
  let ask: () => Promise<import('@/lib/services/performanceReadingClient').PerformanceReading>;
  let browser: QueryClient;

  const clean = async () => {
    for (const name of OWNED) {
      const { docs } = await db.collection(name).where('userId', '==', UID).get();
      for (let i = 0; i < docs.length; i += 400) {
        const batch = db.batch();
        docs.slice(i, i + 400).forEach((doc) => batch.delete(doc.ref));
        await batch.commit();
      }
    }
    await Promise.all(['snapshot-captures', 'performance-cache', 'expense-totals', 'expense-totals-meta', 'dashboardOverviewSummaries'].map((name) => db.collection(name).doc(UID).delete()));
  };
  const cash = (quantity: number) => db.doc('assets/ren15b-r-cash').set({ userId: UID, type: 'cash', assetClass: 'cash', ticker: 'CONTO', name: 'Conto', quantity, currentPrice: 1, currency: 'EUR' });
  const row = (id: string, amount: number, date: Timestamp, updatedAt = Timestamp.now()) =>
    db.doc(`expenses/ren15b-r-${id}`).set({ userId: UID, date, amount, type: amount > 0 ? 'income' : 'variable', categoryId: 'altro', categoryName: 'Altro', currency: 'EUR', createdAt: date, updatedAt });
  const take = async (value: number) => {
    await cash(value);
    expect(await writer(UID, { writtenBy: 'cron' })).toMatchObject({ capture: 'saved', data: { totalNetWorth: value } });
  };
  const verified = () => db.collection('expense-totals-meta').doc(UID).set({ userId: UID, lastVerifiedAt: Timestamp.fromMillis(Date.now() - 3_600_000) });

  const inputs = async (): Promise<PerformanceInputs> => {
    const { snapshotFromData } = await import('@/lib/utils/snapshotDocument');
    const { docs } = await db.collection('monthly-snapshots').where('userId', '==', UID).get();
    return { snapshots: docs.map((doc) => snapshotFromData(doc.data())) as MonthlySnapshot[], ...account, contributions: [], trades: [], dividends: [] };
  };
  /** Settings and assets of the page: none, or a pension fund in the base (C12). */
  let account: Pick<PerformanceInputs, 'settings' | 'assets'> = { settings: null, assets: [] };
  /** Open Rendimenti: the reading, the metrics under its key, and wherever a change meanwhile sends the page. */
  async function open(): Promise<{ data: PerformanceData; setup: ReturnType<typeof app.resolvePerformanceSetup>; hops: number }> {
    const now = new Date();
    const list = await inputs();
    const asked = app.performanceReadingQueryOptions(UID, now);
    await browser.fetchQuery(asked).catch(() => undefined);
    for (let hops = 0; hops < 5; hops++) {
      const reading = app.resolveExpenseReading(browser.getQueryState(asked.queryKey), now)!;
      const setup = app.resolvePerformanceSetup(list, reading.capture, now);
      try {
        const data = await browser.fetchQuery({ ...app.performanceDataQueryOptions(UID, list, setup, reading), staleTime: Infinity });
        return { data, setup, hops };
      } catch (error) {
        if (!(error instanceof app.ExpensesMovedError)) throw error;
      }
    }
    throw new Error('The page never settled');
  }
  const flow = (data: PerformanceData) => data.allTime.cashFlows.reduce((sum, cf) => sum + externalFlowOf(cf), 0);

  beforeAll(async () => {
    const { initializeTestEnvironment } = await import('@firebase/rules-unit-testing');
    env = await initializeTestEnvironment({ projectId: process.env.GCLOUD_PROJECT || 'demo-net-worth' });
    client.db = env.authenticatedContext(UID).firestore();
    db = (await import('@/lib/firebase/admin')).adminDb;
    writer = (await import('@/lib/server/portfolioSnapshot')).createPortfolioSnapshot;
    app = { ...(await import('@/lib/query/performanceQueries')), ...(await import('@/lib/services/performanceService')) };
    ask = async () => (await import('@/lib/services/performanceReadingClient')).fetchPerformanceReading(UID);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await db.collection('allowed-users').doc(UID).set({ allowedAt: Timestamp.now() });
    await clean();
  });
  beforeEach(async () => {
    Object.assign(route, { fails: false, flows: 0, beforeFlows: null });
    browser = new QueryClient();
    account = { settings: null, assets: [] };
    await db.doc(`monthly-snapshots/${UID}-${previous.year}-${previous.month}`).set({ userId: UID, ...previous, totalNetWorth: 1000, liquidNetWorth: 1000, illiquidNetWorth: 0, byAssetClass: { cash: 1000 }, assetAllocation: {}, createdAt: lastMonth });
    await verified();
  });
  afterEach(async () => {
    browser.clear();
    await clean();
  });
  afterAll(async () => {
    if (!db) return;
    await db.collection('allowed-users').doc(UID).delete();
    await env.cleanup();
  });

  it('A4 — a copied salary corrected after the snapshot: the copy holds, and the key too', async () => {
    await row('salary', 200, Timestamp.now());
    await take(1200);
    const before = await ask();
    await row('salary', 300, Timestamp.now());
    const after = await ask();
    expect(after.capture).toMatchObject({ state: 'ready', captureKey: before.capture.captureKey, sources: { expenses: [{ id: 'ren15b-r-salary', amount: 200 }] } });
    expect(after.fingerprint).not.toBe(before.fingerprint);
    expect(flow((await open()).data)).toBe(200);
  });

  it('B2, B14 — a row created before the snapshot and brought in is «moved»; one created after waits', async () => {
    await row('cost', -100, lastMonth);
    await take(900);
    await row('new', 500, Timestamp.now(), Timestamp.fromMillis(Date.now() - 3_600_000));
    expect((await ask()).capture).toMatchObject({ state: 'ready', sources: { expenses: [] } });
    await db.doc('expenses/ren15b-r-cost').update({ date: Timestamp.now(), updatedAt: Timestamp.now() });
    expect((await ask()).capture).toMatchObject({ state: 'withheld', reason: 'moved' });
  });

  it('B21 — found on the third page of the changed rows, when the fingerprint gave up', async () => {
    await row('cost', -100, lastMonth);
    await take(900);
    for (let start = 0; start < 1100; start += 400) {
      const batch = db.batch();
      for (let i = start; i < Math.min(start + 400, 1100); i++) batch.set(db.doc(`expenses/ren15b-r-many-${i}`), { userId: UID, date: lastMonth, amount: -1, type: 'variable', categoryId: 'altro', categoryName: 'Altro', currency: 'EUR', createdAt: lastMonth, updatedAt: Timestamp.now() });
      await batch.commit();
    }
    expect(await ask()).toMatchObject({ fingerprint: null, capture: { state: 'ready' } });
    await db.doc('expenses/ren15b-r-cost').update({ date: Timestamp.now(), updatedAt: Timestamp.now() });
    expect((await ask()).capture).toMatchObject({ state: 'withheld', reason: 'moved' });
  }, 60_000);

  it.each([['verified', true], ['unverified (C11)', false]])('C6 — a new snapshot between the two calls, expenses %s: everything is of the new one', async (_label, isVerified) => {
    if (!isVerified) await db.collection('expense-totals-meta').doc(UID).delete();
    await take(1000);
    // Snapshot A is 1000 without flows; B is 1500 with a salary of 500: 0%, never −40% nor +50%.
    route.beforeFlows = async () => {
      await row('salary', 500, Timestamp.now());
      await take(1500);
    };
    const { data, hops } = await open();
    expect(hops).toBeGreaterThan(0);
    expect(data.allTime).toMatchObject({ startNetWorth: 1000, endNetWorth: 1500 });
    expect(flow(data)).toBe(500);
    expect(data.allTime.roi).toBeCloseTo(0, 6);
    // Nothing kept, in memory or in Firestore, says anything else.
    for (const [, kept] of browser.getQueriesData<PerformanceData>({ queryKey: ['performance', 'data', UID] })) if (kept) expect(kept.captureKey).toBe(data.captureKey);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const stored = (await db.collection('performance-cache').doc(UID).get()).data();
    if (isVerified) expect(stored!.cacheKey).toContain(`-k${data.captureKey}`);
    else expect(stored).toBeUndefined();
  });

  it('C12 — the second visit reads the figures from the cache, and the movements still come with the first call', async () => {
    await row('salary', 200, Timestamp.now());
    await take(1200);
    await open();
    await vi.waitFor(async () => expect((await db.collection('performance-cache').doc(UID).get()).exists).toBe(true), { timeout: 5000 });
    route.flows = 0;
    browser = new QueryClient();
    const { data } = await open();
    expect(route.flows).toBe(0);
    expect(flow(data)).toBe(200);
    expect((await ask()).capture.sources!.expenses).toHaveLength(1);
  });

  it('C12 — a TFR of 100 deleted after the snapshot, the figures from the cache: 0%, and 0 € to the fund, never +100 €', async () => {
    const fund = { userId: UID, type: 'pensionFund', assetClass: 'equity', ticker: 'FONDO', name: 'Fondo', currentPrice: 1, currency: 'EUR' };
    const held = (value: number) => ({ totalNetWorth: value, liquidNetWorth: 0, illiquidNetWorth: value, byAssetClass: { equity: value }, assetAllocation: {}, byAsset: [{ assetId: 'ren15b-r-fund', ticker: 'FONDO', name: 'Fondo', quantity: value, price: 1, totalValue: value }] });
    const first = monthFromIndex(monthIndex(month) - 2);
    for (const m of [first, previous]) await db.doc(`monthly-snapshots/${UID}-${m.year}-${m.month}`).set({ userId: UID, ...m, ...held(2000), createdAt: Timestamp.fromDate(italyMonthEnd(m)) });
    await db.doc('assets/ren15b-r-fund').set({ ...fund, quantity: 2100 });
    await db.doc('pensionContributions/ren15b-r-tfr').set({ userId: UID, assetId: 'ren15b-r-fund', source: 'tfr', amount: 100, date: Timestamp.now(), createdAt: Timestamp.now(), taxYear: month.year, deductible: false });
    expect(await writer(UID, { writtenBy: 'cron' })).toMatchObject({ capture: 'saved', data: { totalNetWorth: 2100 } });
    await db.doc('pensionContributions/ren15b-r-tfr').delete();
    account = {
      settings: { performanceIncludesPensionFunds: true, pensionReturnStartMonth: italyMonthLabel(first) } as PerformanceInputs['settings'],
      assets: [{ ...fund, id: 'ren15b-r-fund', quantity: 2100 }] as unknown as PerformanceInputs['assets'],
    };
    await open();
    await vi.waitFor(async () => expect((await db.collection('performance-cache').doc(UID).get()).exists).toBe(true), { timeout: 5000 });
    route.flows = 0;
    browser = new QueryClient();
    const { data, setup } = await open();
    expect(route.flows).toBe(0);
    expect(data.allTime.roi).toBeCloseTo(0, 6);
    const attributedWith = (contributions: PerformanceInputs['contributions']) => attributePeriodReturn({
      snapshots: setup.base.snapshots, cashFlows: data.allTime.cashFlows, excludedAssetIds: setup.base.excludedAssetIds,
      pension: { fundIds: setup.base.pensionFundIds, entryMonth: setup.base.pensionEntryMonth, contributions },
      assets: account.assets, dividendsByAsset: new Map(),
    })!.rows.map((row) => row.total);
    expect(attributedWith(setup.measured.contributions)).toEqual([]);
    // The live list, where the contribution is gone, would call it a return.
    expect(attributedWith([])).toEqual([100]);
  });

  it('C21 — the route fails after a good reading: the running month is left out, and nothing is stored', async () => {
    await take(1100);
    expect((await open()).data.allTime.endNetWorth).toBe(1100);
    // The first visit's cache is written behind the page's back: let it land, then start from none.
    await vi.waitFor(async () => expect((await db.collection('performance-cache').doc(UID).get()).exists).toBe(true), { timeout: 5000 });
    await db.collection('performance-cache').doc(UID).delete();
    route.fails = true;
    const { data } = await open();
    expect(data.allTime.hasInsufficientData).toBe(true);
    expect(data.captureKey).toMatch(/^unreachable/);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect((await db.collection('performance-cache').doc(UID).get()).exists).toBe(false);
  });
});
