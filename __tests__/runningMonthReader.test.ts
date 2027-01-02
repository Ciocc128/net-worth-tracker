/**
 * The running month of Rendimenti, from the evening snapshot to the figures — doc/rendimenti-review/ren15b.md §§ 4–6.
 *
 * Whole chain over the in-memory Admin fake: the REAL writer takes the snapshots (February's and March's), the movements
 * change as the app would change them, the REAL route answers, and the metrics are computed the way the page does.
 * What needs a real database is in ren15bReaderEmulator.test.ts.
 *
 * `return` is March's: r = (V1 − V0 − F) / (V0 + F / 2), and `flow` is its F. V0 = 1000 at the end of February 2025, the
 * snapshot is of 10 March at 19:00 in Italy, the page is opened on the 11th. Figures invented and round.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { Timestamp } from 'firebase-admin/firestore';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));
vi.mock('@/lib/firebase/admin', async () => (await import('./helpers/adminFake')).adminModule);
vi.mock('@/lib/helpers/priceUpdater', () => ({ updateUserAssetPrices: async () => ({ updated: 0, failed: [], message: 'ok', failures: [], anomalies: [] }) }));
vi.mock('@/lib/services/hallOfFameService.server', () => ({ updateHallOfFame: vi.fn() }));

import { adminDb, bearer, fake } from './helpers/adminFake';
import { POST } from '@/app/api/performance/expenses/route';
import { POST as manualRoute } from '@/app/api/portfolio/snapshot/manual/route';
import { createPortfolioSnapshot } from '@/lib/server/portfolioSnapshot';
import { rebuildAllExpenseTotals } from '@/lib/server/expenseTotals';
import { readPerformanceExpenses } from '@/lib/server/performanceExpenses';
import { calculatePerformanceForPeriod, prepareMonthlyReturnsHeatmap, resolvePerformanceSetup, type PerformanceInputs } from '@/lib/services/performanceService';
import { dividendReceiptsFromDocs } from '@/lib/utils/dividendReceipt';
import { AGGREGATED_ROW_PREFIX } from '@/lib/utils/expenseTotals';
import { externalFlowOf } from '@/lib/utils/cashFlowMap';
import { MAX_CHANGED_EXPENSE_ROWS } from '@/lib/utils/expenseFingerprint';
import { attributePeriodReturn, sumDividendsByAsset } from '@/lib/utils/performanceAttribution';
import { fromPerformanceExpenseWire, type PerformanceExpensesAnswer } from '@/lib/utils/performanceExpenses';
import { measuredExpenses } from '@/lib/utils/runningMonth';
import { snapshotFromData } from '@/lib/utils/snapshotDocument';
import type { Expense } from '@/types/expenses';
import type { TimePeriod } from '@/types/performance';

const UID = 'owner-1';
const DIV = 'dividendi';
const COPY = `snapshot-captures/${UID}`;
const MARCH = `monthly-snapshots/${UID}-2025-3`;
const FEB_END = '2025-02-28T18:00:00Z';
const EVENING = '2025-03-10T18:00:00Z';
const NEXT_DAY = '2025-03-11T11:00:00Z';
const setClock = (iso: string) => vi.setSystemTime(new Date(iso));
/** Noon in Italy of a day of 2025 (MM-DD). */
const day = (monthDay: string) => Timestamp.fromDate(new Date(`2025-${monthDay}T11:00:00Z`));

/** Write a document now: its creation time is the server's, whatever the row says. */
async function put(path: string, data: Record<string, unknown>) {
  fake.set(path, { userId: UID, updatedAt: Timestamp.now(), createdAt: Timestamp.now(), ...data });
  await adminDb.doc(path).get();
}
const change = (path: string, patch: Record<string, unknown>) => fake.set(path, { ...fake.get(path)!, updatedAt: Timestamp.now(), ...patch });
const drop = (path: string) => void fake.docs.delete(path);

const movement = (id: string, monthDay: string, amount: number, more: Record<string, unknown> = {}) =>
  put(`expenses/${id}`, { date: day(monthDay), amount, type: amount > 0 ? 'income' : 'variable', categoryId: 'altro', categoryName: 'Altro', currency: 'EUR', ...more });
const trade = (id: string, monthDay: string, type: 'buy' | 'sell', quantity: number, pricePerUnit: number, more: Record<string, unknown> = {}) =>
  put(`assetTransactions/${id}`, { assetId: 'etf', type, date: day(monthDay), quantity, pricePerUnit, priceEur: pricePerUnit, linkedCashAssetId: 'conto', ...more });
/** Gross 50, tax 13, net 37. */
const coupon = (monthDay: string, more: Record<string, unknown> = {}) =>
  put('dividends/coupon', { assetId: 'etf', paymentDate: day(monthDay), grossAmount: 50, taxAmount: 13, netAmount: 37, currency: 'EUR', ...more });
const contribution = (id: string, amount: number, more: Record<string, unknown> = {}) =>
  put(`pensionContributions/${id}`, { assetId: 'fondo', source: 'tfr', amount, date: Timestamp.now(), taxYear: 2025, deductible: false, ...more });

const KINDS: Record<string, Record<string, unknown>> = {
  conto: { type: 'cash', assetClass: 'cash' },
  secondo: { type: 'cash', assetClass: 'cash' },
  fuori: { type: 'cash', assetClass: 'cash', allocationRole: 'excluded' },
  casa: { type: 'realestate', assetClass: 'realestate', allocationRole: 'excluded' },
  etf: { type: 'etf', assetClass: 'equity' },
  fondo: { type: 'pensionFund', assetClass: 'equity' },
};
/** What is held now: `[quantity, price]`, or a quantity at price 1. */
function hold(positions: Record<string, number | [number, number]>) {
  for (const [id, position] of Object.entries(positions)) {
    const [quantity, currentPrice] = typeof position === 'number' ? [position, 1] : position;
    fake.set(`assets/${id}`, { userId: UID, ticker: id, name: id, currency: 'EUR', ...KINDS[id], quantity, currentPrice });
  }
}
const take = async (iso?: string) => {
  if (iso) setClock(iso);
  expect((await createPortfolioSnapshot(UID, { writtenBy: 'cron' })).status).toMatch(/created|updated/);
};

const editCopy = (patch: Record<string, unknown>) => fake.set(COPY, { ...fake.get(COPY)!, ...patch });
const editRows = (edit: (rows: Record<string, unknown[]>) => void) => {
  const rows = JSON.parse(fake.get(COPY)!.rows as string);
  edit(rows);
  editCopy({ rows: JSON.stringify(rows) });
};

const list = (collection: string) => [...fake.docs.entries()].filter(([path]) => path.startsWith(`${collection}/`)).map(([path, data]) => ({ id: path.split('/')[1], data }));
const revived = <T,>(collection: string) =>
  list(collection).map(({ id, data }) => ({ id, ...Object.fromEntries(Object.entries(data).map(([key, value]) => [key, value instanceof Timestamp ? value.toDate() : value])) })) as T[];

let settings: Record<string, unknown> = {};
const dividendCategory = () => ('dividendIncomeCategoryId' in settings ? (settings.dividendIncomeCategoryId as string | undefined) : DIV);

async function ask(mode: 'fingerprint' | 'flows' = 'flows'): Promise<PerformanceExpensesAnswer> {
  const request = new NextRequest('http://localhost/api/performance/expenses', { method: 'POST', headers: bearer(UID), body: JSON.stringify({ ownerId: UID, mode, ...(mode === 'flows' ? { dividendCategoryId: dividendCategory() } : {}) }) });
  const response = await POST(request);
  expect(response.status).toBe(200);
  return response.json();
}


/** What Rendimenti shows if opened now, on the rows of the route or on `rows`. */
async function open(period: TimePeriod = 'ALL', rows?: Expense[]) {
  const now = new Date();
  const answer = await ask();
  const inputs = {
    snapshots: list('monthly-snapshots').map(({ data }) => snapshotFromData(data)).sort((a, b) => a.year - b.year || a.month - b.month),
    assets: revived('assets'),
    settings: { riskFreeRate: 0, dividendIncomeCategoryId: DIV, ...settings },
    contributions: revived('pensionContributions'),
    trades: revived('assetTransactions'),
    dividends: dividendReceiptsFromDocs(list('dividends').map(({ id, data }) => ({ id, data: () => data }))),
  } as unknown as PerformanceInputs;
  const setup = resolvePerformanceSetup(inputs, answer.capture, now);
  const { base } = setup;
  const expenses = measuredExpenses(rows ?? answer.rows!.map(fromPerformanceExpenseWire), answer.capture, now);
  const metrics = await calculatePerformanceForPeriod(
    UID, base.snapshots, period, 0, undefined, undefined, expenses, dividendCategory(), base.pensionFlows, base.portfolioFlows, setup.returnFlows, now, setup.captureDay,
  );
  const months = metrics.hasInsufficientData ? [] : prepareMonthlyReturnsHeatmap(base.snapshots, metrics.cashFlows).flatMap((year) => year.months.map((m) => ({ ...m, year: year.year })));
  const returnOf = (month: number) => months.find((m) => m.month === month && m.year === 2025)?.return ?? null;
  const flowOf = (month: number) => metrics.cashFlows.filter((cf) => cf.month === `2025-${String(month).padStart(2, '0')}`).reduce((sum, cf) => sum + externalFlowOf(cf), 0);
  return { capture: answer.capture, fingerprint: answer.fingerprint, setup, metrics, returnOf, flowOf, return: returnOf(3), flow: flowOf(3) };
}
type Page = Awaited<ReturnType<typeof open>>;
function expectMarch(page: Page, percent: number, flow: number) {
  expect(page.capture.state).toBe('ready');
  expect(page.return).toBeCloseTo(percent, 6);
  expect(page.flow).toBeCloseTo(flow, 6);
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {});
});
afterAll(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
beforeEach(() => {
  fake.reset();
  fake.allow(UID);
  settings = {};
  setClock(FEB_END);
});

describe('the whole net worth: flows from Cashflow (C)', () => {
  beforeEach(async () => {
    hold({ conto: 1000 });
    await take(FEB_END);
    setClock('2025-03-10T09:00:00Z');
  });
  const captured = async (value: number) => {
    hold({ conto: value });
    await take(EVENING);
    setClock(NEXT_DAY);
  };

  it('REN15.1 — a salary of 500 dated the 27th waits: 10/1000 = +1%', async () => {
    await movement('salary', '03-27', 500, { linkedCashAssetId: 'conto' });
    await captured(1010);
    const page = await open();
    expectMarch(page, 1, 0);
    expect(page.capture.waiting).toMatchObject([{ source: 'expenses', reason: 'after-capture-day', row: { id: 'salary' } }]);
    // B7: the period closes on the day of the snapshot, 23:59:59.999 in Italy.
    expect(page.metrics.endDate.toISOString()).toBe('2025-03-10T22:59:59.999Z');
  });

  it('A3 — a salary of 500 saved after the snapshot of its own day: +1%, then 10/1250 = +0,80% once recaptured', async () => {
    await captured(1010);
    setClock('2025-03-10T20:00:00Z');
    await movement('salary', '03-10', 500, { linkedCashAssetId: 'conto' });
    expectMarch(await open(), 1, 0);
    hold({ conto: 1510 });
    await take();
    expectMarch(await open(), 0.8, 500);
  });

  it('A4, A5 — a copied salary of 200 corrected or deleted moves nothing until the next snapshot', async () => {
    await movement('salary', '03-05', 200, { linkedCashAssetId: 'conto' });
    await captured(1200);
    const before = await open();
    expectMarch(before, 0, 200);
    change('expenses/salary', { amount: 300 });
    const corrected = await open();
    expectMarch(corrected, 0, 200);
    // C4: the same running month under the same key, and another fingerprint.
    expect(corrected.capture.captureKey).toBe(before.capture.captureKey);
    drop('expenses/salary');
    expectMarch(await open(), 0, 200);
    hold({ conto: 1000 });
    await take();
    expectMarch(await open(), 0, 0);
  });

  it('A6, A26 — an expense that moved no account does not count, whether pending or settled without its account', async () => {
    await movement('pending', '03-08', -100, { linkedCashAssetId: 'conto' });
    await movement('skipped', '03-08', -100, { settlementSkipped: ['gone'], linkedCashAssetId: 'gone' });
    await captured(1000);
    // The snapshot settles what is due before it reads: what is still pending in a copy is a settlement that failed.
    editRows(({ expenses }) => Object.assign(expenses.find((row) => (row as { id: string }).id === 'pending')!, { balancePending: true }));
    const page = await open();
    expectMarch(page, 0, 0);
    expect(page.capture.waiting!.map((w) => w.reason).sort()).toEqual(['balance-pending', 'settlement-skipped']);
  });

  it('A12 — a balance that already holds a salary not written yet reads +50% until the next snapshot (declared limit)', async () => {
    await captured(1500);
    await movement('salary', '03-10', 500);
    expectMarch(await open(), 50, 0);
    await take();
    expectMarch(await open(), 0, 500);
  });

  it('A13 — December 1000, a deposit of 200 in January without a snapshot, March 1200: F = 200, 0%', async () => {
    fake.docs.delete(`monthly-snapshots/${UID}-2025-2`);
    setClock('2024-12-31T18:00:00Z');
    hold({ conto: 1000 });
    await take();
    setClock('2025-01-15T18:00:00Z');
    await movement('deposit', '01-15', 200);
    await captured(1200);
    const page = await open();
    expect(page.metrics.roi).toBeCloseTo(0, 6);
    expect(page.metrics.netCashFlow).toBe(200);
  });

  it('A18 — an expense with no certain day waits also on its technical date, the 31st: 0%, never 100/950', async () => {
    await movement('someday', '03-31', -100, { expectedFrom: '2025-03' });
    hold({ conto: 1000 });
    await take('2025-03-31T18:00:00Z');
    expectMarch(await open(), 0, 0);
  });

  it('A27 — a salary written and not credited yet: −500/1250 = −40% until the next snapshot (declared limit)', async () => {
    await movement('salary', '03-10', 500, { linkedCashAssetId: 'conto' });
    await captured(1000);
    expectMarch(await open(), -40, 500);
  });

  it('B8, B17 — saved on the 31st after the snapshot: 0% until midnight, then March counts whole and live', async () => {
    hold({ conto: 1000 });
    await take('2025-03-31T18:00:00Z');
    setClock('2025-03-31T19:00:00Z');
    await movement('salary', '03-31', 500);
    setClock('2025-03-31T21:59:59.999Z');
    const evening = await open();
    expectMarch(evening, 0, 0);
    setClock('2025-03-31T22:00:00Z');
    const midnight = await open();
    expect(midnight.capture).toMatchObject({ month: 4, state: 'none' });
    expect(midnight.return).toBeCloseTo(-40, 6);
    expect(midnight.metrics.endDate.toISOString()).toBe('2025-03-31T21:59:59.999Z');
    // The page left open still holds March's answer: with the new clock it is a closed month all the same.
    const live = [{ id: 'salary', amount: 500, date: new Date('2025-03-31T11:00:00Z') }] as unknown as Parameters<typeof measuredExpenses>[0];
    expect(measuredExpenses(live, evening.capture, new Date())).toEqual(live);
  });

  it('B9, B18 — the day of the snapshot is the Italian one in both time zones', async () => {
    hold({ conto: 1000 });
    await movement('late', '03-11', 500);
    await take('2025-03-10T23:30:00Z');
    expect(await open()).toMatchObject({ capture: { captureDay: '2025-03-11' }, flow: 500 });
    await take('2025-03-30T22:30:00Z');
    expect((await open()).capture.captureDay).toBe('2025-03-31');
  });

  it('C5, C20 — a new snapshot of equal value and other movements has another key', async () => {
    await captured(1000);
    const before = await open();
    await movement('salary', '03-05', 200);
    await movement('rent', '03-05', -200);
    await take();
    const after = await open();
    expect(after.capture.captureKey).not.toBe(before.capture.captureKey);
    expect(after.setup.cacheKeyFor('same')).not.toBe(before.setup.cacheKeyFor('same'));
  });

  it('C10 — no snapshot of the running month: nothing withheld, the period ends in February', async () => {
    hold({ conto: 900 });
    await take('2025-01-31T18:00:00Z');
    setClock(NEXT_DAY);
    await movement('salary', '03-05', 500);
    const page = await open();
    expect(page.capture.state).toBe('none');
    expect(page.setup.withheld).toBeNull();
    expect(page.metrics).toMatchObject({ endMonth: { year: 2025, month: 2 }, netCashFlow: 0 });
  });

  it('C19 — a note on the snapshot changes neither the pair nor its key', async () => {
    await captured(1100);
    const before = await open();
    fake.set(MARCH, { ...fake.get(MARCH)!, note: 'una nota' });
    const after = await open();
    expect(after.capture).toEqual(before.capture);
    expect(JSON.stringify(after.capture)).not.toContain('una nota');
  });

  it('both questions give the same running month, and nothing is written', async () => {
    await movement('salary', '03-05', 100, { notes: 'privata' });
    await captured(1100);
    fake.clearLog();
    const [short, long] = [await ask('fingerprint'), await ask('flows')];
    expect(short.capture).toEqual(long.capture);
    expect(short.capture.sources!.expenses).toMatchObject([{ id: 'salary', amount: 100 }]);
    expect(JSON.stringify(short)).not.toContain('privata');
    expect(fake.writes).toEqual([]);
  });
});

describe('a movement that changes month after the snapshot (D-REN78)', () => {
  /** January 1000, February `feb`, then March taken at `mar`. */
  const history = async (feb: number, mar: number, before: () => Promise<void>) => {
    hold({ conto: 1000 });
    await take('2025-01-31T18:00:00Z');
    hold({ conto: feb });
    await take(FEB_END);
    setClock('2025-03-05T18:00:00Z');
    await before();
    hold({ conto: mar });
    await take(EVENING);
    setClock(NEXT_DAY);
  };

  /** Where February's figures come from: the row itself, its month in the totals, its day in the cells of REN15a. */
  const SOURCES: Array<[string, null | 'month' | 'day', string]> = [
    ['rows', null, 'salary'],
    ['monthly totals', 'month', `${AGGREGATED_ROW_PREFIX}2025-02:0`],
    ['daily cells (B11)', 'day', `${AGGREGATED_ROW_PREFIX}2025-02-25:0`],
  ];
  it.each(SOURCES)('B1 — the copied salary of 200 moved to 25 February counts there only, from the %s', async (_label, totals, id) => {
    await history(1000, 1200, () => movement('salary', '03-05', 200));
    const before = await open();
    change('expenses/salary', { date: day('02-25') });
    if (totals) {
      // Two days later the change is older than the check's margin: the totals are trusted, no row of February is read.
      setClock('2025-03-13T11:00:00Z');
      await rebuildAllExpenseTotals(UID);
      fake.set(`expense-totals-meta/${UID}`, { userId: UID, lastVerifiedAt: Timestamp.fromDate(new Date(Date.now() - 3_600_000)) });
    }
    const { rows } = await readPerformanceExpenses(UID, { dividendCategoryId: DIV, dated: totals === 'day' ? true : undefined });
    expect(rows.map((row) => row.id)).toEqual([id]);
    const page = await open('ALL', rows);
    // February: (1000 − 1000 − 200) / (1000 + 100). March: (1200 − 1000) / 1000.
    expect(page.returnOf(2)).toBeCloseTo(-200 / 11, 6);
    expectMarch(page, 20, 0);
    expect(page.metrics.netCashFlow).toBe(200);
    expect(page.capture.captureKey).not.toBe(before.capture.captureKey);
  });

  it('B12 — the same, corrected to 300: February −300/1150, March +20%, one occurrence', async () => {
    await history(1000, 1200, () => movement('salary', '03-05', 200));
    change('expenses/salary', { date: day('02-25'), amount: 300 });
    const page = await open();
    expect(page.returnOf(2)).toBeCloseTo((-300 / 1150) * 100, 6);
    expectMarch(page, 20, 0);
    expect(page.metrics.netCashFlow).toBe(300);
  });

  it.each([['3 March', '03-03'], ['15 March, after the snapshot (B10)', '03-15']])('B2 — an expense of February moved to %s: the month is left out, February reads −10%', async (_label, to) => {
    await history(900, 900, async () => {});
    fake.set('expenses/cost', {});
    setClock('2025-02-25T11:00:00Z');
    await movement('cost', '02-25', -100);
    setClock(NEXT_DAY);
    change('expenses/cost', { date: day(to) });
    const page = await open();
    expect(page.capture).toMatchObject({ state: 'withheld', reason: 'moved' });
    expect(page.setup.withheld).toEqual({ year: 2025, month: 3, reason: 'moved' });
    expect(page.returnOf(2)).toBeCloseTo(-10, 6);
    expect(page.metrics.endDate.toISOString()).toBe('2025-02-28T22:59:59.999Z');
  });

  it('B21 — found also when more rows changed than the fingerprint reads', async () => {
    setClock('2025-02-25T11:00:00Z');
    await movement('cost', '02-25', -100);
    await history(900, 900, async () => {});
    fake.set(`expense-totals-meta/${UID}`, { userId: UID, lastVerifiedAt: Timestamp.fromDate(new Date(Date.now() - 3_600_000)) });
    // The moved row is the last one changed: a reading that stops at the first page would not see it.
    for (let i = 0; i <= Math.max(MAX_CHANGED_EXPENSE_ROWS, 500); i++) fake.set(`expenses/many-${i}`, { userId: UID, date: day('01-10'), amount: -1, type: 'variable', categoryId: 'altro', createdAt: Timestamp.now(), updatedAt: Timestamp.now() });
    setClock('2025-03-11T11:30:00Z');
    change('expenses/cost', { date: day('03-03') });
    const answer = await ask('fingerprint');
    expect(answer.fingerprint).toBeNull();
    expect(answer.capture).toMatchObject({ state: 'withheld', reason: 'moved' });
  });

  it('B13 — the copied salary deleted and typed again: the copy holds, the new row waits. 200, never 400', async () => {
    await history(1000, 1200, () => movement('salary', '03-05', 200));
    drop('expenses/salary');
    await movement('again', '03-05', 200);
    expectMarch(await open(), 0, 200);
  });

  it.each([['an hour behind (B14)', -1], ['an hour ahead (B14b)', 1]])('a device whose clock is %s: the server\'s creation time decides', async (_label, hours) => {
    const device = (iso: string) => Timestamp.fromDate(new Date(new Date(iso).getTime() + hours * 3_600_000));
    setClock('2025-02-25T11:00:00Z');
    await movement('cost', '02-25', -100, { createdAt: device('2025-02-25T11:00:00Z') });
    await history(900, 900, async () => {});
    setClock('2025-03-10T18:30:00Z');
    await movement('salary', '03-05', 500, { createdAt: device('2025-03-10T18:30:00Z') });
    expectMarch(await open(), 0, 0);
    change('expenses/cost', { date: day('03-03') });
    expect((await open()).capture.reason).toBe('moved');
  });

  it('B20 — an instalment of April brought to 20 March leaves the month out until the evening', async () => {
    await history(900, 900, () => movement('instalment', '04-20', -100, { balancePending: true }));
    change('expenses/instalment', { date: day('03-20') });
    expect((await open()).capture.reason).toBe('moved');
    await take(NEXT_DAY.replace('11:00', '18:00'));
    expectMarch(await open(), 0, 0);
  });

  it('a copied expense moved to April stays in the copy', async () => {
    await history(1000, 900, () => movement('cost', '03-05', -100));
    change('expenses/cost', { date: day('04-02') });
    expectMarch(await open(), 0, -100);
  });
});

describe('a part of the net worth: measured flows (M)', () => {
  const start = async (positions: Parameters<typeof hold>[0] = { etf: [5, 100], conto: 500 }) => {
    // The ledger starts before the history: no month is an opening position.
    setClock('2025-01-10T11:00:00Z');
    const [quantity, price] = (positions.etf as [number, number] | undefined) ?? [0, 0];
    if (quantity) await trade('opening', '01-10', 'buy', quantity, price, { isBaseline: true });
    hold({ casa: 5000, ...positions });
    await take(FEB_END);
    setClock('2025-03-10T09:00:00Z');
  };
  const captured = async (positions: Parameters<typeof hold>[0] = {}) => {
    hold(positions);
    await take(EVENING);
    setClock(NEXT_DAY);
  };

  it('REN15.2, REN15.2b — an internal purchase of 300 after the snapshot is not capital that left: 0% before and after the next', async () => {
    await start();
    await captured();
    setClock('2025-03-10T20:00:00Z');
    await trade('buy', '03-10', 'buy', 3, 100);
    const before = await open();
    expectMarch(before, 0, 0);
    expect(before.metrics.flowSource).toBe('portfolio');
    // The invested capital reads the same trades.
    expect(before.setup.measured.trades.map((t) => t.id)).toEqual(['opening']);
    hold({ etf: [8, 100], conto: 200 });
    await take();
    const after = await open();
    expectMarch(after, 0, 0);
    expect(after.setup.measured.trades.map((t) => t.id)).toEqual(['opening', 'buy']);
  });

  it('A1 — bought after the snapshot, then a rise: 8 × 110 + 200 = 1080, +8%', async () => {
    await start();
    await captured();
    await trade('buy', '03-11', 'buy', 3, 100);
    expectMarch(await open(), 0, 0);
    hold({ etf: [8, 110], conto: 200 });
    await take('2025-03-11T18:00:00Z');
    expectMarch(await open(), 8, 0);
  });

  it('A2, A24 — an internal sale after the snapshot, with its fee and tax: 0%', async () => {
    await start();
    await captured();
    await trade('sell', '03-11', 'sell', 2, 100, { fees: 10, withheldTaxEur: 20, feeExpenseId: 'fee' });
    await movement('fee', '03-11', -10, { feeOfTradeId: 'sell', linkedCashAssetId: 'conto' });
    expectMarch(await open(), 0, 0);
  });

  it('A23 — the same sale copied: F = −190 + 170 = −20, −10/990', async () => {
    await start();
    await trade('sell', '03-10', 'sell', 2, 100, { fees: 10, withheldTaxEur: 20, feeExpenseId: 'fee' });
    await movement('fee', '03-10', -10, { feeOfTradeId: 'sell', linkedCashAssetId: 'conto' });
    await captured({ etf: [3, 100], conto: 670 });
    expectMarch(await open(), (-10 / 990) * 100, -20);
  });

  it('A25 — a transfer of 400 between two accounts of the base: 0% before and after, never one leg', async () => {
    await start({ conto: 600, secondo: 400 });
    await captured();
    await movement('transfer', '03-10', 400, { type: 'transfer', linkedCashAssetId: 'conto', transferCashAssetId: 'secondo' });
    expectMarch(await open(), 0, 0);
    hold({ conto: 200, secondo: 800 });
    await take();
    expectMarch(await open(), 0, 0);
  });

  it('A33 — a transfer whose other account is gone: the leg that moved counts, F = −400, 0%', async () => {
    await start({ conto: 1000 });
    await movement('transfer', '03-08', 400, { type: 'transfer', linkedCashAssetId: 'conto', transferCashAssetId: 'gone', settlementSkipped: ['gone'] });
    await captured({ conto: 600 });
    expectMarch(await open(), 0, -400);
  });

  it.each([['A9, A14', DIV], ['with no dividend category chosen (A15)', undefined]])('%s — a coupon with no row was not paid: 0%%, and nothing in the attribution', async (_label, dividendIncomeCategoryId) => {
    settings = { dividendIncomeCategoryId };
    await start();
    await coupon('03-09');
    await captured();
    const page = await open();
    expectMarch(page, 0, 0);
    expect(page.capture.waiting).toMatchObject([{ source: 'dividends', reason: 'not-paid' }]);
    expect(page.setup.measured.dividends).toEqual([]);
  });

  it('A10 — the same coupon credited: F = 37 − 50 = −13, 50/993,5', async () => {
    await start();
    await coupon('03-10', { expenseId: 'row' });
    await movement('row', '03-10', 37, { categoryId: DIV, linkedCashAssetId: 'conto' });
    await captured({ conto: 537 });
    const page = await open();
    expectMarch(page, (50 / 993.5) * 100, -13);
    expect(sumDividendsByAsset(page.setup.measured.dividends, new Date('2025-03-01'), new Date('2025-03-31')).get('etf')).toBe(50);
  });

  it.each([
    ['credited', {}, 1],
    ['whose account was gone when it settled', { settlementSkipped: ['conto'] }, 0],
    ['still to settle', { balancePending: true }, 0],
  ])('A10 — linked by hand to an income of 28 February %s: paid only if that money moved', async (_label, more, counted) => {
    await start();
    await coupon('03-10', { matchedExpenseId: 'row' });
    await movement('row', '02-28', 37, { categoryId: DIV, linkedCashAssetId: 'conto' });
    await captured();
    change('expenses/row', more);
    const page = await open();
    expect(page.capture.sources?.dividends).toHaveLength(counted);
    expect(page.capture.waiting?.filter(({ source }) => source === 'dividends').map(({ reason }) => reason)).toEqual(counted ? [] : ['row-not-counted']);
  });

  it('A11 — a dividend of the 20th is in neither the flows nor the attribution', async () => {
    await start();
    await captured();
    await coupon('03-20', { expenseId: 'row' });
    await movement('row', '03-20', 37, { categoryId: DIV, linkedCashAssetId: 'conto' });
    const page = await open();
    expectMarch(page, 0, 0);
    expect(page.setup.measured.dividends).toEqual([]);
  });

  it('A16 — credited to an account outside the base: F = −50, 50/975', async () => {
    await start({ etf: [5, 100], conto: 500, fuori: 100 });
    await coupon('03-10', { expenseId: 'row' });
    await movement('row', '03-10', 37, { categoryId: DIV, linkedCashAssetId: 'fuori' });
    await captured({ fuori: 137 });
    expectMarch(await open(), (50 / 975) * 100, -50);
  });

  it('A17 — paid into the base by an instrument outside it: F = 37, 0%', async () => {
    await start();
    await coupon('03-10', { assetId: 'casa', expenseId: 'row' });
    await movement('row', '03-10', 37, { categoryId: DIV, linkedCashAssetId: 'conto' });
    await captured({ conto: 537 });
    expectMarch(await open(), 0, 37);
  });

  it('A28 — the coupon corrected to 100 less 26 after the snapshot: 50/993,5, then 100/987', async () => {
    await start();
    await coupon('03-10', { expenseId: 'row' });
    await movement('row', '03-10', 37, { categoryId: DIV, linkedCashAssetId: 'conto' });
    await captured({ conto: 537 });
    change('dividends/coupon', { grossAmount: 100, taxAmount: 26, netAmount: 74 });
    change('expenses/row', { amount: 74 });
    expectMarch(await open(), (50 / 993.5) * 100, -13);
    hold({ conto: 574 });
    await take();
    expectMarch(await open(), (100 / 987) * 100, -26);
  });

  it('A29 — a coupon without a row beside one typed by hand: 37/1000, and the record waits for REN1', async () => {
    await start();
    await coupon('03-10');
    await movement('typed', '03-10', 37, { categoryId: DIV, linkedCashAssetId: 'conto' });
    await captured({ conto: 537 });
    const page = await open();
    expectMarch(page, 3.7, 0);
    expect(page.capture.waiting).toMatchObject([{ source: 'dividends', row: { id: 'coupon' } }]);
  });

  it('A30 — a coupon with no row and the balance typed by hand: F = 37, 0%', async () => {
    await start();
    await coupon('03-10');
    await captured({ conto: 537 });
    expectMarch(await open(), 0, 37);
  });

  it('a dividend whose row moved to February counts again there with it, under another key', async () => {
    await start();
    await coupon('03-10', { expenseId: 'row' });
    await movement('row', '03-10', 37, { categoryId: DIV, linkedCashAssetId: 'conto' });
    await captured({ conto: 537 });
    const before = await open();
    change('dividends/coupon', { paymentDate: day('02-25') });
    change('expenses/row', { date: day('02-25') });
    const after = await open();
    expect(after.capture.sources).toMatchObject({ dividends: [], expenses: [] });
    expect(after.setup.measured.dividends).toHaveLength(1);
    expect(after.capture.captureKey).not.toBe(before.capture.captureKey);
  });

  it('a trade of a closed month moved into March leaves it out; one moved out of March counts in February only', async () => {
    await start();
    await trade('buy', '03-05', 'buy', 1, 100);
    await captured({ etf: [6, 100], conto: 400 });
    change('assetTransactions/buy', { date: day('02-25') });
    const page = await open();
    expect(page.capture.sources!.trades).toEqual([]);
    expect(page.setup.measured.trades.map((t) => t.id)).toEqual(['opening', 'buy']);
    change('assetTransactions/opening', { date: day('03-02') });
    expect((await open()).capture.reason).toBe('moved');
  });
});

describe('a pension fund in the base (P)', () => {
  beforeEach(() => {
    settings = { performanceIncludesPensionFunds: true, pensionReturnStartMonth: '2025-01' };
  });
  const start = async (positions: Parameters<typeof hold>[0]) => {
    hold(positions);
    await take('2025-01-31T18:00:00Z');
    await take(FEB_END);
    setClock('2025-03-10T09:00:00Z');
  };
  const captured = async (positions: Parameters<typeof hold>[0] = {}) => {
    hold(positions);
    await take(EVENING);
    setClock(NEXT_DAY);
  };

  it('A7 — a TFR of 100 recorded after the snapshot: 0%', async () => {
    await start({ fondo: 2000 });
    await captured();
    await contribution('tfr', 100);
    expectMarch(await open(), 0, 0);
  });

  it('A8 — a copied TFR deleted: F = 100, 0%, and nothing attributed to the fund', async () => {
    await start({ fondo: 2000 });
    await contribution('tfr', 100);
    await captured({ fondo: 2100 });
    drop('pensionContributions/tfr');
    const page = await open();
    expectMarch(page, 0, 100);
    // What the page draws beside a payload from the cache: the contributions of the copy, not the live list.
    const { base, measured } = page.setup;
    const attribution = attributePeriodReturn({
      snapshots: base.snapshots,
      cashFlows: page.metrics.cashFlows,
      excludedAssetIds: base.excludedAssetIds,
      pension: { fundIds: base.pensionFundIds, entryMonth: base.pensionEntryMonth, contributions: measured.contributions },
      assets: revived('assets'),
      dividendsByAsset: new Map(),
    });
    expect(attribution!.gain).toBeCloseTo(0, 6);
    expect(attribution!.rows).toEqual([]);
    expect(measured.contributions).toMatchObject([{ id: 'tfr', amount: 100 }]);
  });

  it('A21, A22 — a voluntary contribution of 400: from inside the base F = 0, from outside F = 400, both 0%', async () => {
    await start({ conto: 1000, fondo: 1000, casa: 5000 });
    await contribution('voluntary', 400, { source: 'voluntary', deductible: true, linkedExpenseId: 'transfer', sourceCashAssetId: 'conto' });
    await movement('transfer', '03-10', 400, { type: 'transfer', linkedCashAssetId: 'conto', transferCashAssetId: 'fondo' });
    await captured({ conto: 600, fondo: 1400 });
    expectMarch(await open(), 0, 0);
  });

  it('A22 — the same from an account outside the base: F = 400, 0%', async () => {
    await start({ fuori: 1000, fondo: 1000 });
    await contribution('voluntary', 400, { source: 'voluntary', deductible: true, linkedExpenseId: 'transfer', sourceCashAssetId: 'fuori' });
    await movement('transfer', '03-10', 400, { type: 'transfer', linkedCashAssetId: 'fuori', transferCashAssetId: 'fondo' });
    await captured({ fuori: 600, fondo: 1400 });
    expectMarch(await open(), 0, 400);
  });
});

describe('when the month is left out (§ 4.1, D-REN79)', () => {
  /** December 1000, January 1100, February 1210, March taken. */
  const threeMonths = async () => {
    for (const [value, iso] of [[1000, '2024-12-31T18:00:00Z'], [1100, '2025-01-31T18:00:00Z'], [1210, FEB_END], [5000, EVENING]] as const) {
      hold({ conto: value });
      await take(iso);
    }
    setClock(NEXT_DAY);
  };
  const row = { id: 'x', createTime: '2025-03-05T11:00:00.000000000Z', date: '2025-03-05T11:00:00.000Z', amount: 50, type: 'income' };
  const bought = { ...row, type: 'buy', assetId: 'etf', quantity: 1, pricePerUnit: 100, priceEur: 100 };
  const paidIn = { ...row, type: undefined, assetId: 'fondo', source: 'tfr' };

  it('a contribution counts by the month it moved the fund, whatever month it is accounted in', async () => {
    await threeMonths();
    editRows((rows) => rows.contributions.push({ ...paidIn, date: '2025-01-31T11:00:00.000Z', createdAt: '2025-03-05T11:00:00.000Z' }));
    expect((await open()).capture.state).toBe('ready');
  });

  it('B3 — no copy: +21% on the period, which ends on 28 February', async () => {
    await threeMonths();
    const withoutCopy = { ...fake.get(MARCH)! };
    delete withoutCopy.captureId;
    fake.set(MARCH, withoutCopy);
    const page = await open();
    expect(page.capture).toMatchObject({ state: 'withheld', reason: 'no-copy' });
    // 1.1² − 1 in two months, annualized 1.21⁶ − 1.
    expect(page.metrics.timeWeightedReturn).toBeCloseTo((1.21 ** 6 - 1) * 100, 6);
    expect(page.metrics).toMatchObject({ endNetWorth: 1210, numberOfMonths: 2 });
    expect(page.metrics.endDate.toISOString()).toBe('2025-02-28T22:59:59.999Z');
  });

  it('B5, C2 — a manual snapshot has no copy', async () => {
    await threeMonths();
    const body = { userId: UID, year: 2025, month: 3, totalNetWorth: 2000, liquidNetWorth: 2000, illiquidNetWorth: 0, byAssetClass: { cash: 2000 }, replace: true };
    const response = await manualRoute(new NextRequest('http://localhost/api/portfolio/snapshot/manual', { method: 'POST', headers: bearer(UID), body: JSON.stringify(body) }));
    if (response.status !== 200) throw new Error(JSON.stringify(await response.json()));
    expect((await open()).capture).toMatchObject({ state: 'withheld', reason: 'no-copy' });
  });

  it.each<[string, string, () => void]>([
    ['another capture (B15)', 'mismatch', () => editCopy({ captureId: 'other' })],
    ['no copy at all', 'mismatch', () => drop(COPY)],
    ['a copy of another month', 'mismatch', () => editCopy({ month: 2 })],
    ['a snapshot of another month', 'mismatch', () => fake.set(MARCH, { ...fake.get(MARCH)!, month: 4 })],
    ['a snapshot of another year', 'mismatch', () => fake.set(MARCH, { ...fake.get(MARCH)!, year: 2024 })],
    ['a snapshot of another account', 'mismatch', () => fake.set(MARCH, { ...fake.get(MARCH)!, userId: 'other' })],
    ['a pair read in another month', 'mismatch', () => {
      const capturedAt = Timestamp.fromDate(new Date('2025-02-27T18:00:00Z'));
      editCopy({ capturedAt, captureDay: '2025-02-27' });
      fake.set(MARCH, { ...fake.get(MARCH)!, updatedAt: capturedAt });
    }],
    ['a copy of another account', 'mismatch', () => editCopy({ userId: 'other' })],
    ['a day that is not the reading\'s', 'mismatch', () => editCopy({ captureDay: '2025-03-09' })],
    ['a snapshot rewritten by something else', 'mismatch', () => fake.set(MARCH, { ...fake.get(MARCH)!, updatedAt: Timestamp.now() })],
    ['too many rows (C3)', 'oversize', () => editCopy({ oversize: true, rows: '' })],
    ['a version this app does not know (C17)', 'unreadable', () => editCopy({ schemaVersion: 2 })],
    ['a broken text (C17)', 'unreadable', () => editCopy({ rows: '{"expenses":[' })],
    ['a missing list', 'unreadable', () => editRows((rows) => delete (rows as Record<string, unknown>).trades)],
    ['a date that is not one', 'unreadable', () => editRows((rows) => rows.expenses.push({ ...row, date: 'ieri' }))],
    ['a day that does not exist', 'unreadable', () => editRows((rows) => rows.expenses.push({ ...row, date: '2025-02-30T11:00:00.000Z' }))],
    ['an expense of another month', 'unreadable', () => editRows((rows) => rows.expenses.push({ ...row, date: '2025-02-25T11:00:00.000Z' }))],
    ['a trade of another month', 'unreadable', () => editRows((rows) => rows.trades.push({ ...bought, date: '2025-04-02T11:00:00.000Z' }))],
    ['a dividend of another month', 'unreadable', () => editRows((rows) => rows.dividends.push({ id: 'x', createTime: row.createTime, assetId: 'etf', netAmount: 37, paymentDate: '2025-02-25T11:00:00.000Z' }))],
    ['a contribution that moved the fund in another month', 'unreadable', () => editRows((rows) => rows.contributions.push({ ...paidIn, createdAt: '2025-02-25T11:00:00.000Z' }))],
    ['a trade without its price in euro', 'unreadable', () => editRows((rows) => rows.trades.push({ ...bought, priceEur: undefined }))],
    ['a trade of no instrument', 'unreadable', () => editRows((rows) => rows.trades.push({ ...bought, assetId: undefined }))],
    ['a movement of no kind', 'unreadable', () => editRows((rows) => rows.expenses.push({ ...row, type: undefined }))],
    ['a figure that is not one', 'unreadable', () => editRows((rows) => rows.expenses.push({ ...row, amount: '50' }))],
    ['the same id twice', 'unreadable', () => editRows((rows) => rows.expenses.push(row, row))],
    ['a trade after the day of the snapshot', 'future-trade', () => editRows((rows) => rows.trades.push({ ...bought, date: '2025-03-12T11:00:00.000Z' }))],
  ])('%s: %s, and the closed months stand', async (_label, reason, breakIt) => {
    await threeMonths();
    const ready = await open();
    expect(ready.capture.state).toBe('ready');
    breakIt();
    const page = await open();
    expect(page.capture).toMatchObject({ state: 'withheld', reason });
    expect(page.capture).not.toHaveProperty('sources');
    expect(page.capture.captureKey).not.toBe(ready.capture.captureKey);
    expect(page.setup.withheld).toEqual({ year: 2025, month: 3, reason });
    expect(page.metrics).toMatchObject({ endNetWorth: 1210, endMonth: { year: 2025, month: 2 } });
  });

  it('B6, B16 — one valuation left: insufficient data, no error', async () => {
    hold({ conto: 1000 });
    await take('2025-01-31T18:00:00Z');
    await take(EVENING);
    setClock(NEXT_DAY);
    drop(COPY);
    for (const period of ['ALL', 'YTD'] as const) expect((await open(period)).metrics.hasInsufficientData).toBe(true);
    // The first evening with its copy brings the month back.
    await take('2025-03-11T18:00:00Z');
    expect((await open()).metrics).toMatchObject({ hasInsufficientData: false, endMonth: { year: 2025, month: 3 } });
  });
});
