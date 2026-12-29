/**
 * REN12a on a real Firestore (doc/rendimenti-review/ren12a.md § 5): what Rendimenti shows at the next opening
 * after a row was corrected, moved or deleted — also when the totals were not rebuilt, the device's clock is behind, or
 * the write lands in the middle of the read.
 *
 * Everything but the browser is the app's: the route in process, its read-only transaction, the client
 * reader and wire, `performance-cache` through the client SDK and the rules, the query options with their
 * keys. `open` is what the page does when it mounts.
 *
 * All rows are in closed months, prices still. A month returns (end − start − flows) / (start + flows / 2). Figures invented.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RulesTestContext, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { Timestamp, type Transaction } from 'firebase-admin/firestore';
import { QueryClient } from '@tanstack/react-query';
import type { PerformanceInputs } from '@/lib/services/performanceService';
import type { MonthlySnapshot } from '@/types/assets';
import type { PerformanceData, PerformanceMetrics } from '@/types/performance';

const enabled = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const OWNER = 'ren12a-owner';
const HOUR = 3_600_000;

const { client, route, rebuild } = vi.hoisted(() => ({
  client: { db: undefined as ReturnType<RulesTestContext['firestore']> | undefined },
  /** What happens around the browser's call for the rows. */
  route: { before: null as null | (() => Promise<void>), after: null as null | (() => Promise<void>), flows: 0 },
  rebuild: { fails: false },
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase/config', () => ({ get db() { return client.db; }, auth: { currentUser: null } }));
vi.mock('@/lib/server/apiAuth', () => ({
  requireFirebaseAuth: async () => ({ uid: OWNER }),
  assertCanAccessAccount: async () => undefined,
  getApiAuthErrorResponse: () => null,
}));
vi.mock('@/lib/services/performanceYieldsService', () => ({ fetchPerformanceYields: async () => ({}) }));
vi.mock('@/lib/utils/authFetch', () => ({
  authenticatedFetch: async (url: string, init: { body: string }) => {
    const { answerPerformanceExpenses } = await import('./helpers/performanceExpensesRoute');
    if (!init.body.includes('"flows"')) return answerPerformanceExpenses(url, init);
    route.flows += 1;
    const [before, after] = [route.before, route.after];
    route.before = route.after = null;
    await before?.();
    const response = await answerPerformanceExpenses(url, init);
    await after?.();
    return response;
  },
}));

const snapshots = (...values: [year: number, month: number, total: number][]) =>
  values.map(([year, month, totalNetWorth]) => ({ year, month, totalNetWorth })) as MonthlySnapshot[];
const inputsOf = (history: MonthlySnapshot[]): PerformanceInputs => ({ snapshots: history, settings: null, assets: [], contributions: [], trades: [], dividends: [] });
/** December 1000, January 1300. */
const ONE_MONTH = inputsOf(snapshots([2024, 12, 1000], [2025, 1, 1300]));
/** December 1000, January 1100, February 1200. */
const TWO_MONTHS = inputsOf(snapshots([2024, 12, 1000], [2025, 1, 1100], [2025, 2, 1200]));
const JAN = { year: 2025, month: 1 };
const FEB = { year: 2025, month: 2 };

let env: RulesTestEnvironment;
let admin: typeof import('@/lib/firebase/admin').adminDb;
let app: typeof import('@/lib/query/performanceQueries') & typeof import('@/lib/services/performanceService') & typeof import('@/lib/server/expenseTotals') & typeof import('@/lib/query/queryKeys');
let browser: QueryClient;

const ago = (hours: number) => new Date(Date.now() - hours * HOUR);
const expense = (id: string) => admin.collection('expenses').doc(`${OWNER}-${id}`);

/** Create or correct a row; `stamped` is the DEVICE's clock. */
async function write(id: string, month: { year: number; month: number }, amount: number, stamped = new Date()) {
  const date = Timestamp.fromDate(new Date(Date.UTC(month.year, month.month - 1, 15, 12)));
  await expense(id).set({
    userId: OWNER, date, createdAt: date, updatedAt: Timestamp.fromDate(stamped), amount, currency: 'EUR',
    type: 'income', categoryId: 'income', categoryName: 'Test',
  });
}
/** The rebuild a writer asks after its write; `rebuild.fails` = the route answered 500 and nothing was rebuilt. */
async function totals(...months: { year: number; month: number }[]) {
  if (!rebuild.fails) await app.rebuildExpenseTotals(OWNER, months);
}
const checkedAt = (when: Date) => admin.collection('expense-totals-meta').doc(OWNER).set({ userId: OWNER, lastVerifiedAt: Timestamp.fromDate(when) });

/** The state after a night: these rows, old, their totals built, the check run an hour ago. */
async function settled(rows: [id: string, month: { year: number; month: number }, amount: number][], lastCheck = ago(1)) {
  // An untouched row keeps the account from being empty whatever a case deletes: a transfer, no return reads it.
  await write('still', { year: 2024, month: 3 }, 10, ago(999));
  await expense('still').update({ type: 'transfer' });
  for (const [id, month, amount] of rows) await write(id, month, amount, ago(999));
  await app.rebuildAllExpenseTotals(OWNER);
  await checkedAt(lastCheck);
}

async function follow<T>(inBrowser: QueryClient, inputs: PerformanceInputs, read: (setup: ReturnType<typeof app.resolvePerformanceSetup>, reading: NonNullable<ReturnType<typeof app.resolveExpenseReading>>) => Promise<T>) {
  const asked = app.performanceReadingQueryOptions(OWNER);
  await inBrowser.fetchQuery(asked).catch(() => undefined);
  for (let hop = 0; hop < 5; hop++) {
    try {
      const reading = app.resolveExpenseReading(inBrowser.getQueryState(asked.queryKey), new Date())!;
      return await read(app.resolvePerformanceSetup(inputs, reading.capture), reading);
    } catch (error) {
      if (!(error instanceof app.ExpensesMovedError)) throw error;
    }
  }
  throw new Error('The page never settled');
}
/** Open Rendimenti: the fingerprint, the metrics under it, and wherever a changed row sends the page. */
const open = (inputs: PerformanceInputs, inBrowser = browser) =>
  follow(inBrowser, inputs, (setup, reading) => inBrowser.fetchQuery({ ...app.performanceDataQueryOptions(OWNER, inputs, setup, reading), staleTime: Infinity }));
const openRange = (inputs: PerformanceInputs, range: Parameters<typeof app.performanceRangeQueryOptions>[3]) =>
  follow(browser, inputs, (setup, reading) => browser.fetchQuery({ ...app.performanceRangeQueryOptions(OWNER, setup, reading, range), staleTime: Infinity }));

/** The compounded return of the window: the app annualizes it, and one month at 30% would read 2230%. */
function compounded({ timeWeightedReturn, numberOfMonths }: Pick<PerformanceMetrics, 'timeWeightedReturn' | 'numberOfMonths'>): number {
  if (timeWeightedReturn === null) throw new Error('No return measured');
  return ((1 + timeWeightedReturn / 100) ** (numberOfMonths / 12) - 1) * 100;
}
const twr = (data: PerformanceData) => compounded(data.allTime);
const cacheDoc = async () => (await admin.collection('performance-cache').doc(OWNER).get()).data() as { cacheKey: string; data: { allTime: PerformanceMetrics } } | undefined;
const readingNow = async () => (await import('@/lib/services/performanceReadingClient')).fetchPerformanceReading(OWNER);
const fingerprintNow = async () => (await readingNow()).fingerprint;

/** Every payload kept for these inputs under one fingerprint, in the browser and in Firestore. */
async function keptUnder(fingerprint: string | null, inputs: PerformanceInputs): Promise<number[]> {
  const key = app.resolvePerformanceSetup(inputs, (await readingNow()).capture).cacheKeyFor(fingerprint);
  // `writePerformanceCache` is fire-and-forget: let it land before looking.
  await new Promise((resolve) => setTimeout(resolve, 300));
  const stored = await cacheDoc();
  const inMemory = browser.getQueryData<PerformanceData>(app.queryKeys.performance.data(OWNER, key));
  return [...(inMemory ? [twr(inMemory)] : []), ...(stored?.cacheKey === key ? [compounded(stored.data.allTime)] : [])];
}

/**
 * Run `during` INSIDE the transaction that reads the rows: after its fingerprint (the check, the changed
 * rows, the count), before its first read of the rows.
 */
function interleave(during: () => Promise<void>) {
  const run = admin.runTransaction.bind(admin);
  vi.spyOn(admin, 'runTransaction').mockImplementationOnce(((body: (tx: Transaction) => Promise<unknown>, options: { readOnly: true }) =>
    run(async (tx) => {
      let reads = 0;
      let landed: Promise<void> | null = null;
      const get = tx.get.bind(tx) as (target: unknown) => Promise<unknown>;
      return body(new Proxy(tx, {
        get: (target, name) => {
          if (name !== 'get') return Reflect.get(target, name).bind(target);
          return async (query: unknown) => {
            if (++reads > 3) await (landed ??= during());
            return get(query);
          };
        },
      }));
    }, options)) as unknown as typeof admin.runTransaction);
}

describe.skipIf(!enabled)('REN12a: figures of the rows as they are', () => {
  beforeAll(async () => {
    const { initializeTestEnvironment } = await import('@firebase/rules-unit-testing');
    env = await initializeTestEnvironment({ projectId: process.env.GCLOUD_PROJECT || 'demo-net-worth' });
    client.db = env.authenticatedContext(OWNER).firestore();
    admin = (await import('@/lib/firebase/admin')).adminDb;
    app = {
      ...(await import('@/lib/query/performanceQueries')), ...(await import('@/lib/services/performanceService')),
      ...(await import('@/lib/server/expenseTotals')), ...(await import('@/lib/query/queryKeys')),
    };
    await admin.collection('allowed-users').doc(OWNER).set({ allowedAt: Timestamp.now() });
  });

  const wipe = async () => {
    for (const name of ['expenses', 'expense-totals']) {
      const mine = await admin.collection(name).where('userId', '==', OWNER).get();
      await Promise.all(mine.docs.map((doc) => doc.ref.delete()));
    }
    await Promise.all(['expense-totals-meta', 'performance-cache'].map((name) => admin.collection(name).doc(OWNER).delete()));
  };
  beforeEach(async () => {
    vi.restoreAllMocks();
    Object.assign(route, { before: null, after: null, flows: 0 });
    rebuild.fails = false;
    browser = new QueryClient();
    await wipe();
  });
  afterAll(async () => {
    if (!admin) return;
    await wipe();
    await admin.collection('allowed-users').doc(OWNER).delete();
    await env.cleanup();
    await admin.terminate();
  });

  it('REN12.1, 12.1b, deletion — correct a row and delete it: 9.09%, 0%, 30%, without «Aggiorna»', async () => {
    await settled([['a', JAN, 200]]);
    // (1300 − 1000 − 200) / (1000 + 100) = 100 / 1100
    expect(twr(await open(ONE_MONTH))).toBeCloseTo(9.0909, 3);

    await write('a', JAN, 300);
    await totals(JAN);
    // (1300 − 1000 − 300) / 1150 = 0
    expect(twr(await open(ONE_MONTH))).toBeCloseTo(0, 6);

    await expense('a').delete();
    await totals(JAN);
    // 300 / 1000
    expect(twr(await open(ONE_MONTH))).toBeCloseTo(30, 6);
  });

  it('A8 — a second opening, and another device, take the stored payload and read no rows', async () => {
    await settled([['a', JAN, 200]]);
    await open(ONE_MONTH);
    await vi.waitFor(async () => expect(await cacheDoc()).toBeDefined(), { timeout: 5000 });
    expect(route.flows).toBe(1);
    await open(ONE_MONTH);
    expect(twr(await open(ONE_MONTH, new QueryClient()))).toBeCloseTo(9.0909, 3);
    expect(route.flows).toBe(1);
  });

  it.each([false, true])('A1, A1b, A3 — move an income from January to February (rebuild failed: %s): 9.09%, then 10%', async (failed) => {
    await settled([['a', JAN, 100]]);
    // Jan 0 / 1050 = 0; Feb 100 / 1100 = 9.09%
    expect(twr(await open(TWO_MONTHS))).toBeCloseTo(9.0909, 3);
    rebuild.fails = failed;
    await write('a', FEB, 100);
    await totals(JAN, FEB);
    // Jan 100 / 1000 = 10%; Feb 0 / 1150 = 0
    expect(twr(await open(TWO_MONTHS))).toBeCloseTo(10, 6);
  });

  it('A2 — the rebuild failed after the correction: the totals say 200, the page 0%', async () => {
    await settled([['a', JAN, 200]]);
    await open(ONE_MONTH);
    rebuild.fails = true;
    await write('a', JAN, 300);
    await totals(JAN);
    const year = (await admin.collection('expense-totals').doc(`${OWNER}_2025`).get()).data()!;
    expect(year.months['01'].amountSum).toBe(200); // the anchor: the total IS wrong
    expect(twr(await open(ONE_MONTH))).toBeCloseTo(0, 6);
  });

  it('A4 — corrected between the fingerprint and the rows: 0% under the new key, 9.09% under neither', async () => {
    await settled([['a', JAN, 200]]);
    const before = await fingerprintNow();
    route.before = async () => { await write('a', JAN, 300); await totals(JAN); };
    expect(twr(await open(ONE_MONTH))).toBeCloseTo(0, 6);
    const after = await fingerprintNow();
    expect(after).not.toBe(before);
    expect(await keptUnder(before, ONE_MONTH)).toEqual([]);
    const kept = await keptUnder(after, ONE_MONTH);
    expect(kept).toHaveLength(2); // the browser's and Firestore's
    for (const value of kept) expect(value).toBeCloseTo(0, 6);
  });

  it.each([false, true])('A4b, A4c — a 300 row lives only while the rows are read (in the totals: %s): 30% after it', async (inTotals) => {
    await settled([]);
    const clean = await fingerprintNow();
    let withRow: string | null = null;
    route.before = async () => { await write('a', JAN, 300); if (inTotals) await totals(JAN); withRow = await fingerprintNow(); };
    route.after = async () => { await expense('a').delete(); }; // its rebuild fails: in A4c the total keeps 300
    await open(ONE_MONTH);

    // 0% was a true figure of the instant with the row, and is kept there only.
    expect(withRow).not.toBe(clean);
    for (const value of await keptUnder(withRow, ONE_MONTH)) expect(value).toBeCloseTo(0, 6);
    expect((await keptUnder(withRow, ONE_MONTH)).length).toBeGreaterThan(0);
    expect(await keptUnder(clean, ONE_MONTH)).toEqual([]);
    // 300 / 1000
    expect(twr(await open(ONE_MONTH))).toBeCloseTo(30, 6);
    expect(await fingerprintNow()).toBe(clean);
  });

  /*
   * R1 (Codex). The key was asked WITHOUT A and B. Income A (300) is created, its month rebuilt, and deleted; then
   * income B (100) is created before the read ends and deleted after it. A check that re-reads the count
   * at the end sees the same number of rows with B as it saw with A, and would file A's 0% under a key
   * where neither exists. Here the key and the rows are one instant.
   */
  it('A4d — A is in the rows read; deleted and replaced by B inside the read: the key without A and B gives 30%, never 0%', async () => {
    await settled([]);
    const clean = await fingerprintNow();
    let withA: string | null = null;
    let landed = false;
    route.before = async () => {
      await write('a', JAN, 300);
      await totals(JAN);
      withA = await fingerprintNow();
      interleave(async () => {
        landed = true;
        await expense('a').delete();
        await write('b', JAN, 100);
      });
    };
    route.after = async () => { await expense('b').delete(); };
    await open(ONE_MONTH);

    expect(landed).toBe(true); // the anchor: the writes did land inside the transaction
    // The instant with A: (1300 − 1000 − 300) / 1150 = 0, under the key with A.
    const kept = await keptUnder(withA, ONE_MONTH);
    expect(kept.length).toBeGreaterThan(0);
    for (const value of kept) expect(value).toBeCloseTo(0, 6);
    expect(await keptUnder(clean, ONE_MONTH)).toEqual([]);

    expect(await fingerprintNow()).toBe(clean);
    // Without A and B: 300 / 1000, though January's total still counts A (nobody rebuilt it).
    expect(twr(await open(ONE_MONTH))).toBeCloseTo(30, 6);
    for (const value of await keptUnder(clean, ONE_MONTH)) expect(value).toBeCloseTo(30, 6);
  });

  it('A4d — A created, rebuilt and deleted, B created, all inside the read: the rows are those of the key, 30%', async () => {
    await settled([]);
    const clean = await fingerprintNow();
    let landed = false;
    route.before = async () =>
      interleave(async () => {
        landed = true;
        await write('a', JAN, 300);
        await totals(JAN);
        await expense('a').delete();
        await write('b', JAN, 100);
      });
    route.after = async () => { await expense('b').delete(); };
    // The read began before A: it sees neither A nor B, nor the total rebuilt with A.
    expect(twr(await open(ONE_MONTH))).toBeCloseTo(30, 6);
    expect(landed).toBe(true);
    const kept = await keptUnder(clean, ONE_MONTH);
    expect(kept).toHaveLength(2);
    for (const value of kept) expect(value).toBeCloseTo(30, 6);
    expect(twr(await open(ONE_MONTH))).toBeCloseTo(30, 6);
  });

  it('A6 — the custom range follows the correction: 9.09%, then 0%', async () => {
    await settled([['a', JAN, 200]]);
    const range = { start: JAN, end: JAN };
    expect(compounded(await openRange(ONE_MONTH, range))).toBeCloseTo(9.0909, 3);
    await write('a', JAN, 300);
    await totals(JAN);
    expect(compounded(await openRange(ONE_MONTH, range))).toBeCloseTo(0, 6);
  });

  it.each([
    // Checked 13 h ago, corrected now by a device two hours behind.
    ['A7', 13, 2],
    // Checked 50 minutes ago, the correction stamped 70 minutes before the check: inside the 24 h margin.
    ['A7b', 50 / 60, 2],
  ])('%s — a slow clock and a failed rebuild: 0, not the 9.09 of the total (checked %d h ago, stamped %d h ago)', async (_name, checkedHoursAgo, stampedHoursAgo) => {
    await settled([['a', JAN, 200]], ago(checkedHoursAgo));
    expect(twr(await open(ONE_MONTH))).toBeCloseTo(9.0909, 3);
    rebuild.fails = true;
    await write('a', JAN, 300, ago(stampedHoursAgo));
    await totals(JAN);
    expect(twr(await open(ONE_MONTH))).toBeCloseTo(0, 6);
  });

  it('A7c — a deletion and a creation that compensate, stamped two hours early, both rebuilds failed: 10%, not 9.09%', async () => {
    await settled([['a', JAN, 100]]);
    expect(twr(await open(TWO_MONTHS))).toBeCloseTo(9.0909, 3);
    rebuild.fails = true;
    await expense('a').delete();
    await write('b', FEB, 100, ago(2));
    await totals(JAN, FEB);
    // The year still counts one row and 100 €. Jan 100 / 1000 = 10%; Feb 0 / 1150 = 0
    expect(twr(await open(TWO_MONTHS))).toBeCloseTo(10, 6);
  });

  it('an account never checked: right figures, stored nowhere, and right again after an edit', async () => {
    await settled([['a', JAN, 200]]);
    await admin.collection('expense-totals-meta').doc(OWNER).delete();
    expect(twr(await open(ONE_MONTH))).toBeCloseTo(9.0909, 3);
    await write('a', JAN, 300);
    expect(twr(await open(ONE_MONTH))).toBeCloseTo(0, 6);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(await cacheDoc()).toBeUndefined();
  });
}, 60_000);
