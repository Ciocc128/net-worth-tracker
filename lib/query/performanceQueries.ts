/**
 * The queries behind Rendimenti's figures, as options: the fingerprint of the expenses, the
 * pre-computed metrics, a custom range and the dividend yields.
 *
 * The metrics and the yields are built TOGETHER, from the same inputs, because that is the property: the yields are
 * asked for as soon as the windows are known — from the snapshots and the running month, `resolveYieldPeriods` — in the
 * same render that starts the metrics, never after them. Both wait for the first reading, which says whether the running
 * month is measured and up to which day. Until 2026-10-04 the yields waited for
 * the metrics' payload to read their dates off it: one more round trip in series before the hero.
 * `__tests__/performanceQueries.test.ts` holds it (a metrics read that never resolves, the yields
 * route called anyway).
 *
 * THE EXPENSES (REN12a, doc/rendimenti-review/ren12a.md § 2): the metrics' key also carries the
 * fingerprint of the rows, read at every opening and after every expense write. A payload is kept only
 * under the fingerprint its OWN rows came with (`readUnderKey`): if a row changed between the
 * fingerprint and the rows, the payload goes under the new key and the page moves there.
 *
 * THE RUNNING MONTH (REN15b, doc/rendimenti-review/ren15b.md § 4.2): the same call answers its snapshot
 * with the copy of its movements, and its `captureKey` is in every key too. A payload that comes back with
 * another one was computed on that other running month, and goes under its key like any other move.
 *
 * THE CLOSED MONTHS stay in the page's lists, which may be older than the reading: a snapshot recaptured on the last
 * evening, a dividend moved to February by another session. So a reading also says SINCE when its running month is the
 * one it names, and nothing is measured on a list read before that (`isAligned`, `performanceAlignmentQueryOptions`).
 *
 * No React here, so the composition is testable in Node; `lib/hooks/usePerformanceData.ts` hands
 * these options to `useQuery` as they are.
 */

import { hashKey, queryOptions, type QueryClient, type QueryFunction, type QueryKey } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query/queryKeys';
import {
  calculatePerformanceForPeriod,
  getAllPerformanceData,
  performanceExpensesFrom,
  type PerformanceInputs,
  type PerformanceSetup,
} from '@/lib/services/performanceService';
import { fetchPerformanceReading, readPerformanceFlows, type PerformanceReading } from '@/lib/services/performanceReadingClient';
import { fetchPerformanceYields } from '@/lib/services/performanceYieldsService';
import { EMPTY_PERFORMANCE_YIELDS, type PerformanceYieldPeriod, type PerformanceYields } from '@/lib/utils/dividendYield';
import { isOlderReadOut, pageInstant, wasAskedSince, type ListState } from '@/lib/query/listReads';
import { QUERY_GC_TIME_MS } from '@/lib/query/queryDefaults';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import { italyMonthLabel } from '@/lib/utils/expenseTotals';
import { measuredExpenses, unreachableCapture } from '@/lib/utils/runningMonth';
import type { PerformanceData, PerformanceMetrics, PeriodMonth } from '@/types/performance';

/**
 * The windows as a string, the name of their answer in the cache.
 *
 * The dividend cap enters by its DAY, not by its instant: for an open period the cap is «now», and
 * a name carrying the millisecond would be new at every page load — the answer persisted a minute
 * ago would never be found again, and the reload would wait on a skeleton. The request still
 * carries the exact instant; the name says «these windows, asked today».
 */
export function describeYieldPeriods(periods: PerformanceYieldPeriod[]): string {
  return periods
    .map((period) => `${period.key}:${period.startDate.toISOString()}:${getItalyDateIso(period.dividendEndDate)}:${period.numberOfMonths}`)
    .join('|');
}

/** The yields query for a set of windows — also the imperative read of a custom range or a refresh. */
export function performanceYieldsQueryOptions(ownerId: string, periods: PerformanceYieldPeriod[], now: Date = new Date()) {
  return queryOptions<Record<string, PerformanceYields>>({
    queryKey: queryKeys.performance.yields(ownerId, `${getItalyDateIso(now).slice(0, 7)}|${describeYieldPeriods(periods)}`),
    queryFn: () => fetchPerformanceYields(ownerId, periods),
    // A yield that cannot be read leaves the metrics without it (as the two old routes did): three
    // retries with backoff would hold the hero for seconds over a secondary figure.
    retry: false,
  });
}

// ─── The reading: the expenses' fingerprint and the running month ────────────

/** A reading as the cache keeps it. */
export interface KnownReading extends PerformanceReading {
  /**
   * When the running month was first found to be this one (the `pageInstant` the question left). Absent in a reading
   * persisted before 2026-12-29, and when the first question of a day failed: no list is known to be recent enough.
   */
  since?: number;
  /** The `pageInstant` this question left: the order of the readings, whichever answer arrives last. */
  asked?: number;
}

const readingKey = (ownerId: string, now: Date) => queryKeys.expenses.fingerprint(ownerId, getItalyDateIso(now));

/**
 * The reading's query. Never fresh: every opening of the page asks again, and it sits under
 * `expenses.all`, which every expense write invalidates. No retry: a reading that cannot be
 * had has its own way out (the rows are read, nothing is stored), and waiting would hold the page.
 *
 * Named by the Italian day and asked again at the return to a page left open: at midnight of the last day the
 * running month is another one, and the evening snapshot changes it (ren15b.md § 4.2 rule 6).
 */
export function performanceReadingQueryOptions(ownerId: string, now: Date = new Date()) {
  return queryOptions<KnownReading>({
    queryKey: readingKey(ownerId, now),
    queryFn: async ({ client }) => {
      const askedAt = pageInstant();
      return sinceWhen(client, ownerId, readingKey(ownerId, now), await fetchPerformanceReading(ownerId), askedAt);
    },
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: false,
  });
}

/** The readings of the owner in the cache, one a day, the last ASKED first: yesterday's may answer after today's. */
function knownReadings(client: QueryClient, ownerId: string): KnownReading[] {
  return client
    .getQueryCache()
    .findAll({ queryKey: queryKeys.expenses.fingerprint(ownerId) })
    .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)
    .flatMap((query) => (query.state.data as KnownReading | undefined) ?? [])
    .sort((a, b) => (b.asked ?? 0) - (a.asked ?? 0));
}

/**
 * The answer with its `since`: the last reading's while the running month is the same, else the instant this one was
 * asked. The last is the one asked last BEFORE this one. With a later one known, or another day's still out, the
 * running month may have changed and come back in between: nothing is inherited, and the lists are read once more
 * (Codex, PR 421, R3).
 */
function sinceWhen(client: QueryClient, ownerId: string, key: QueryKey, reading: PerformanceReading, askedAt: number): KnownReading {
  const last = knownReadings(client, ownerId)[0];
  const isAnotherOut = client.isFetching({
    queryKey: queryKeys.expenses.fingerprint(ownerId),
    predicate: (query) => hashKey(query.queryKey) !== hashKey(key),
  }) > 0;
  const continues = !isAnotherOut && last?.capture?.captureKey === reading.capture.captureKey && (last.asked ?? 0) < askedAt;
  return { fingerprint: reading.fingerprint, capture: reading.capture, since: (continues ? last.since : undefined) ?? askedAt, asked: askedAt };
}

/**
 * The last reading known of the same month, for a day not asked yet: on it the figures restored from the disk stay on
 * screen while the first answer is out. Never another month's.
 */
export function latestKnownReading(client: QueryClient, ownerId: string, now: Date): KnownReading | undefined {
  const month = getItalyDateIso(now).slice(0, 7);
  return knownReadings(client, ownerId).find((reading) => reading.capture && italyMonthLabel(reading.capture) === month);
}

/** What is known of the expenses and of the running month, and since when. A null fingerprint is «unverified». */
export interface ExpenseReading extends KnownReading {
  readAt: number;
}

/**
 * The state of the reading's query; null while the first one is out. A failure over a known reading is unverified and
 * leaves the running month out, never the old value: the rows, and the snapshot, may have changed since.
 */
export function resolveExpenseReading(
  state: { status: 'pending' | 'error' | 'success'; data: KnownReading | undefined; dataUpdatedAt: number; errorUpdatedAt: number } | undefined,
  now: Date,
): ExpenseReading | null {
  if (!state) return null;
  // Known earlier that day: its lists still stand, only the running month is left out.
  if (state.status === 'error') return { fingerprint: null, capture: unreachableCapture(now), readAt: state.errorUpdatedAt, since: state.data?.since };
  if (state.data === undefined) return null;
  return { ...state.data, readAt: state.dataUpdatedAt };
}

// ─── The lists of the closed months ──────────────────────────────────────────

/** What reads a list again: the options of its own hook, so the page receives it. */
interface ListOptions {
  queryKey: QueryKey;
  queryFn?: unknown;
}

/** Whether every list was asked when the running month was already this one. */
export const isAligned = (client: QueryClient, reading: ExpenseReading, lists: readonly ListState[]): boolean =>
  reading.since !== undefined && lists.every((list) => wasAskedSince(client, list, reading.since!));

/**
 * Reads again the lists older than the reading's running month, each one once. Its success IS the alignment: every
 * list was asked after the reading, whatever a clock set back says. A request still out from before is dropped, never
 * joined. A failure is a failed page: figures on a snapshot that is no longer the month's, or with a dividend counted
 * in two months, are not an alternative.
 */
export function performanceAlignmentQueryOptions(ownerId: string, reading: ExpenseReading | null, lists: readonly ListOptions[]) {
  const since = reading?.since ?? Infinity;
  const readAgain = async (client: QueryClient, list: ListOptions) => {
    if (isOlderReadOut(client, list.queryKey, since)) await client.cancelQueries({ queryKey: list.queryKey, exact: true });
    // Invalidated first: with the clock set back `staleTime: 0` alone still finds the old answer fresh.
    await client.invalidateQueries({ queryKey: list.queryKey, exact: true, refetchType: 'none' });
    await client.fetchQuery({ ...(list as { queryKey: QueryKey; queryFn: QueryFunction }), staleTime: 0 });
  };
  return queryOptions<true>({
    queryKey: queryKeys.performance.aligned(ownerId, reading?.capture.captureKey ?? '', reading?.since ?? null),
    queryFn: async ({ client }) => {
      const stateOf = ({ queryKey }: ListOptions) => ({ queryKey, dataUpdatedAt: client.getQueryState(queryKey)?.dataUpdatedAt ?? 0 });
      await Promise.all(lists.filter((list) => !wasAskedSince(client, stateOf(list), since)).map((list) => readAgain(client, list)));
      return true as const;
    },
    staleTime: Infinity,
    retry: 1,
  });
}

/**
 * The name of what is computed from these inputs and these rows. An unverified reading names ONE read, by its
 * instant: «unverified» alone would be the same name before and after an edit.
 */
export function performanceKeyOf(setup: PerformanceSetup, reading: ExpenseReading): string {
  const key = setup.cacheKeyFor(reading.fingerprint);
  return reading.fingerprint === null ? `${key}-${reading.readAt}` : key;
}

/** What was read is no longer what the key asked names: their payload is under its own key, and the page is moving there. */
export class ExpensesMovedError extends Error {
  constructor() {
    super('The expenses or the running month changed while they were being read');
    this.name = 'ExpensesMovedError';
  }
}

/** One retry, as every read of the app — but not when the page has already been sent to another key. */
const retryUnlessMoved = (failures: number, error: Error) => !(error instanceof ExpensesMovedError) && failures < 1;

/** How many times the reading was made or set, failures included. A count, not an instant: two can share a millisecond. */
function readingsOf(client: QueryClient, key: QueryKey): number {
  const state = client.getQueryState(key);
  return state ? state.dataUpdateCount + state.errorUpdateCount : 0;
}

/** How many times a read may chase a reading that keeps changing under it. */
const MAX_READS_UNDER_KEY = 3;

const isSameReading = (a: PerformanceReading, b: PerformanceReading) => a.capture.captureKey === b.capture.captureKey && a.fingerprint === b.fingerprint;

/**
 * Read something computed from the expenses and hand it back ONLY if it belongs to the key asked.
 *
 * Otherwise the value goes under the key of its own rows and the query is refused: resolving it
 * would keep, under a fingerprint without a row, figures that count it (case A4d). The running month is
 * compared first, and also when the expenses are unverified: figures of one snapshot never stand under
 * the key of another (ren15b.md C11).
 *
 * The page moves to the reading of these rows only when nobody made another one since this read
 * began. A reading still out, or already in, may know of a later write: the server is asked which
 * is current, or a late answer would bring back a row deleted meanwhile.
 *
 * @param now - The clock of the page, which names the day's reading
 * @param read - Computes the value, with the reading it was computed on
 * @param keyOf - The query key of the same thing under another reading
 */
export async function readUnderKey<T>(
  client: QueryClient,
  ownerId: string,
  now: Date,
  asked: ExpenseReading,
  read: () => Promise<{ value: T; reading: PerformanceReading }>,
  keyOf: (reading: ExpenseReading) => QueryKey,
): Promise<T> {
  const key = readingKey(ownerId, now);
  for (let attempt = 0; attempt < MAX_READS_UNDER_KEY; attempt++) {
    const before = readingsOf(client, key);
    const askedAt = pageInstant();
    const { value, reading } = await read();
    // An unverified key names this read alone: whatever the rows were, they are its own.
    if (isSameReading(reading, asked.fingerprint === null ? { ...asked, fingerprint: reading.fingerprint } : asked)) return value;

    const readAt = Date.now();
    client.setQueryData(keyOf({ ...reading, readAt }), value, { updatedAt: readAt });
    const known = client.getQueryState<PerformanceReading>(key);
    const settled = known?.fetchStatus !== 'fetching';
    // Another read (the custom range beside the periods) already moved the page to these rows.
    if (settled && known?.status === 'success' && known.data && isSameReading(known.data, reading)) throw new ExpensesMovedError();
    if (settled && readingsOf(client, key) === before) {
      client.setQueryData<KnownReading>(key, sinceWhen(client, ownerId, key, reading, askedAt), { updatedAt: readAt });
      throw new ExpensesMovedError();
    }
    const latest = await client.fetchQuery(performanceReadingQueryOptions(ownerId, now)).catch(() => undefined);
    // Asked again, an unverified reading has a new name whatever it says: the page is already there.
    if (!latest || asked.fingerprint === null || !isSameReading(latest, asked)) throw new ExpensesMovedError();
    // The rows are again those of the key asked (a temporary row came and went): read them.
  }
  // Not a move: the key is still the one asked and holds nothing. A failure, so the page offers «Riprova».
  throw new Error('The expenses kept changing while they were being read');
}

/**
 * An unverified payload is new at every reading: kept in memory the global ten minutes, not the
 * 24 hours of the persisted keys, or a day of visits would pile up. It never reaches the disk
 * (`isPersistableQuery` knows its key by `UNVERIFIED_EXPENSES_MARK`).
 */
const gcTimeOf = (reading: ExpenseReading | null) => (reading?.fingerprint === null ? { gcTime: QUERY_GC_TIME_MS } : {});

/** The metrics query for a set of inputs and a reading of the expenses, named by the cache key they resolve to. */
export function performanceDataQueryOptions(ownerId: string, inputs: PerformanceInputs, setup: PerformanceSetup, reading: ExpenseReading, forceRefresh = false) {
  const keyOf = (of: ExpenseReading) => queryKeys.performance.data(ownerId, performanceKeyOf(setup.withCapture(of.capture), of));
  return queryOptions<PerformanceData>({
    queryKey: keyOf(reading),
    queryFn: ({ client }) =>
      readUnderKey(
        client,
        ownerId,
        setup.now,
        reading,
        async () => {
          const read = await getAllPerformanceData(ownerId, forceRefresh, inputs, setup.now, { fingerprint: reading.fingerprint, capture: reading.capture });
          return { value: read.data, reading: read.reading };
        },
        keyOf,
      ),
    retry: retryUnlessMoved,
    ...gcTimeOf(reading),
  });
}

// ─── The custom range ───────────────────────────────────────────────────────

/** The two months of a custom range, both included. The page keeps these, never the computed metrics. */
export interface PerformanceRange {
  start: PeriodMonth;
  end: PeriodMonth;
}

const describeRange = ({ start, end }: PerformanceRange) => `${start.year}-${start.month}:${end.year}-${end.month}`;

/** The custom range's key in the yields request. */
const CUSTOM_YIELD_KEY = 'custom';

/** The metrics of a custom range with its yields, under the same rule as the five periods'. */
export function performanceRangeQueryOptions(ownerId: string, setup: PerformanceSetup, reading: ExpenseReading, range: PerformanceRange) {
  const keyOf = (of: ExpenseReading) => queryKeys.performance.custom(ownerId, describeRange(range), performanceKeyOf(setup.withCapture(of.capture), of));
  return queryOptions<PerformanceMetrics>({
    queryKey: keyOf(reading),
    queryFn: ({ client }) =>
      readUnderKey(
        client,
        ownerId,
        setup.now,
        reading,
        async () => {
          const { rows, ...current } = await readPerformanceFlows(ownerId, { from: performanceExpensesFrom(setup.base.snapshots), dividendCategoryId: setup.dividendCategoryId });
          // The base and the flows of the running month that came with the rows, before anything is computed.
          const { base, riskFreeRate, dividendCategoryId, returnFlows, now, captureDay, capture } = setup.withCapture(current.capture);
          const measured = await calculatePerformanceForPeriod(
            ownerId, base.snapshots, 'CUSTOM', riskFreeRate, range.start, range.end, measuredExpenses(rows, capture, now),
            dividendCategoryId, base.pensionFlows, base.portfolioFlows, returnFlows, now, captureDay,
          );
          const withItsYields = withYields(measured, await readRangeYields(client, ownerId, measured, now));
          return { value: { ...withItsYields, captureKey: capture.captureKey }, reading: current };
        },
        keyOf,
      ),
    retry: retryUnlessMoved,
  });
}

/** The range's dividend yields. One that cannot be read leaves the range without it, like the five periods. */
async function readRangeYields(client: QueryClient, ownerId: string, measured: PerformanceMetrics, now: Date): Promise<PerformanceYields | undefined> {
  if (measured.hasInsufficientData) return undefined;
  const { startDate, dividendEndDate, numberOfMonths } = measured;
  try {
    const yields = await client.fetchQuery(performanceYieldsQueryOptions(ownerId, [{ key: CUSTOM_YIELD_KEY, startDate, dividendEndDate, numberOfMonths }], now));
    return yields[CUSTOM_YIELD_KEY];
  } catch (error) {
    console.warn('Dividend yields not read for the custom range:', error);
    return undefined;
  }
}

/**
 * One period's metrics with its yields: the route's answer, or the empty reading — for a period
 * with nothing to measure, and for a yield that was not read.
 */
export function withYields(metrics: PerformanceMetrics, yields: PerformanceYields | undefined): PerformanceMetrics {
  return { ...metrics, ...EMPTY_PERFORMANCE_YIELDS, ...(metrics.hasInsufficientData ? undefined : yields) };
}

/**
 * The payload the page reads: the pre-computed metrics with each period's yields merged in.
 * A new object — the cached payloads are never mutated.
 */
export function mergePerformanceYields(data: PerformanceData, yieldsByKey: Record<string, PerformanceYields> | undefined): PerformanceData {
  return {
    ...data,
    ytd: withYields(data.ytd, yieldsByKey?.ytd),
    oneYear: withYields(data.oneYear, yieldsByKey?.oneYear),
    threeYear: withYields(data.threeYear, yieldsByKey?.threeYear),
    fiveYear: withYields(data.fiveYear, yieldsByKey?.fiveYear),
    allTime: withYields(data.allTime, yieldsByKey?.allTime),
  };
}

interface PerformanceQueriesInput {
  ownerId: string | undefined;
  /** The six collections, once every one of them has been read; `null` until then. */
  inputs: PerformanceInputs | null;
  /** `resolvePerformanceSetup(inputs)`; `null` with `inputs`. */
  setup: PerformanceSetup | null;
  /** `resolveYieldPeriods` over the setup's base; empty when no period can be measured. */
  periods: PerformanceYieldPeriod[];
  /** The expenses and the running month as last read; null until the first answer is in. */
  reading: ExpenseReading | null;
  /** They are being read again: nothing is computed on the old one, what is known stays on screen. */
  readingExpenses: boolean;
  /** The custom range the reader chose, or null. */
  range: PerformanceRange | null;
  /** A refresh is reading both itself: the observers stand still, or each would read a second time. */
  paused: boolean;
}

/** The previous payload stays on screen while a new key reads — never across two accounts. */
function keepSameOwner<T>(ownerId: string | undefined) {
  return (previous: T | undefined, previousQuery: { queryKey: readonly unknown[] } | undefined): T | undefined =>
    previousQuery?.queryKey[2] === ownerId ? previous : undefined;
}

/** A disabled query still needs a key and a function of the right shape: this one is never run. */
const idle = (): never => {
  throw new Error('A disabled query was run');
};

/**
 * The page's queries. The yields are enabled by the inputs and the running month (which decide the
 * windows), plus at least one measurable period; the metrics and the custom range also wait for a reading
 * that is being made again.
 */
export function buildPerformanceQueries({ ownerId, inputs, setup, periods, reading, readingExpenses, range, paused }: PerformanceQueriesInput) {
  const ready = !!ownerId && !!inputs && !!setup && !paused;
  const measurable = ready && !!reading && !readingExpenses;
  const owner = ownerId ?? '';
  const referenceMonth = setup ? getItalyDateIso(setup.now).slice(0, 7) : null;
  const data =
    inputs && setup && reading
      ? performanceDataQueryOptions(owner, inputs, setup, reading)
      : { queryKey: queryKeys.performance.data(owner, ''), queryFn: idle };
  const custom =
    range && setup && reading
      ? performanceRangeQueryOptions(owner, setup, reading, range)
      : { queryKey: queryKeys.performance.custom(owner, range ? describeRange(range) : '', ''), queryFn: idle };
  return {
    data: {
      ...data,
      enabled: measurable,
      placeholderData: (previous: PerformanceData | undefined, previousQuery: { queryKey: readonly unknown[] } | undefined) => {
        const sameMonth = previous?.lastUpdated instanceof Date && getItalyDateIso(previous.lastUpdated).slice(0, 7) === referenceMonth;
        return sameMonth ? keepSameOwner<PerformanceData>(ownerId)(previous, previousQuery) : undefined;
      },
    },
    custom: {
      ...custom,
      enabled: measurable && range !== null,
      // The figures of the SAME months: another range's would answer for these.
      placeholderData: (previous: PerformanceMetrics | undefined, previousQuery: { queryKey: readonly unknown[] } | undefined) =>
        range && previousQuery?.queryKey[3] === describeRange(range) ? keepSameOwner<PerformanceMetrics>(ownerId)(previous, previousQuery) : undefined,
    },
    yields: {
      ...performanceYieldsQueryOptions(owner, periods, setup?.now),
      // No placeholder: the yields of other windows are kept by the view they were drawn in, never beside new figures.
      enabled: ready && periods.length > 0,
    },
  };
}

// ─── The view ────────────────────────────────────────────────────────────────

/** Everything the page draws, of one running month and one set of windows. */
export interface PerformanceView {
  ownerId: string;
  setup: PerformanceSetup;
  data: PerformanceData;
  /** Undefined when they could not be read, or no period asks for them. */
  yields: Record<string, PerformanceYields> | undefined;
  range: PerformanceRange | null;
  custom: PerformanceMetrics | null;
}

interface PerformanceViewInput {
  ownerId: string | undefined;
  now: Date;
  reading: ExpenseReading | null;
  setup: PerformanceSetup | null;
  /** The payload of this setup's key, never the one of before a query keeps while it reads. */
  data: PerformanceData | undefined;
  /** `isSettled`: read, refused, or never asked. */
  yields: { data: Record<string, PerformanceYields> | undefined; isSettled: boolean };
  range: PerformanceRange | null;
  custom: PerformanceMetrics | undefined;
}

/**
 * The view the inputs measure, or null while a part of it is missing. `isWhole` is false when only the custom range
 * is still out.
 */
export function measureView({ ownerId, setup, data, yields, range, custom }: PerformanceViewInput): { view: PerformanceView | null; isWhole: boolean } {
  const captureKey = setup?.capture.captureKey;
  if (!ownerId || !setup || !data || data.captureKey !== captureKey || !yields.isSettled) return { view: null, isWhole: false };
  const measuredRange = range && custom?.captureKey === captureKey ? (custom ?? null) : null;
  return { view: { ownerId, setup, data, yields: yields.data, range, custom: measuredRange }, isWhole: range === null || measuredRange !== null };
}

/**
 * Whether the last whole view can stay on screen while the new one is measured: same account, range and month. Not
 * when the route stopped answering and the view measured the running month: nobody can say it still holds (C21).
 */
export function canStay(last: PerformanceView | null, { ownerId, range, now, reading }: Pick<PerformanceViewInput, 'ownerId' | 'range' | 'now' | 'reading'>): last is PerformanceView {
  if (last === null || last.ownerId !== ownerId || last.range !== range) return false;
  if (getItalyDateIso(last.setup.now).slice(0, 7) !== getItalyDateIso(now).slice(0, 7)) return false;
  return reading?.capture.reason !== 'unreachable' || last.setup.captureDay === null;
}
