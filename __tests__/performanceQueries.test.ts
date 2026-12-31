import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryObserver } from '@tanstack/react-query';

/**
 * The two queries behind Rendimenti (`lib/query/performanceQueries.ts`): the pre-computed metrics
 * and the dividend yields, built together and started together.
 *
 * THE PROPERTY (2026-10-04): the yields are asked for while the metrics are still being read —
 * the page went from «metrics, then two yield routes per period» to one round trip for both.
 * Held here with a metrics read that NEVER resolves: the yields route has been called anyway.
 * Seen red on 2026-10-04 by making the yields' `queryFn` await the metrics first (the old order).
 *
 * No DOM: the options are handed to `QueryObserver`, which is what `useQuery` mounts.
 */

const { getAllPerformanceDataMock, calculatePerformanceForPeriodMock, readPerformanceFlowsMock, fetchPerformanceReadingMock, fetchPerformanceYieldsMock } = vi.hoisted(() => ({
  getAllPerformanceDataMock: vi.fn(),
  calculatePerformanceForPeriodMock: vi.fn(),
  readPerformanceFlowsMock: vi.fn(),
  fetchPerformanceReadingMock: vi.fn(),
  fetchPerformanceYieldsMock: vi.fn(),
}));

vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));
vi.mock('@/lib/services/performanceService', () => ({
  getAllPerformanceData: getAllPerformanceDataMock,
  calculatePerformanceForPeriod: calculatePerformanceForPeriodMock,
  performanceExpensesFrom: () => null,
}));
vi.mock('@/lib/services/performanceReadingClient', () => ({ readPerformanceFlows: readPerformanceFlowsMock, fetchPerformanceReading: fetchPerformanceReadingMock }));
vi.mock('@/lib/services/performanceYieldsService', () => ({ fetchPerformanceYields: fetchPerformanceYieldsMock }));

import {
  buildPerformanceQueries as buildQueries,
  describeYieldPeriods,
  latestKnownReading,
  ExpensesMovedError,
  mergePerformanceYields,
  performanceDataQueryOptions,
  performanceKeyOf,
  performanceRangeQueryOptions,
  performanceReadingQueryOptions,
  resolveExpenseReading,
  withYields,
  type ExpenseReading,
} from '@/lib/query/performanceQueries';
import { EMPTY_PERFORMANCE_YIELDS, type PerformanceYieldPeriod, type PerformanceYields } from '@/lib/utils/dividendYield';
import { queryKeys } from '@/lib/query/queryKeys';
import type { PerformanceInputs, PerformanceSetup } from '@/lib/services/performanceService';
import type { PerformanceData, PerformanceMetrics } from '@/types/performance';
import type { PerformanceReading } from '@/lib/services/performanceReadingClient';
import { unreachableCapture, type RunningMonthCapture } from '@/lib/utils/runningMonth';

const OWNER = 'u1';
const INPUTS: PerformanceInputs = { snapshots: [], settings: null, assets: [], contributions: [], trades: [], dividends: [] };
/** The running month as the server reads it, told apart by its key only. */
const captureOf = (captureKey: string): RunningMonthCapture => ({ year: 2026, month: 10, state: 'none', captureKey });
const CAPTURE = captureOf('k1');
const setupOn = (capture: RunningMonthCapture): PerformanceSetup => ({
  cacheKeyFor: (fingerprint: string | null) => `v13-fork-2026-10-key-k${capture.captureKey}-x${fingerprint ?? 'unverified'}`,
  capture,
  captureDay: null,
  withCapture: setupOn,
  base: { snapshots: [], pensionFlows: [], portfolioFlows: [] },
  now: new Date('2026-10-04T10:00:00Z'),
}) as unknown as PerformanceSetup;
const SETUP = setupOn(CAPTURE);
const READING: ExpenseReading = { fingerprint: 'fp1', capture: CAPTURE, readAt: 1000 };
const PERIODS: PerformanceYieldPeriod[] = [
  { key: 'ytd', startDate: new Date('2026-01-01T00:00:00.000Z'), dividendEndDate: new Date('2026-10-04T10:00:00.000Z'), numberOfMonths: 9 },
  { key: 'allTime', startDate: new Date('2023-02-01T00:00:00.000Z'), dividendEndDate: new Date('2026-10-04T10:00:00.000Z'), numberOfMonths: 44 },
];
const YIELDS: PerformanceYields = { ...EMPTY_PERFORMANCE_YIELDS, yocGross: 3.2, yocNet: 2.4, currentYield: 2.1, currentYieldNet: 1.6, yocAssetCount: 2 };

function metrics(overrides: Partial<PerformanceMetrics> = {}): PerformanceMetrics {
  return { ...EMPTY_PERFORMANCE_YIELDS, timeWeightedReturn: 7, hasInsufficientData: false, ...overrides } as PerformanceMetrics;
}

/** The page at rest: the expenses read, no custom range. */
const buildPerformanceQueries = (input: Omit<Parameters<typeof buildQueries>[0], 'reading' | 'readingExpenses' | 'range'> & Partial<Parameters<typeof buildQueries>[0]>) =>
  buildQueries({ reading: READING, readingExpenses: false, range: null, ...input });
/** What the service answers: the payload and the fingerprint of its rows. */
const readingOf = (fingerprint: string | null, capture = CAPTURE): PerformanceReading => ({ fingerprint, capture });
const read = (snapshotCount: number, fingerprint: string | null = 'fp1', capture = CAPTURE) => ({ data: { snapshotCount }, reading: readingOf(fingerprint, capture) });

let client: QueryClient;
let unsubscribes: Array<() => void>;

/** Mount both queries the way the hook does: one observer each. */
function mount(queries: ReturnType<typeof buildPerformanceQueries>) {
  const data = new QueryObserver(client, queries.data);
  const yields = new QueryObserver(client, queries.yields);
  unsubscribes.push(data.subscribe(() => {}), yields.subscribe(() => {}));
  return { data, yields };
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  unsubscribes = [];
  vi.clearAllMocks();
  fetchPerformanceYieldsMock.mockResolvedValue({ ytd: YIELDS, allTime: YIELDS });
});

afterEach(() => {
  for (const unsubscribe of unsubscribes) unsubscribe();
  client.clear();
});

describe('buildPerformanceQueries', () => {
  it('should ask the yields while the metrics are still being read', async () => {
    // The metrics never come back.
    getAllPerformanceDataMock.mockReturnValue(new Promise(() => {}));

    const { data, yields } = mount(buildPerformanceQueries({ ownerId: OWNER, inputs: INPUTS, setup: SETUP, periods: PERIODS, paused: false }));

    await vi.waitFor(() => expect(yields.getCurrentResult().data).toEqual({ ytd: YIELDS, allTime: YIELDS }));
    expect(fetchPerformanceYieldsMock).toHaveBeenCalledTimes(1);
    expect(fetchPerformanceYieldsMock).toHaveBeenCalledWith(OWNER, PERIODS);
    // Positive anchor: the metrics read did start, with the caller's inputs, and is still out.
    expect(getAllPerformanceDataMock).toHaveBeenCalledTimes(1);
    expect(getAllPerformanceDataMock).toHaveBeenCalledWith(OWNER, false, INPUTS, SETUP.now, { fingerprint: 'fp1', capture: CAPTURE });
    expect(data.getCurrentResult().isLoading).toBe(true);
  });

  it('should read nothing until every input is in', async () => {
    const { data, yields } = mount(buildPerformanceQueries({ ownerId: OWNER, inputs: null, setup: null, periods: [], paused: false }));

    await Promise.resolve();
    expect(getAllPerformanceDataMock).not.toHaveBeenCalled();
    expect(fetchPerformanceYieldsMock).not.toHaveBeenCalled();
    // A disabled query is not «loading»: the page's skeleton comes from the inputs' own wait.
    expect(data.getCurrentResult().isLoading).toBe(false);
    expect(yields.getCurrentResult().isLoading).toBe(false);
  });

  it('should stand still while a refresh reads both itself', async () => {
    mount(buildPerformanceQueries({ ownerId: OWNER, inputs: INPUTS, setup: SETUP, periods: PERIODS, paused: true }));

    await Promise.resolve();
    expect(getAllPerformanceDataMock).not.toHaveBeenCalled();
    expect(fetchPerformanceYieldsMock).not.toHaveBeenCalled();
  });

  it('should ask no yields when no period can be measured, and still read the metrics', async () => {
    getAllPerformanceDataMock.mockResolvedValue(read(1));

    const { data } = mount(buildPerformanceQueries({ ownerId: OWNER, inputs: INPUTS, setup: SETUP, periods: [], paused: false }));

    await vi.waitFor(() => expect(data.getCurrentResult().data).toEqual({ snapshotCount: 1 }));
    expect(fetchPerformanceYieldsMock).not.toHaveBeenCalled();
  });

  it('should name the metrics by owner and cache key, the yields by owner and windows', () => {
    const queries = buildPerformanceQueries({ ownerId: OWNER, inputs: INPUTS, setup: SETUP, periods: PERIODS, paused: false });

    expect(queries.data.queryKey).toEqual(['performance', 'data', OWNER, SETUP.cacheKeyFor('fp1')]);
    expect(queries.yields.queryKey).toEqual(['performance', 'yields', OWNER, `2026-10|${describeYieldPeriods(PERIODS)}`]);
  });

  it('should keep the previous payload on screen for the same account, never for another', () => {
    const previous = { snapshotCount: 3, lastUpdated: new Date('2026-10-04T10:00:00Z') } as PerformanceData;
    const sameOwner = buildPerformanceQueries({ ownerId: OWNER, inputs: INPUTS, setup: SETUP, periods: PERIODS, paused: false });
    const otherOwner = buildPerformanceQueries({ ownerId: 'u2', inputs: INPUTS, setup: SETUP, periods: PERIODS, paused: false });
    const previousQuery = { queryKey: ['performance', 'data', OWNER, 'v13-fork-2026-10-older-key'] };

    expect(sameOwner.data.placeholderData(previous, previousQuery)).toBe(previous);
    expect(otherOwner.data.placeholderData(previous, previousQuery)).toBeUndefined();
    // C8: the old month is never shown under the new month’s query.
    expect(sameOwner.data.placeholderData({ ...previous, lastUpdated: new Date('2026-09-30T12:00:00Z') }, { queryKey: ['performance', 'data', OWNER, 'v13-fork-2026-09-older-key'] })).toBeUndefined();
    // The yields of other windows never stand beside new figures: the view keeps its own (`measureView`).
    expect(sameOwner.yields.placeholderData).toBeUndefined();
  });
});

describe('the fingerprint of the expenses (REN12a)', () => {
  const RANGE = { start: { year: 2026, month: 1 }, end: { year: 2026, month: 3 } };
  const FINGERPRINT_KEY = queryKeys.expenses.fingerprint(OWNER, '2026-10-04');
  const dataKey = (reading: ExpenseReading) => queryKeys.performance.data(OWNER, performanceKeyOf(SETUP, reading));
  const fetchData = (reading: ExpenseReading) => client.fetchQuery(performanceDataQueryOptions(OWNER, INPUTS, SETUP, reading));

  it('should not hold the yields, while the metrics wait for it', async () => {
    mount(buildPerformanceQueries({ ownerId: OWNER, inputs: INPUTS, setup: SETUP, periods: PERIODS, paused: false, reading: null, readingExpenses: true }));

    await vi.waitFor(() => expect(fetchPerformanceYieldsMock).toHaveBeenCalledTimes(1));
    expect(getAllPerformanceDataMock).not.toHaveBeenCalled();
  });

  it('should compute nothing on the known fingerprint while it is being asked again', () => {
    const queries = buildPerformanceQueries({ ownerId: OWNER, inputs: INPUTS, setup: SETUP, periods: PERIODS, paused: false, readingExpenses: true, range: RANGE });

    expect([queries.data.enabled, queries.custom.enabled]).toEqual([false, false]);
    // The key stays the known one: what is in the cache under it stays on screen.
    expect(queries.data.queryKey).toEqual(dataKey(READING));
  });

  it('should read a state as pending, known, unverified, and a failure over a known value as unverified', () => {
    const state = { status: 'success' as const, data: readingOf('fp1') as PerformanceReading | undefined, dataUpdatedAt: 10, errorUpdatedAt: 0 };
    expect(resolveExpenseReading(undefined, SETUP.now)).toBeNull();
    expect(resolveExpenseReading({ ...state, status: 'pending', data: undefined }, SETUP.now)).toBeNull();
    expect(resolveExpenseReading(state, SETUP.now)).toEqual({ fingerprint: 'fp1', capture: CAPTURE, readAt: 10 });
    expect(resolveExpenseReading({ ...state, data: readingOf(null) }, SETUP.now)).toEqual({ fingerprint: null, capture: CAPTURE, readAt: 10 });
    expect(resolveExpenseReading({ ...state, status: 'error', errorUpdatedAt: 20 }, SETUP.now)).toEqual({ fingerprint: null, capture: unreachableCapture(SETUP.now), readAt: 20, since: undefined });
  });

  it('should give every unverified reading a name of its own', () => {
    expect(performanceKeyOf(SETUP, { fingerprint: null, capture: CAPTURE, readAt: 1 })).not.toBe(performanceKeyOf(SETUP, { fingerprint: null, capture: CAPTURE, readAt: 2 }));
    expect(performanceKeyOf(SETUP, { fingerprint: 'fp1', capture: CAPTURE, readAt: 1 })).toBe(performanceKeyOf(SETUP, { fingerprint: 'fp1', capture: CAPTURE, readAt: 2 }));
  });

  it('should keep a payload under the fingerprint of its rows, and send the page there', async () => {
    getAllPerformanceDataMock.mockResolvedValue(read(7, 'fp2'));

    await expect(fetchData(READING)).rejects.toBeInstanceOf(ExpensesMovedError);

    expect(client.getQueryData(dataKey(READING))).toBeUndefined();
    expect(client.getQueryData(dataKey({ fingerprint: 'fp2', capture: CAPTURE, readAt: 0 }))).toEqual({ snapshotCount: 7 });
    expect(client.getQueryData(FINGERPRINT_KEY)).toMatchObject(readingOf('fp2'));
    // A move is not a failure to try again.
    expect(getAllPerformanceDataMock).toHaveBeenCalledTimes(1);
  });

  it('should wait for a fingerprint already on its way instead of overwriting it, and read again when it is the one asked', async () => {
    let answer!: (reading: PerformanceReading) => void;
    fetchPerformanceReadingMock.mockReturnValue(new Promise<PerformanceReading>((resolve) => { answer = resolve; }));
    // The rows of a temporary row first, then those of the key asked.
    getAllPerformanceDataMock.mockResolvedValueOnce(read(7, 'fp2')).mockResolvedValueOnce(read(5, 'fp1'));
    void client.fetchQuery(performanceReadingQueryOptions(OWNER, SETUP.now));

    const fetched = fetchData(READING);
    await vi.waitFor(() => expect(client.getQueryData(dataKey({ fingerprint: 'fp2', capture: CAPTURE, readAt: 0 }))).toBeDefined());
    answer(readingOf('fp1'));

    expect(await fetched).toEqual({ snapshotCount: 5 });
    expect(client.getQueryData(FINGERPRINT_KEY)).toMatchObject(readingOf('fp1'));
  });

  /**
   * Codex's review of REN12a. Capital 1000 -> 1300 in the month. The rows of the late read hold an income of 300, so
   * its return is (1300 - 1000 - 300) / (1000 + 300 / 2) = 0% (the flow weighs half the month); the income is then
   * deleted: (1300 - 1000) / 1000 = 30%.
   * The fingerprint without the income is read, and finished, before the late answer lands.
   */
  describe('an answer that lands after a newer fingerprint was read', () => {
    const INCOME_200: ExpenseReading = { fingerprint: 'income-200', capture: CAPTURE, readAt: 1 };
    const CLEAN: ExpenseReading = { fingerprint: 'clean', capture: CAPTURE, readAt: 2 };

    /** The page's reading of the fingerprint: asked of the server, and finished. */
    async function readFingerprint(answer: string) {
      fetchPerformanceReadingMock.mockResolvedValue(readingOf(answer));
      await client.fetchQuery(performanceReadingQueryOptions(OWNER, SETUP.now));
    }

    it('should leave the periods on the newer fingerprint', async () => {
      let answerLate!: (answer: ReturnType<typeof read>) => void;
      const withReturn = (percent: number, fingerprint: string) => ({ data: { allTime: { timeWeightedReturn: percent } }, reading: readingOf(fingerprint) }) as unknown as ReturnType<typeof read>;
      getAllPerformanceDataMock.mockReturnValueOnce(new Promise((resolve) => { answerLate = resolve; })).mockResolvedValueOnce(withReturn(30, 'clean'));

      await readFingerprint('income-200');
      const late = fetchData(INCOME_200).catch((error) => error);
      await readFingerprint('clean');
      await fetchData(CLEAN);
      answerLate(withReturn(0, 'income-300'));

      expect(await late).toBeInstanceOf(ExpensesMovedError);
      expect(client.getQueryState(FINGERPRINT_KEY)).toMatchObject({ data: readingOf('clean'), fetchStatus: 'idle' });
      expect(client.getQueryData(dataKey(CLEAN))).toMatchObject({ allTime: { timeWeightedReturn: 30 } });
      // The late payload is right for its own rows, and waits under their name only.
      expect(client.getQueryData(dataKey({ fingerprint: 'income-300', capture: CAPTURE, readAt: 0 }))).toMatchObject({ allTime: { timeWeightedReturn: 0 } });
    });

    it('should leave the custom range on the newer fingerprint', async () => {
      let answerLate!: (answer: PerformanceReading & { rows: never[] }) => void;
      readPerformanceFlowsMock.mockReturnValueOnce(new Promise((resolve) => { answerLate = resolve; }));
      calculatePerformanceForPeriodMock.mockResolvedValue(metrics({ timeWeightedReturn: 0, hasInsufficientData: true }));

      await readFingerprint('income-200');
      const late = client.fetchQuery(performanceRangeQueryOptions(OWNER, SETUP, INCOME_200, RANGE)).catch((error) => error);
      await readFingerprint('clean');
      answerLate({ ...readingOf('income-300'), rows: [] });

      expect(await late).toBeInstanceOf(ExpensesMovedError);
      expect(client.getQueryData(FINGERPRINT_KEY)).toMatchObject(readingOf('clean'));
    });

    it('should read the rows again when the newer reading is the fingerprint asked', async () => {
      let answerLate!: (answer: ReturnType<typeof read>) => void;
      getAllPerformanceDataMock.mockReturnValueOnce(new Promise((resolve) => { answerLate = resolve; })).mockResolvedValueOnce(read(5, 'clean'));

      await readFingerprint('clean');
      const late = fetchData(CLEAN);
      await readFingerprint('clean');
      answerLate(read(7, 'income-300'));

      expect(await late).toEqual({ snapshotCount: 5 });
      expect(client.getQueryData(FINGERPRINT_KEY)).toMatchObject(readingOf('clean'));
    });

    it('should not go back to a known fingerprint after a reading that failed', async () => {
      let answerLate!: (answer: ReturnType<typeof read>) => void;
      getAllPerformanceDataMock.mockReturnValueOnce(new Promise((resolve) => { answerLate = resolve; }));

      await readFingerprint('income-200');
      const late = fetchData(INCOME_200).catch((error) => error);
      fetchPerformanceReadingMock.mockRejectedValue(new Error('route down'));
      await client.fetchQuery(performanceReadingQueryOptions(OWNER, SETUP.now)).catch(() => undefined);
      answerLate(read(7, 'income-300'));

      expect(await late).toBeInstanceOf(ExpensesMovedError);
      expect(resolveExpenseReading(client.getQueryState<PerformanceReading>(FINGERPRINT_KEY), SETUP.now)?.fingerprint).toBeNull();
    });
  });

  it('should fail for real, not as a move, when the rows never settle on the fingerprint that is still the one asked', async () => {
    fetchPerformanceReadingMock.mockImplementation(() => new Promise((resolve) => { setTimeout(() => resolve(readingOf('fp1')), 5); }));
    getAllPerformanceDataMock.mockImplementation(async () => {
      void client.fetchQuery(performanceReadingQueryOptions(OWNER, SETUP.now));
      return read(7, 'fp2');
    });

    // A move would leave the page waiting under a key that nothing fills: a skeleton with no way out.
    const failure = await client.fetchQuery({ ...performanceDataQueryOptions(OWNER, INPUTS, SETUP, READING), retry: false }).catch((error) => error);

    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(ExpensesMovedError);
    expect(getAllPerformanceDataMock).toHaveBeenCalledTimes(3);
  });

  it('should answer an unverified question with whatever rows it read', async () => {
    getAllPerformanceDataMock.mockResolvedValue(read(3, null));

    expect(await fetchData({ fingerprint: null, capture: CAPTURE, readAt: 5 })).toEqual({ snapshotCount: 3 });
    expect(client.getQueryState(FINGERPRINT_KEY)).toBeUndefined();
  });

  it('A6 — should measure a custom range under the same rule, and keep only the same months on screen meanwhile', async () => {
    readPerformanceFlowsMock.mockResolvedValue({ ...readingOf('fp2'), rows: [] });
    calculatePerformanceForPeriodMock.mockResolvedValue(metrics({ timeWeightedReturn: 0, startDate: PERIODS[0].startDate, dividendEndDate: PERIODS[0].dividendEndDate, numberOfMonths: 3 }));
    fetchPerformanceYieldsMock.mockResolvedValue({ custom: YIELDS });

    await expect(client.fetchQuery(performanceRangeQueryOptions(OWNER, SETUP, READING, RANGE))).rejects.toBeInstanceOf(ExpensesMovedError);
    const moved = await client.fetchQuery({ ...performanceRangeQueryOptions(OWNER, SETUP, { fingerprint: 'fp2', capture: CAPTURE, readAt: 0 }, RANGE), staleTime: Infinity });
    expect(moved).toMatchObject({ timeWeightedReturn: 0, yocGross: 3.2 });
    // The answer is re-keyed under its actual fingerprint. Reopening that range reuses it.
    expect(readPerformanceFlowsMock).toHaveBeenCalledTimes(1);
    await client.fetchQuery({ ...performanceRangeQueryOptions(OWNER, SETUP, { fingerprint: 'fp2', capture: CAPTURE, readAt: 0 }, RANGE), staleTime: Infinity });
    expect(readPerformanceFlowsMock).toHaveBeenCalledTimes(1);

    const { custom } = buildPerformanceQueries({ ownerId: OWNER, inputs: INPUTS, setup: SETUP, periods: [], paused: false, range: RANGE });
    const previousQuery = { queryKey: performanceRangeQueryOptions(OWNER, SETUP, { fingerprint: 'fp0', capture: CAPTURE, readAt: 0 }, RANGE).queryKey };
    const otherMonths = { queryKey: performanceRangeQueryOptions(OWNER, SETUP, READING, { ...RANGE, end: { year: 2026, month: 4 } }).queryKey };
    expect(custom.placeholderData(moved, previousQuery)).toBe(moved);
    expect(custom.placeholderData(moved, otherMonths)).toBeUndefined();
  });
});

describe('the running month in the key (REN15b)', () => {
  const NEW = captureOf('k2');
  const RANGE = { start: { year: 2026, month: 1 }, end: { year: 2026, month: 10 } };
  const KEY = queryKeys.expenses.fingerprint(OWNER, '2026-10-04');
  const dataKey = (capture: RunningMonthCapture, fingerprint: string | null = 'fp1') =>
    queryKeys.performance.data(OWNER, performanceKeyOf(setupOn(capture), { fingerprint, capture, readAt: 5 }));

  it('C11 — rows of the same fingerprint read beside a NEW snapshot go under its key, never under the one asked', async () => {
    getAllPerformanceDataMock.mockResolvedValue(read(7, 'fp1', NEW));

    await expect(client.fetchQuery(performanceDataQueryOptions(OWNER, INPUTS, SETUP, READING))).rejects.toBeInstanceOf(ExpensesMovedError);

    expect(client.getQueryData(dataKey(CAPTURE))).toBeUndefined();
    expect(client.getQueryData(dataKey(NEW))).toEqual({ snapshotCount: 7 });
    expect(client.getQueryData(KEY)).toMatchObject(readingOf('fp1', NEW));
  });

  it('C11 — the same with the expenses unverified: a new snapshot is still another key', async () => {
    getAllPerformanceDataMock.mockResolvedValue(read(7, null, NEW));

    await expect(client.fetchQuery(performanceDataQueryOptions(OWNER, INPUTS, SETUP, { fingerprint: null, capture: CAPTURE, readAt: 5 }))).rejects.toBeInstanceOf(ExpensesMovedError);

    expect(client.getQueryData(dataKey(CAPTURE, null))).toBeUndefined();
  });

  it('the custom range follows the same rule and says which running month it was measured on', async () => {
    calculatePerformanceForPeriodMock.mockResolvedValue(metrics({ hasInsufficientData: true }));
    readPerformanceFlowsMock.mockResolvedValue({ ...readingOf('fp1', NEW), rows: [] });

    await expect(client.fetchQuery(performanceRangeQueryOptions(OWNER, SETUP, READING, RANGE))).rejects.toBeInstanceOf(ExpensesMovedError);
    const reading: ExpenseReading = { ...readingOf('fp1', NEW), readAt: 0 };
    const moved = await client.fetchQuery({ ...performanceRangeQueryOptions(OWNER, setupOn(NEW), reading, RANGE), staleTime: Infinity });

    expect(moved.captureKey).toBe('k2');
    expect(calculatePerformanceForPeriodMock).toHaveBeenCalledTimes(1);
  });

  it('should start a new day from the last known reading of the same month, never from another month or account', () => {
    client.setQueryData(queryKeys.expenses.fingerprint(OWNER, '2026-10-02'), readingOf('old'), { updatedAt: 1 });
    client.setQueryData(queryKeys.expenses.fingerprint(OWNER, '2026-10-03'), readingOf('fp1', NEW), { updatedAt: 2 });

    expect(latestKnownReading(client, OWNER, SETUP.now)).toEqual(readingOf('fp1', NEW));
    expect(latestKnownReading(client, 'u2', SETUP.now)).toBeUndefined();
    // Midnight in Rome of 31 October (22:59 UTC is still October, 23:00 is November).
    expect(latestKnownReading(client, OWNER, new Date('2026-10-31T22:59:00Z'))).toEqual(readingOf('fp1', NEW));
    expect(latestKnownReading(client, OWNER, new Date('2026-10-31T23:00:00Z'))).toBeUndefined();
  });

  it('should ask a new day anew, and again at the return to the page', () => {
    const evening = performanceReadingQueryOptions(OWNER, new Date('2026-10-04T21:59:00Z'));
    const midnight = performanceReadingQueryOptions(OWNER, new Date('2026-10-04T22:00:00Z'));

    expect(evening.queryKey).toEqual(KEY);
    expect(midnight.queryKey).not.toEqual(KEY);
    expect(evening).toMatchObject({ staleTime: 0, refetchOnWindowFocus: true });
  });
});

describe('describeYieldPeriods', () => {
  it('should change with the start, the months, the set of windows and the DAY of the cap', () => {
    const signature = describeYieldPeriods(PERIODS);

    expect(describeYieldPeriods([{ ...PERIODS[0], numberOfMonths: 10 }, PERIODS[1]])).not.toBe(signature);
    expect(describeYieldPeriods([{ ...PERIODS[0], startDate: new Date('2026-02-01T00:00:00.000Z') }, PERIODS[1]])).not.toBe(signature);
    expect(describeYieldPeriods([{ ...PERIODS[0], dividendEndDate: new Date('2026-10-05T10:00:00.000Z') }, PERIODS[1]])).not.toBe(signature);
    expect(describeYieldPeriods([PERIODS[0]])).not.toBe(signature);
  });

  it('should keep its name through the day: a reload a minute later finds the persisted answer', () => {
    const aMinuteLater = PERIODS.map((period) => ({ ...period, dividendEndDate: new Date(period.dividendEndDate.getTime() + 60_000) }));

    expect(describeYieldPeriods(aMinuteLater)).toBe(describeYieldPeriods(PERIODS));
  });
});

describe('mergePerformanceYields', () => {
  const data = {
    ytd: metrics(),
    oneYear: metrics(),
    threeYear: metrics({ hasInsufficientData: true }),
    fiveYear: metrics(),
    allTime: metrics(),
    custom: null,
    captureKey: 'k1',
    rolling12M: [],
    lastUpdated: new Date(2026, 9, 4),
    snapshotCount: 12,
  } as PerformanceData;

  it('should give each period its own yields and leave the payload it was handed untouched', () => {
    const merged = mergePerformanceYields(data, { ytd: YIELDS, allTime: { ...YIELDS, yocGross: 4 } });

    expect(merged.ytd.yocGross).toBe(3.2);
    expect(merged.allTime.yocGross).toBe(4);
    expect(merged.ytd.timeWeightedReturn).toBe(7);
    expect(data.ytd.yocGross).toBeNull();
    expect(merged).not.toBe(data);
  });

  it('should leave a period without an answer on the empty reading', () => {
    const merged = mergePerformanceYields(data, { ytd: YIELDS });

    expect(merged.oneYear.yocGross).toBeNull();
    expect(merged.oneYear.currentYieldDividends).toBe(0);
    expect(mergePerformanceYields(data, undefined).ytd.yocGross).toBeNull();
  });

  it('should never put a yield on a period that measured nothing', () => {
    expect(mergePerformanceYields(data, { threeYear: YIELDS }).threeYear.yocGross).toBeNull();
    expect(withYields(metrics({ hasInsufficientData: true }), YIELDS).currentYield).toBeNull();
  });
});
