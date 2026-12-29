/**
 * What Rendimenti may draw together (doc/rendimenti-review/ren15b.md § 4.2 rule 6, §§ 5–6; Codex's review of PR 421,
 * D3, B1, B2): the lists of the closed months are never older than the running month they stand beside, and a view
 * holds the yields of its own windows. Real queries, real service, no browser: the options are what the hook mounts.
 *
 * A page is open since 11:00 with its four lists; another session, or the evening snapshot, changes what they say.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dehydrate, hydrate, QueryClient } from '@tanstack/react-query';

const { fetchReading } = vi.hoisted(() => ({ fetchReading: vi.fn() }));
vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));
vi.mock('@/lib/services/performanceReadingClient', () => ({ fetchPerformanceReading: fetchReading, readPerformanceFlows: vi.fn() }));
vi.mock('@/lib/services/performanceYieldsService', () => ({ fetchPerformanceYields: vi.fn() }));

import {
  canStay,
  isAligned,
  measureView,
  performanceAlignmentQueryOptions,
  performanceRangeQueryOptions,
  performanceReadingQueryOptions,
  resolveExpenseReading,
  type ExpenseReading,
  type PerformanceView,
} from '@/lib/query/performanceQueries';
import { readPerformanceFlows } from '@/lib/services/performanceReadingClient';
import { calculatePerformanceForPeriod, resolvePerformanceSetup, type PerformanceInputs, type PerformanceSetup } from '@/lib/services/performanceService';
import { datedRead } from '@/lib/query/listReads';
import type { KnownReading } from '@/lib/query/readingOrder';
import { queryKeys } from '@/lib/query/queryKeys';
import { sumDividendsByAsset } from '@/lib/utils/performanceAttribution';
import { unreachableCapture, type RunningMonthCapture } from '@/lib/utils/runningMonth';
import type { PerformanceYields } from '@/lib/utils/dividendYield';
import type { PerformanceData, PerformanceMetrics } from '@/types/performance';

const OWNER = 'u1';
const at = (iso: string) => vi.setSystemTime(new Date(iso));
const snap = (month: number, value: number) => ({
  userId: OWNER, year: 2025, month, totalNetWorth: value, liquidNetWorth: value, illiquidNetWorth: 0, byAssetClass: {}, byAsset: [], assetAllocation: {},
  createdAt: new Date(Date.UTC(2025, month - 1, 28, 18)),
});
const coupon = (iso: string) => ({ assetId: 'etf', paymentDate: new Date(iso), grossAmount: 50, taxAmount: 13, netAmount: 37, currency: 'EUR' });
const ready = (captureKey: string, value: number, dividends: unknown[]): RunningMonthCapture => ({
  year: 2025, month: 3, state: 'ready', captureKey, captureDay: '2025-03-10', snapshot: JSON.parse(JSON.stringify(snap(3, value))),
  sources: { expenses: [], trades: [], dividends: JSON.parse(JSON.stringify(dividends)), contributions: [] },
});

/** What the database holds, and how many times each list was read from it. */
let stored: { snapshots: unknown[]; trades: unknown[]; dividends: unknown[]; contributions: unknown[] };
let reads: string[];
/** The answer of a list, already read from the database, kept on its way until this resolves. */
let held: Partial<Record<keyof typeof stored, Promise<void>>>;
let client: QueryClient;
const list = (name: keyof typeof stored, queryKey: readonly unknown[]) => ({ queryKey, queryFn: datedRead(async () => {
  reads.push(name);
  const answer = [...stored[name]];
  await held[name];
  return answer;
}) });
const LISTS = [
  list('snapshots', queryKeys.snapshots.all(OWNER)),
  list('trades', queryKeys.assetTransactions.all(OWNER)),
  list('dividends', queryKeys.dividendReceipts.all(OWNER)),
  list('contributions', queryKeys.pensionContributions.all(OWNER)),
];

/** The reading asked now, as the hook receives it; `capture` null = the route is down. */
async function read(capture: RunningMonthCapture | null): Promise<ExpenseReading> {
  if (capture) fetchReading.mockResolvedValueOnce({ fingerprint: 'fp', capture });
  else fetchReading.mockRejectedValueOnce(new Error('down'));
  const options = performanceReadingQueryOptions(OWNER, new Date());
  await client.invalidateQueries({ queryKey: options.queryKey, refetchType: 'none' });
  await client.fetchQuery(options).catch(() => undefined);
  return resolveExpenseReading(client.getQueryState(options.queryKey), new Date())!;
}
const states = () => LISTS.map(({ queryKey }) => ({ queryKey, ...client.getQueryState(queryKey)! }));
/** What the hook does before it measures: the lists that are behind are read again. */
async function align(reading: ExpenseReading): Promise<PerformanceSetup> {
  if (!isAligned(client, reading, states())) await client.fetchQuery(performanceAlignmentQueryOptions(OWNER, reading, LISTS));
  return setupOf(reading);
}
function setupOf(reading: ExpenseReading): PerformanceSetup {
  const [snapshots, trades, dividends, contributions] = states().map((state) => state.data);
  return resolvePerformanceSetup({ snapshots, trades, dividends, contributions, assets: [], settings: { riskFreeRate: 0 } } as unknown as PerformanceInputs, reading.capture, new Date());
}
const measure = ({ base, returnFlows, captureDay, now }: PerformanceSetup) =>
  calculatePerformanceForPeriod(OWNER, base.snapshots, 'ALL', 0, undefined, undefined, [], undefined, base.pensionFlows, base.portfolioFlows, returnFlows, now, captureDay);
const attributed = (setup: PerformanceSetup) => sumDividendsByAsset(setup.measured.dividends, new Date('2025-02-01'), new Date('2025-03-31')).get('etf');

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  client = new QueryClient();
  reads = [];
  held = {};
  fetchReading.mockReset();
  stored = { snapshots: [snap(1, 1000), snap(2, 1000), snap(3, 1000)], trades: [], dividends: [], contributions: [] };
});
afterEach(() => {
  client.clear();
  vi.useRealTimers();
});
/** The page as it was opened: the reading and the four lists. */
async function openPage(capture: RunningMonthCapture): Promise<ExpenseReading> {
  const reading = await read(capture);
  await Promise.all(LISTS.map((options) => client.fetchQuery(options)));
  expect(isAligned(client, reading, states())).toBe(true);
  reads = [];
  return reading;
}

describe('the lists of the closed months follow the running month (D3, B1)', () => {
  it('B17 — open across the midnight of the 31st: March closes on the evening\'s 1500, not on the 1010 of before: +50%, never +1%', async () => {
    stored.snapshots = [snap(2, 1000), snap(3, 1010)];
    at('2025-03-31T11:00:00Z');
    await openPage(ready('march', 1010, []));
    stored.snapshots = [snap(2, 1000), snap(3, 1500)];
    at('2025-03-31T22:00:30Z');
    const april = await read({ year: 2025, month: 4, state: 'none', captureKey: 'april' });

    expect(isAligned(client, april, states())).toBe(false);
    expect((await measure(setupOf(april))).roi).toBeCloseTo(1, 6);
    expect((await measure(await align(april))).roi).toBeCloseTo(50, 6);
  });

  it('a dividend of February moved to 5 March and recaptured by another session counts once: 50, never 100', async () => {
    stored.dividends = [coupon('2025-02-20T11:00:00Z')];
    at('2025-03-10T19:00:00Z');
    expect(attributed(await align(await openPage(ready('k1', 1000, []))))).toBe(50);
    stored.dividends = [coupon('2025-03-05T11:00:00Z')];
    at('2025-03-10T19:02:00Z');
    const recaptured = await read(ready('k2', 1000, [{ id: 'coupon', ...coupon('2025-03-05T11:00:00Z') }]));

    expect(attributed(setupOf(recaptured))).toBe(100);
    expect(attributed(await align(recaptured))).toBe(50);
    expect([...reads].sort()).toEqual(['contributions', 'dividends', 'snapshots', 'trades']);
  });

  it('the way back, a copied one moved to February, is not lost: 50, never nothing; and again when it returns', async () => {
    const inMarch = [{ id: 'coupon', ...coupon('2025-03-05T11:00:00Z') }];
    stored.dividends = [coupon('2025-03-05T11:00:00Z')];
    at('2025-03-10T19:00:00Z');
    await openPage(ready('k1', 1000, inMarch));
    stored.dividends = [coupon('2025-02-20T11:00:00Z')];
    at('2025-03-10T19:02:00Z');
    const moved = await read(ready('k1-less-coupon', 1000, []));
    expect(attributed(setupOf(moved))).toBeUndefined();
    expect(attributed(await align(moved))).toBe(50);

    // The same running month as the first one, by its name: the lists have to follow it all the same.
    stored.dividends = [coupon('2025-03-05T11:00:00Z')];
    at('2025-03-10T19:04:00Z');
    const back = await read(ready('k1', 1000, inMarch));
    expect(attributed(setupOf(back))).toBe(100);
    expect(attributed(await align(back))).toBe(50);
  });

  const inMarch = [{ id: 'coupon', ...coupon('2025-03-05T11:00:00Z') }];
  const FEBRUARY = coupon('2025-02-20T11:00:00Z');
  const MARCH = coupon('2025-03-05T11:00:00Z');

  /** The reading of the day asked now, its answer kept on its way. */
  function startReading(capture: RunningMonthCapture) {
    let answer = () => {};
    fetchReading.mockReturnValueOnce(new Promise((resolve) => { answer = () => resolve({ fingerprint: 'fp', capture }); }));
    const reading = client.fetchQuery(performanceReadingQueryOptions(OWNER, new Date()));
    return async () => { answer(); await reading; };
  }

  it('R3 — yesterday\'s reading answered after today\'s does not vouch for lists of another running month: 50, never 100', async () => {
    stored.dividends = [MARCH];
    at('2025-03-10T19:00:00Z');
    await openPage(ready('A', 1000, inMarch));
    at('2025-03-10T22:59:52Z');
    const answerOfThe10th = startReading(ready('A', 1000, inMarch));
    stored.dividends = [FEBRUARY];
    at('2025-03-10T23:00:05Z');
    expect(attributed(await align(await read(ready('B', 1000, []))))).toBe(50);
    at('2025-03-10T23:00:10Z');
    await answerOfThe10th();

    reads = [];
    stored.dividends = [MARCH];
    at('2025-03-10T23:01:00Z');
    const back = await read(ready('A', 1000, inMarch));
    expect(attributed(setupOf(back))).toBe(100);
    expect(attributed(await align(back))).toBe(50);
    expect([...reads].sort()).toEqual(['contributions', 'dividends', 'snapshots', 'trades']);
  });

  it('R3 — the same with the clock set back over midnight, so that the 10th is asked after the 11th', async () => {
    stored.dividends = [MARCH];
    at('2025-03-10T23:00:30Z');
    await openPage(ready('A', 1000, inMarch));
    stored.dividends = [FEBRUARY];
    at('2025-03-10T22:59:45Z');
    expect(attributed(await align(await read(ready('B', 1000, []))))).toBe(50);
    stored.dividends = [MARCH];
    at('2025-03-10T23:00:20Z');
    expect(attributed(await align(await read(ready('A', 1000, inMarch))))).toBe(50);
  });

  it('R3 — with yesterday\'s reading still out nothing is inherited: it may be the one that saw the change', async () => {
    stored.dividends = [MARCH];
    at('2025-03-10T19:00:00Z');
    await openPage(ready('A', 1000, inMarch));
    stored.dividends = [FEBRUARY];
    at('2025-03-10T22:59:52Z');
    const answerOfThe10th = startReading(ready('B', 1000, []));
    await client.fetchQuery({ ...LISTS[2], staleTime: 0 });
    stored.dividends = [MARCH];
    at('2025-03-10T23:00:05Z');
    const today = await read(ready('A', 1000, inMarch));
    expect(attributed(setupOf(today))).toBe(100);
    expect(attributed(await align(today))).toBe(50);
    await answerOfThe10th();

    // The late answer says that the month had changed: once more, then never again.
    at('2025-03-10T23:02:00Z');
    await align(await read(ready('A', 1000, inMarch)));
    reads = [];
    at('2025-03-10T23:03:00Z');
    await align(await read(ready('A', 1000, inMarch)));
    expect(reads).toEqual([]);
  });

  /** The app closed and opened again: another client, with what the disk kept of the first. */
  function restart() {
    const kept = structuredClone(dehydrate(client, { shouldDehydrateQuery: ({ state }) => state.status === 'success' }));
    client.clear();
    client = new QueryClient();
    hydrate(client, kept);
  }

  it('R3a — the app reopened with the clock set back: what was restored is older than what is asked now', async () => {
    stored.dividends = [MARCH];
    at('2025-03-10T22:58:00Z');
    await openPage(ready('A', 1000, inMarch));
    at('2025-03-10T23:00:30Z');
    await align(await read(ready('A', 1000, inMarch)));
    stored.dividends = [FEBRUARY];
    at('2025-03-10T22:59:30Z');
    restart();
    expect(attributed(await align(await read(ready('B', 1000, []))))).toBe(50);
    stored.dividends = [MARCH];
    at('2025-03-10T23:00:40Z');
    expect(attributed(await align(await read(ready('A', 1000, inMarch))))).toBe(50);
  });

  it('R3a — nor do lists of a clock that ran ahead vouch for a month read after it was put right, two openings later', async () => {
    stored.dividends = [MARCH];
    at('2025-03-10T19:10:00Z');
    await openPage(ready('A', 1000, inMarch));
    stored.dividends = [FEBRUARY];
    at('2025-03-10T19:01:00Z');
    restart();
    const changed = await read(ready('B', 1000, []));
    expect(isAligned(client, changed, states())).toBe(false);
    // Closed before the lists were read again.
    at('2025-03-10T19:20:00Z');
    restart();
    const reopened = await read(ready('B', 1000, []));
    expect(isAligned(client, reopened, states())).toBe(false);
    expect(attributed(await align(reopened))).toBe(50);
  });

  it('a plain restart waits for no list: the same running month, the lists restored with it', async () => {
    at('2025-03-10T19:00:00Z');
    await read(ready('A', 1000, []));
    at('2025-03-10T19:00:01Z');
    await Promise.all(LISTS.map((options) => client.fetchQuery(options)));
    at('2025-03-10T19:05:00Z');
    restart();
    expect(isAligned(client, await read(ready('A', 1000, [])), states())).toBe(true);
  });

  /** The custom range asked now from the page of `reading`, its rows kept on their way. */
  function startRange(reading: ExpenseReading, found: RunningMonthCapture) {
    let answer = () => {};
    vi.mocked(readPerformanceFlows).mockReturnValueOnce(new Promise((resolve) => { answer = () => resolve({ rows: [], fingerprint: 'fp', capture: found }); }));
    const range = { start: { year: 2025, month: 2 }, end: { year: 2025, month: 3 } };
    const asked = client.fetchQuery({ ...performanceRangeQueryOptions(OWNER, setupOf(reading), reading, range), retry: false }).catch(() => undefined);
    return async () => { answer(); await asked; };
  }

  it('R3b — a custom range still out counts as a question on the running month: 50, never 100, before and after its answer', async () => {
    stored.dividends = [MARCH];
    at('2025-03-10T19:00:00Z');
    const opened = await openPage(ready('A', 1000, inMarch));
    stored.dividends = [FEBRUARY];
    at('2025-03-10T22:59:52Z');
    const answerOfTheRange = startRange(opened, ready('B', 1000, []));
    await client.fetchQuery({ ...LISTS[2], staleTime: 0 });
    stored.dividends = [MARCH];
    at('2025-03-10T23:00:05Z');
    expect(attributed(await align(await read(ready('A', 1000, inMarch))))).toBe(50);
    await answerOfTheRange();
    at('2025-03-10T23:01:00Z');
    expect(attributed(await align(await read(ready('A', 1000, inMarch))))).toBe(50);
  });

  it('R3b — a range asked before the reading and answered on a later change: the lists read until then are read again', async () => {
    stored.dividends = [MARCH];
    at('2025-03-10T19:00:00Z');
    const opened = await openPage(ready('A', 1000, inMarch));
    at('2025-03-10T22:59:52Z');
    const answerOfTheRange = startRange(opened, ready('B', 1000, []));
    at('2025-03-10T23:00:05Z');
    await align(await read(ready('A', 1000, inMarch)));
    // The change comes now: the range sees it, and so does a list read by another page.
    stored.dividends = [FEBRUARY];
    at('2025-03-10T23:00:20Z');
    await client.fetchQuery({ ...LISTS[2], staleTime: 0 });
    await answerOfTheRange();
    stored.dividends = [MARCH];
    at('2025-03-10T23:01:00Z');
    expect(attributed(await align(await read(ready('A', 1000, inMarch))))).toBe(50);
  });

  /** A list asked now, whose answer stays on its way: what it says is what the database holds now. */
  function startRead(name: 'snapshots' | 'dividends') {
    let release = () => {};
    held[name] = new Promise((resolve) => { release = resolve; });
    const options = LISTS.find(({ queryKey }) => queryKey === (name === 'snapshots' ? LISTS[0] : LISTS[2]).queryKey)!;
    const read = client.fetchQuery({ ...options, staleTime: 0 }).catch(() => undefined);
    held = {};
    return async () => { release(); await read; };
  }

  it.each([['before the alignment starts', true], ['while it runs', false]])('R1 — snapshots asked at 23:59:50 and answered after midnight, %s: a ROI of 50, never 1', async (_label, early) => {
    stored.snapshots = [snap(2, 1000), snap(3, 1010)];
    at('2025-03-31T11:00:00Z');
    await openPage(ready('march', 1010, []));
    at('2025-03-31T21:59:50Z');
    const answer = startRead('snapshots');
    await Promise.resolve();
    stored.snapshots = [snap(2, 1000), snap(3, 1500)];
    at('2025-03-31T22:00:00Z');
    const april = await read({ year: 2025, month: 4, state: 'none', captureKey: 'april' });
    at('2025-03-31T22:00:01Z');
    if (early) await answer();
    expect(isAligned(client, april, states())).toBe(false);
    const aligning = align(april);
    await answer();
    expect((await measure(await aligning)).roi).toBeCloseTo(50, 6);
    expect((await measure(setupOf(april))).roi).toBeCloseTo(50, 6);
  });

  it('R1 — the receipt of February on its way while the dividend goes to 5 March: 50, never 100', async () => {
    stored.dividends = [coupon('2025-02-20T11:00:00Z')];
    at('2025-03-10T19:00:00Z');
    await openPage(ready('k1', 1000, []));
    const answer = startRead('dividends');
    await Promise.resolve();
    stored.dividends = [coupon('2025-03-05T11:00:00Z')];
    at('2025-03-10T19:02:00Z');
    const recaptured = await read(ready('k2', 1000, [{ id: 'coupon', ...coupon('2025-03-05T11:00:00Z') }]));
    const aligning = align(recaptured);
    await answer();
    expect(attributed(await aligning)).toBe(50);
  });

  it('a read cancelled by a newer one vouches for nothing, whenever its answer comes', async () => {
    at('2025-03-10T19:00:00Z');
    await openPage(ready('k1', 1000, []));
    const recaptured = await read(ready('k2', 1000, []));
    await Promise.all(LISTS.slice(1).map((options) => client.fetchQuery({ ...options, staleTime: 0 })));
    const answer = startRead('snapshots');
    await client.cancelQueries({ queryKey: LISTS[0].queryKey });
    await answer();
    expect(isAligned(client, recaptured, states())).toBe(false);
  });

  it('R2 — a device whose clock goes back a minute does not wait for ever: the lists read after the reading count', async () => {
    at('2025-03-10T19:00:00Z');
    await openPage(ready('k1', 1000, []));
    at('2025-03-10T18:59:00Z');
    await client.fetchQuery({ ...LISTS[0], staleTime: 0 });
    expect(isAligned(client, await read(ready('k1', 1000, [])), states())).toBe(true);
    const recaptured = await read(ready('k2', 1000, []));
    expect(isAligned(client, recaptured, states())).toBe(false);
    reads = [];
    await align(recaptured);
    expect(reads).toHaveLength(4);
    expect(isAligned(client, recaptured, states())).toBe(true);
  });

  it('lists restored from the disk count for the reading restored with them, not for one asked now', async () => {
    const restored = Date.now() - 86_400_000;
    for (const { queryKey } of LISTS) client.setQueryData(queryKey, [], { updatedAt: restored });
    const known = (since: number): ExpenseReading => ({ fingerprint: 'fp', capture: ready('k1', 1000, []), readAt: 1, since });
    expect(isAligned(client, known(restored - 1), states())).toBe(true);
    expect(isAligned(client, known(restored + 1), states())).toBe(false);
    // A clock set back since then makes them look newer than the question of now.
    expect(isAligned(client, await read(ready('k2', 1000, [])), LISTS.map(({ queryKey }) => ({ queryKey, dataUpdatedAt: Infinity })))).toBe(false);
  });

  it('reads nothing again while the running month is the same, the next day included, nor what is already recent', async () => {
    at('2025-03-10T19:00:00Z');
    const first = await openPage(ready('k1', 1000, []));
    at('2025-03-10T19:30:00Z');
    expect((await read(ready('k1', 1000, []))).since).toBe(first.since);
    at('2025-03-11T08:00:00Z');
    const nextDay = await read(ready('k1', 1000, []));
    expect(nextDay.since).toBe(first.since);
    expect(isAligned(client, nextDay, states())).toBe(true);

    at('2025-03-11T19:00:00Z');
    const evening = await read(ready('k2', 1000, []));
    await client.fetchQuery({ ...LISTS[0], staleTime: 0 });
    reads = [];
    await align(evening);
    expect([...reads].sort()).toEqual(['contributions', 'dividends', 'trades']);
  });

  it('the route down over a known reading leaves the lists as they are; on a new month they are read again', async () => {
    at('2025-03-31T11:00:00Z');
    await openPage(ready('k1', 1000, []));
    at('2025-03-31T12:00:00Z');
    expect(isAligned(client, await read(null), states())).toBe(true);
    at('2025-03-31T22:00:30Z');
    expect(isAligned(client, await read(null), states())).toBe(false);
  });

  it('a reading kept by an older version of the app vouches for no list, and the next one does', async () => {
    at('2025-03-10T11:00:00Z');
    await openPage(ready('k1', 1000, []));
    const options = performanceReadingQueryOptions(OWNER, new Date());
    client.setQueryData<KnownReading>(options.queryKey, { fingerprint: 'fp', capture: ready('k1', 1000, []) });
    expect(isAligned(client, resolveExpenseReading(client.getQueryState(options.queryKey), new Date())!, states())).toBe(false);
    at('2025-03-10T11:05:00Z');
    await align(await read(ready('k1', 1000, [])));
  });

  it('a list that cannot be read again is a failure, not older figures', async () => {
    at('2025-03-10T19:00:00Z');
    await openPage(ready('k1', 1000, []));
    at('2025-03-10T19:02:00Z');
    const recaptured = await read(ready('k2', 1000, []));
    const broken = [{ ...LISTS[0], queryFn: async () => { throw new Error('offline'); } }];
    await expect(client.fetchQuery({ ...performanceAlignmentQueryOptions(OWNER, recaptured, broken), retry: false })).rejects.toThrow('offline');
  });
});

describe('a view holds the yields of its own windows (B2, C21)', () => {
  const NOW = new Date('2025-03-10T19:00:00Z');
  const reading = (capture: RunningMonthCapture): ExpenseReading => ({ fingerprint: 'fp', capture, readAt: 1, since: 1 });
  const setup = (capture: RunningMonthCapture) =>
    resolvePerformanceSetup({ snapshots: [snap(1, 1000), snap(2, 1000)], assets: [], settings: null, contributions: [], trades: [], dividends: [] } as unknown as PerformanceInputs, capture, NOW);
  const payload = (captureKey: string) => ({ captureKey }) as PerformanceData;
  const yoc = (value: number) => ({ ytd: { yocGross: value } as PerformanceYields });
  const MARCH = ready('k1', 1000, []);
  const input = (capture: RunningMonthCapture, more: Partial<Parameters<typeof measureView>[0]> = {}) => ({
    ownerId: OWNER, now: NOW, reading: reading(capture), setup: setup(capture), data: payload(capture.captureKey), yields: { data: yoc(5), isSettled: true }, range: null, custom: undefined, ...more,
  });
  const whole = measureView(input(MARCH)).view as PerformanceView;

  it('waits for the yields of the new windows: never the new figures with the old yields, or the reverse', () => {
    const next = ready('k2', 1000, []);
    expect(measureView(input(next, { yields: { data: undefined, isSettled: false } }))).toEqual({ view: null, isWhole: false });
    expect(canStay(whole, input(next))).toBe(true);
    expect(whole.yields).toEqual(yoc(5));
    expect(measureView(input(next, { yields: { data: yoc(2), isSettled: true } }))).toMatchObject({ isWhole: true, view: { data: { captureKey: 'k2' }, yields: yoc(2) } });
    // A yield that could not be read leaves the metrics without it.
    expect(measureView(input(next, { yields: { data: undefined, isSettled: true } })).isWhole).toBe(true);
  });

  it('draws no payload of another running month, and a range only when its own is in', () => {
    expect(measureView(input(MARCH, { data: payload('k0') })).view).toBeNull();
    const range = { start: { year: 2025, month: 1 }, end: { year: 2025, month: 2 } };
    expect(measureView(input(MARCH, { range }))).toMatchObject({ isWhole: false, view: { custom: null } });
    expect(measureView(input(MARCH, { range, custom: { captureKey: 'k0' } as PerformanceMetrics })).isWhole).toBe(false);
    expect(measureView(input(MARCH, { range, custom: { captureKey: 'k1' } as PerformanceMetrics })).isWhole).toBe(true);
  });

  it('C21 — when the route stops answering, a view that measured the running month goes; one of closed months stays', () => {
    const down = input(unreachableCapture(NOW));
    expect(canStay(whole, down)).toBe(false);
    const closed = measureView(input({ year: 2025, month: 3, state: 'none', captureKey: 'none' })).view;
    expect(canStay(closed, down)).toBe(true);
  });

  it('never stays for another account, range or month', () => {
    const same = input(MARCH);
    expect(canStay(null, same)).toBe(false);
    expect(canStay(whole, { ...same, ownerId: 'u2' })).toBe(false);
    expect(canStay(whole, { ...same, range: { start: { year: 2025, month: 1 }, end: { year: 2025, month: 2 } } })).toBe(false);
    expect(canStay(whole, { ...same, now: new Date('2025-03-31T22:00:00Z') })).toBe(false);
  });
});
