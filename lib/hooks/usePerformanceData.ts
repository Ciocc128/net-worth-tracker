'use client';

/**
 * Everything Rendimenti reads, each collection ONCE (2026-10-04).
 *
 * Depth two: the reading of the expenses and of the running month (REN12a, REN15b: one call to
 * `POST /api/performance/expenses`, again at every opening, at midnight, at the return to the page and
 * after every expense write or snapshot) and the six collections (the dividend registry among
 * the metrics' inputs since F08) through the app's shared hooks (one round trip, cached across
 * pages, restored from the persisted cache on a reload), then — together, as soon as the inputs
 * are in — the pre-computed metrics (`getAllPerformanceData` on those same inputs: one `getDoc` of
 * `performance-cache/{uid}`, the expenses only on a miss, from the same route) and the dividend
 * yields of the five periods (one call to `POST /api/performance/yields`). The page used to read five of the
 * collections twice and call two yield routes per period AFTER the metrics.
 *
 * The running month is measured from its snapshot and the copy of its movements, never from the live lists
 * (doc/rendimenti-review/ren15b.md § 4): `base` and `measured` are what the figures stand on, `trades` and
 * `dividends` stay live for what is not a measure of the period. The page draws a payload only beside the
 * inputs of the SAME `captureKey`: while a new running month is being measured the previous view stays whole, yields
 * included. The closed months come from the lists, read again when they are older than the running month found.
 *
 * The metrics are named by the service's own cache key, so they are read again exactly when an
 * input that decides them changes; the yields stay in React Query for the global `staleTime` and
 * never enter `performance-cache`, whose key covers neither the dividends nor today's prices.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { snapshotsQueryOptions, useSnapshots } from '@/lib/hooks/useSnapshots';
import { assetsQueryOptions, useAssets } from '@/lib/hooks/useAssets';
import { settingsQueryOptions, useSettings } from '@/lib/hooks/useSettings';
import { pensionContributionsQueryOptions, usePensionContributions } from '@/lib/hooks/usePensionContributions';
import { assetTransactionsQueryOptions, useAssetTransactions } from '@/lib/hooks/useAssetTransactions';
// The Admin-SDK dividendService is server-only: a client page reads the registry through this hook's reader.
import { dividendReceiptsQueryOptions, useDividendReceipts } from '@/lib/hooks/useDividendReceipts';
import { useMarketAnchorsState } from '@/lib/hooks/useMarketAnchors';
import { resolvePerformanceSetup, resolveYieldPeriods, type PerformanceInputs } from '@/lib/services/performanceService';
import {
  buildPerformanceQueries,
  canStay,
  ExpensesMovedError,
  isAligned,
  latestKnownReading,
  measureView,
  mergePerformanceYields,
  performanceAlignmentQueryOptions,
  performanceDataQueryOptions,
  performanceRangeQueryOptions,
  performanceReadingQueryOptions,
  performanceYieldsQueryOptions,
  resolveExpenseReading,
  type ExpenseReading,
  type PerformanceRange,
  type PerformanceView,
} from '@/lib/query/performanceQueries';
import { queryKeys } from '@/lib/query/queryKeys';
import { getItalyDayBoundsUtc, getItalyDateIso } from '@/lib/utils/dateHelpers';
import { composeReadState } from '@/lib/utils/readState';
import { unreachableCapture } from '@/lib/utils/runningMonth';
import type { PerformanceYieldPeriod } from '@/lib/utils/dividendYield';

const NO_PERIODS: PerformanceYieldPeriod[] = [];

// Module-level so `refresh`'s try block holds no conditional: keeps the hook compilable by the React Compiler.
function refetchYields(queryClient: QueryClient, ownerId: string, periods: PerformanceYieldPeriod[], now: Date): Promise<unknown> | undefined {
  return periods.length > 0
    ? queryClient.fetchQuery({ ...performanceYieldsQueryOptions(ownerId, periods, now), staleTime: 0 }).catch((error) => {
        console.warn('Dividend yields not refreshed:', error);
      })
    : undefined;
}

/** A payload that went under another key is not a failure: the page is already reading it from there. */
async function settleMoved(read: Promise<unknown>): Promise<void> {
  try {
    await read;
  } catch (error) {
    if (!(error instanceof ExpensesMovedError)) throw error;
  }
}

/** The expenses and the running month read anew, whatever their age; a failure is a reading too («unverified»). */
async function rereadExpenses(queryClient: QueryClient, ownerId: string, now: Date): Promise<ExpenseReading> {
  const options = performanceReadingQueryOptions(ownerId, now);
  await queryClient.fetchQuery(options).catch((error) => console.warn('Expenses not verified:', error));
  return resolveExpenseReading(queryClient.getQueryState(options.queryKey), now) ?? { fingerprint: null, capture: unreachableCapture(now), readAt: Date.now() };
}

/** The read flags of a query, a move to another key not counted as a failure. */
function flagsOf(query: { isLoading: boolean; isError: boolean; error: Error | null }) {
  return { isLoading: query.isLoading, isError: query.isError && !(query.error instanceof ExpensesMovedError) };
}

/**
 * @param ownerId - Whose portfolio (`useActiveAccount().ownerId`, never the viewer's uid)
 * @param range - The custom range chosen on the page, or null: its metrics follow every input, like the periods'
 */
export function usePerformanceData(ownerId: string | undefined, range: PerformanceRange | null = null) {
  const queryClient = useQueryClient();
  // One clock names both reads. It changes at Italian midnight, on return to a suspended tab,
  // and on an explicit refresh.
  const [clock, setClock] = useState(() => new Date());
  const [isRefreshing, setIsRefreshing] = useState(false);
  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setClock(previous => getItalyDateIso(previous) === getItalyDateIso(now) ? previous : now);
    };
    const nextDay = getItalyDayBoundsUtc(clock).end.getTime() + 1;
    const timer = window.setTimeout(updateClock, Math.max(0, nextDay - Date.now()));
    window.addEventListener('focus', updateClock);
    document.addEventListener('visibilitychange', updateClock);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', updateClock);
      document.removeEventListener('visibilitychange', updateClock);
    };
  }, [clock]);

  // One reading a day, by its key; the first of a day starts from the last known of the same month.
  const readingQuery = useQuery({
    ...performanceReadingQueryOptions(ownerId ?? '', clock),
    enabled: !!ownerId,
    placeholderData: () => latestKnownReading(queryClient, ownerId ?? '', clock),
  });
  // After the reading: a list asked before it would be read twice on a first load (`isAligned`).
  const snapshotsQuery = useSnapshots(ownerId);
  const assetsQuery = useAssets(ownerId);
  const settingsQuery = useSettings(ownerId);
  const contributionsQuery = usePensionContributions(ownerId);
  const dividendsQuery = useDividendReceipts(ownerId);
  // Not gated on the ledger's migration: the base resolution reads the ledger whatever its state.
  const tradesQuery = useAssetTransactions(ownerId);
  const { status, data: known, dataUpdatedAt, errorUpdatedAt } = readingQuery;
  const reading = useMemo(
    () => resolveExpenseReading({ status, data: known, dataUpdatedAt, errorUpdatedAt }, clock),
    [status, known, dataUpdatedAt, errorUpdatedAt, clock],
  );

  const snapshots = snapshotsQuery.data;
  const assets = assetsQuery.data;
  const settings = settingsQuery.data;
  const contributions = contributionsQuery.data;
  const trades = tradesQuery.data;
  const dividends = dividendsQuery.data;

  // The settings document may not exist (`null`): only `undefined` means «not read yet».
  // The risk-free rate is the ECB estimate unless one is typed: the metrics wait for the anchors' read, or the first
  // payload would be computed on the frozen yield and replaced a moment later (a typed rate needs no wait).
  const { anchors, ready: anchorsReady } = useMarketAnchorsState();
  const inputs = useMemo<PerformanceInputs | null>(
    () =>
      snapshots && assets && settings !== undefined && contributions && trades && dividends && (anchorsReady || settings?.riskFreeRate !== undefined)
        ? { snapshots, assets, settings, contributions, trades, dividends, anchors }
        : null,
    [snapshots, assets, settings, contributions, trades, dividends, anchors, anchorsReady],
  );
  // Lists older than the running month would count a movement in two months, or close a month on a value of before.
  const listOptions = [
    snapshotsQueryOptions(ownerId ?? ''),
    assetTransactionsQueryOptions(ownerId ?? ''),
    dividendReceiptsQueryOptions(ownerId ?? ''),
    pensionContributionsQueryOptions(ownerId ?? ''),
  ];
  const listStates = [
    { queryKey: queryKeys.snapshots.all(ownerId ?? ''), dataUpdatedAt: snapshotsQuery.dataUpdatedAt },
    { queryKey: queryKeys.assetTransactions.all(ownerId ?? ''), dataUpdatedAt: tradesQuery.dataUpdatedAt },
    { queryKey: queryKeys.dividendReceipts.all(ownerId ?? ''), dataUpdatedAt: dividendsQuery.dataUpdatedAt },
    { queryKey: queryKeys.pensionContributions.all(ownerId ?? ''), dataUpdatedAt: contributionsQuery.dataUpdatedAt },
  ];
  const areRecent = inputs !== null && reading !== null && isAligned(queryClient, reading, listStates);
  const alignmentQuery = useQuery({
    ...performanceAlignmentQueryOptions(ownerId ?? '', reading, listOptions),
    enabled: !!ownerId && inputs !== null && reading !== null && !areRecent && !readingQuery.isFetching && !isRefreshing,
  });
  const aligned = areRecent || alignmentQuery.data === true;
  // The SAME resolution the service runs: the base the page's charts read and the key its payload is named by. It
  // waits for the reading: which movements the running month has, or whether it is measured at all, is said there.
  const setup = useMemo(() => (inputs && reading && aligned ? resolvePerformanceSetup(inputs, reading.capture, clock) : null), [inputs, reading, aligned, clock]);
  const periods = useMemo(() => (setup ? resolveYieldPeriods(setup.base.snapshots, clock) : NO_PERIODS), [setup, clock]);

  const queries = buildPerformanceQueries({
    ownerId, inputs, setup, periods, reading, readingExpenses: readingQuery.isFetching, range, paused: isRefreshing,
  });
  const dataQuery = useQuery(queries.data);
  const customQuery = useQuery(queries.custom);
  const yieldsQuery = useQuery(queries.yields);

  // A payload is drawn only beside its own inputs and the yields of its own windows: until they agree, the last view
  // that did stays. What the queries hold for a key of before is therefore not a payload of these inputs.
  const payload = dataQuery.isPlaceholderData ? undefined : dataQuery.data;
  const customPayload = customQuery.isPlaceholderData ? undefined : customQuery.data;
  const yields = yieldsQuery.data;
  const yieldsSettled = yields !== undefined || periods.length === 0 || yieldsQuery.isError;
  const measured = useMemo(
    () => measureView({ ownerId, now: clock, reading, setup, data: payload, yields: { data: yields, isSettled: yieldsSettled }, range, custom: customPayload }),
    [ownerId, clock, reading, setup, payload, yields, yieldsSettled, range, customPayload],
  );
  const [lastView, setLastView] = useState<PerformanceView | null>(null);
  if (measured.isWhole && lastView !== measured.view) setLastView(measured.view);
  const view = !measured.isWhole && canStay(lastView, { ownerId, range, now: clock, reading }) ? lastView : measured.view;

  const customMetrics = view?.custom ?? null;
  const performanceData = useMemo(() => (view ? { ...mergePerformanceYields(view.data, view.yields), custom: view.custom } : null), [view]);

  // Every query the figures depend on gates the page (doc/guide/stati.md). The yields gate the
  // wait (no view without them) but not the failure: without them the page shows its metrics, as it always did.
  const inputQueries = [snapshotsQuery, assetsQuery, settingsQuery, contributionsQuery, dividendsQuery, tradesQuery] as const;
  // The reading does not gate the failure: without it the metrics are computed from the rows, up to the last closed month.
  const readState = composeReadState([...inputQueries, flagsOf(dataQuery)]);
  const loadFailed = readState.loadFailed || (!aligned && alignmentQuery.isError);
  const loading = readState.loading || (!loadFailed && !performanceData);

  /**
   * «Aggiorna»: read the six collections, the expenses and the running month anew, recompute the
   * metrics past the Firestore cache (and rewrite it) and ask the yields again — the two together, as on a first load.
   *
   * @returns false when a read failed (the caller says so; the queries hold the failure)
   */
  const refresh = useCallback(async (): Promise<boolean> => {
    if (!ownerId) return false;
    setIsRefreshing(true);
    try {
      const now = new Date();
      // A metrics read still in flight would be handed back by `fetchQuery` in place of the forced one.
      await queryClient.cancelQueries({ queryKey: queryKeys.performance.data(ownerId, '').slice(0, 3) });
      const stageOne = [
        snapshotsQueryOptions(ownerId),
        assetsQueryOptions(ownerId),
        settingsQueryOptions(ownerId),
        pensionContributionsQueryOptions(ownerId),
        assetTransactionsQueryOptions(ownerId),
        dividendReceiptsQueryOptions(ownerId),
      ] as const;
      // Asked before the lists: what they answer then is no older than the running month (`isAligned`).
      const readingAsked = rereadExpenses(queryClient, ownerId, now);
      // Invalidated FIRST, so `fetchQuery` reads anew instead of answering from the cache; the
      // hooks above are the same entries and receive the same fresh lists.
      await Promise.all(stageOne.map((options) => queryClient.invalidateQueries({ queryKey: options.queryKey })));
      const [freshReading, freshSnapshots, freshAssets, freshSettings, freshContributions, freshTrades, freshDividends] = await Promise.all([
        readingAsked,
        queryClient.fetchQuery(stageOne[0]),
        queryClient.fetchQuery(stageOne[1]),
        queryClient.fetchQuery(stageOne[2]),
        queryClient.fetchQuery(stageOne[3]),
        queryClient.fetchQuery(stageOne[4]),
        queryClient.fetchQuery(stageOne[5]),
      ]);
      const freshInputs: PerformanceInputs = {
        snapshots: freshSnapshots,
        assets: freshAssets,
        settings: freshSettings,
        contributions: freshContributions,
        trades: freshTrades,
        dividends: freshDividends,
        anchors,
      };
      const freshSetup = resolvePerformanceSetup(freshInputs, freshReading.capture, now);
      const freshPeriods = resolveYieldPeriods(freshSetup.base.snapshots, now);
      await Promise.all([
        settleMoved(queryClient.fetchQuery({ ...performanceDataQueryOptions(ownerId, freshInputs, freshSetup, freshReading, true), staleTime: 0 })),
        refetchYields(queryClient, ownerId, freshPeriods, now),
      ]);
      // The windows just asked become the page's: its queries find both answers under their keys.
      setClock(now);
      // On both paths rather than in a `finally`: keeps the hook compilable by the React Compiler.
      setIsRefreshing(false);
      return true;
    } catch (error) {
      console.error('Error refreshing performance data:', error);
      setIsRefreshing(false);
      return false;
    }
  }, [ownerId, queryClient, anchors]);

  /**
   * Measure a custom range before the page shows it: the answer waits under the key its query will ask.
   * Rejects when it could not be measured.
   */
  const measureRange = async (chosen: PerformanceRange): Promise<void> => {
    if (!ownerId || !setup || !reading) throw new Error('The inputs of a custom range are not read yet');
    await settleMoved(queryClient.fetchQuery(performanceRangeQueryOptions(ownerId, setup, reading, chosen)));
  };
  const customFlags = flagsOf(customQuery);

  return {
    /** The pre-computed metrics with the yields merged in; `null` until both are read. */
    performanceData,
    /** The resolved base (projected snapshots, exclusions, pension entry, both flow channels). */
    base: view?.setup.base ?? null,
    /** What the figures were computed from: closed months live, running month from the copy (D-REN82). */
    measured: view?.setup.measured ?? null,
    /** The day the running month is measured to, and the month left out with its reason. */
    captureDay: view?.setup.captureDay ?? null,
    withheld: view?.setup.withheld ?? null,
    /** Names the running month the figures stand on: what was written on another one is no longer about them. */
    captureKey: view?.setup.capture.captureKey ?? null,
    assets,
    /** Live, for what is not a measure of the period («Plusvalenze realizzate»). */
    trades,
    loading,
    loadFailed,
    isRefreshing,
    /** A new set of inputs is being measured: the figures on screen are the previous set's. */
    isRecomputing: dataQuery.isPlaceholderData || customQuery.isPlaceholderData || view !== measured.view,
    measureRange,
    /** The chosen range could not be measured: an alert, never a verdict about a missing measure. */
    customFailed: range !== null && customFlags.isError,
    /** The chosen range has no figures yet, not even its previous ones. */
    customLoading: range !== null && !customFlags.isError && !customMetrics,
    refresh,
    /** For `useFreshness`: every query whose figure is on the page. */
    freshnessQueries: [...inputQueries, readingQuery, dataQuery, yieldsQuery] as const,
  };
}
