/**
 * The queries behind Rendimenti's figures, as options: the fingerprint of the expenses, the
 * pre-computed metrics, a custom range and the dividend yields.
 *
 * The metrics and the yields are built TOGETHER, from the same inputs, because that is the property: the yields are
 * asked for as soon as the windows are known — from the snapshots, `resolveYieldPeriods` — in the
 * same render that starts the metrics, never after them. Until 2026-10-04 the yields waited for
 * the metrics' payload to read their dates off it: one more round trip in series before the hero.
 * `__tests__/performanceQueries.test.ts` holds it (a metrics read that never resolves, the yields
 * route called anyway).
 *
 * THE EXPENSES (REN12a, doc/rendimenti-review/ren12a.md § 2): the metrics' key also carries the
 * fingerprint of the rows, read at every opening and after every expense write. A payload is kept only
 * under the fingerprint its OWN rows came with (`readUnderKey`): if a row changed between the
 * fingerprint and the rows, the payload goes under the new key and the page moves there.
 *
 * No React here, so the composition is testable in Node; `lib/hooks/usePerformanceData.ts` hands
 * these options to `useQuery` as they are.
 */

import { queryOptions, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query/queryKeys';
import {
  calculatePerformanceForPeriod,
  getAllPerformanceData,
  performanceExpensesFrom,
  type PerformanceInputs,
  type PerformanceSetup,
} from '@/lib/services/performanceService';
import { fetchExpenseFingerprint, readPerformanceFlows } from '@/lib/services/expenseTotalsClient';
import { fetchPerformanceYields } from '@/lib/services/performanceYieldsService';
import { EMPTY_PERFORMANCE_YIELDS, type PerformanceYieldPeriod, type PerformanceYields } from '@/lib/utils/dividendYield';
import { QUERY_GC_TIME_MS } from '@/lib/query/queryDefaults';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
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

// ─── The expenses' fingerprint ───────────────────────────────────────────────

/**
 * The fingerprint query. Never fresh: every opening of the page asks again, and it sits under
 * `expenses.all`, which every expense write invalidates. No retry: a fingerprint that cannot be
 * read has its own way out (the rows are read, nothing is stored), and waiting would hold the page.
 */
export function expenseFingerprintQueryOptions(ownerId: string) {
  return queryOptions<string | null>({
    queryKey: queryKeys.expenses.fingerprint(ownerId),
    queryFn: () => fetchExpenseFingerprint(ownerId),
    staleTime: 0,
    retry: false,
  });
}

/** What is known of the expenses, and since when. */
export interface ExpenseReading {
  /** Null: unverified — the server could not vouch for the rows, or did not answer. */
  fingerprint: string | null;
  readAt: number;
}

/**
 * The state of the fingerprint query as a reading; null while the first one is out. A failure over a known
 * fingerprint is unverified, not the old value: the rows may have changed since.
 */
export function resolveExpenseReading(
  state: { status: 'pending' | 'error' | 'success'; data: string | null | undefined; dataUpdatedAt: number; errorUpdatedAt: number } | undefined,
): ExpenseReading | null {
  if (!state) return null;
  if (state.status === 'error') return { fingerprint: null, readAt: state.errorUpdatedAt };
  if (state.data === undefined) return null;
  return { fingerprint: state.data, readAt: state.dataUpdatedAt };
}

/**
 * The name of what is computed from these inputs and these rows. An unverified reading names ONE read, by its
 * instant: «unverified» alone would be the same name before and after an edit.
 */
export function performanceKeyOf(setup: PerformanceSetup, reading: ExpenseReading): string {
  const key = setup.cacheKeyFor(reading.fingerprint);
  return reading.fingerprint === null ? `${key}-${reading.readAt}` : key;
}

/** The rows were no longer those of the key asked: their payload is under its own key, and the page is moving there. */
export class ExpensesMovedError extends Error {
  constructor() {
    super('The expenses changed while they were being read');
    this.name = 'ExpensesMovedError';
  }
}

/** One retry, as every read of the app — but not when the page has already been sent to another key. */
const retryUnlessMoved = (failures: number, error: Error) => !(error instanceof ExpensesMovedError) && failures < 1;

/** How many times the fingerprint was read or set, failures included. A count, not an instant: two can share a millisecond. */
function readingsOf(client: QueryClient, fingerprintKey: QueryKey): number {
  const state = client.getQueryState(fingerprintKey);
  return state ? state.dataUpdateCount + state.errorUpdateCount : 0;
}

/** How many times a read may chase a fingerprint that keeps changing under it. */
const MAX_READS_UNDER_KEY = 3;

/**
 * Read something computed from the expenses and hand it back ONLY if it belongs to the key asked.
 *
 * Otherwise the value goes under the key of its own rows and the query is refused: resolving it
 * would keep, under a fingerprint without a row, figures that count it (case A4d).
 *
 * The page moves to the fingerprint of these rows only when nobody read another one since this read
 * began. A reading still out, or already in, may know of a later write: the server is asked which
 * is current, or a late answer would bring back a row deleted meanwhile.
 *
 * @param read - Computes the value, with the fingerprint of the rows it used
 * @param keyOf - The query key of the same thing under another reading
 */
export async function readUnderKey<T>(
  client: QueryClient,
  ownerId: string,
  asked: ExpenseReading,
  read: () => Promise<{ value: T; fingerprint: string | null }>,
  keyOf: (reading: ExpenseReading) => QueryKey,
): Promise<T> {
  const fingerprintKey = queryKeys.expenses.fingerprint(ownerId);
  for (let attempt = 0; attempt < MAX_READS_UNDER_KEY; attempt++) {
    const before = readingsOf(client, fingerprintKey);
    const { value, fingerprint } = await read();
    // An unverified key names this read alone: whatever the rows were, they are its own.
    if (asked.fingerprint === null || fingerprint === asked.fingerprint) return value;

    const readAt = Date.now();
    client.setQueryData(keyOf({ fingerprint, readAt }), value, { updatedAt: readAt });
    const known = client.getQueryState<string | null>(fingerprintKey);
    const settled = known?.fetchStatus !== 'fetching';
    // Another read (the custom range beside the periods) already moved the page to these rows.
    if (settled && known?.status === 'success' && known.data === fingerprint) throw new ExpensesMovedError();
    if (settled && readingsOf(client, fingerprintKey) === before) {
      client.setQueryData<string | null>(fingerprintKey, fingerprint, { updatedAt: readAt });
      throw new ExpensesMovedError();
    }
    const latest = await client.fetchQuery(expenseFingerprintQueryOptions(ownerId)).catch(() => undefined);
    if (latest !== asked.fingerprint) throw new ExpensesMovedError();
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
  const keyOf = (of: ExpenseReading) => queryKeys.performance.data(ownerId, performanceKeyOf(setup, of));
  return queryOptions<PerformanceData>({
    queryKey: keyOf(reading),
    queryFn: ({ client }) =>
      readUnderKey(
        client,
        ownerId,
        reading,
        async () => {
          const { data, expenseFingerprint } = await getAllPerformanceData(ownerId, forceRefresh, inputs, setup.now, reading.fingerprint);
          return { value: data, fingerprint: expenseFingerprint };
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
  const keyOf = (of: ExpenseReading) => queryKeys.performance.custom(ownerId, describeRange(range), performanceKeyOf(setup, of));
  return queryOptions<PerformanceMetrics>({
    queryKey: keyOf(reading),
    queryFn: ({ client }) =>
      readUnderKey(
        client,
        ownerId,
        reading,
        async () => {
          const { base, riskFreeRate, dividendCategoryId, returnFlows, now } = setup;
          const { rows, fingerprint } = await readPerformanceFlows(ownerId, { from: performanceExpensesFrom(base.snapshots), dividendCategoryId });
          const measured = await calculatePerformanceForPeriod(
            ownerId, base.snapshots, 'CUSTOM', riskFreeRate, range.start, range.end, rows, dividendCategoryId, base.pensionFlows, base.portfolioFlows, returnFlows, now,
          );
          return { value: withYields(measured, await readRangeYields(client, ownerId, measured, now)), fingerprint };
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
  /** The expenses as last read; null until the first fingerprint is in. Only the metrics wait for it. */
  reading: ExpenseReading | null;
  /** The fingerprint is being read again: nothing is computed on the old one, what is known stays on screen. */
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
 * The page's queries. The yields are enabled by the inputs alone, plus at least one measurable
 * period; the metrics (and the custom range) also need to know which expenses they stand on.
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
      enabled: ready && periods.length > 0,
      placeholderData: (previous: Record<string, PerformanceYields> | undefined, previousQuery: { queryKey: readonly unknown[] } | undefined) => {
        const previousKey = previousQuery?.queryKey[3];
        const sameMonth = typeof previousKey === 'string' && previousKey.startsWith(`${referenceMonth}|`);
        return sameMonth ? keepSameOwner<Record<string, PerformanceYields>>(ownerId)(previous, previousQuery) : undefined;
      },
    },
  };
}
